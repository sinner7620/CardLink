import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { runInNewContext } from "node:vm"
import { transpileModule, createSourceFile, ScriptTarget, isMethodDeclaration, forEachChild, type Node } from "typescript"
import { reviewToolbarAction, reviewToolbarHorizontal, reviewToolbarLayout } from "../src/review-toolbar-layout"

function nativePluginMethod(name: string, scope: any): (...args: any[]) => any {
  const source = readFileSync('src/plugin.ts', 'utf8'), ast = createSourceFile('plugin.ts', source, ScriptTarget.Latest, true)
  let method = ''
  function visit(node: Node): void {
    if (isMethodDeclaration(node) && node.name.getText(ast) === name) method = node.getText(ast)
    forEachChild(node, visit)
  }
  visit(ast)
  assert.ok(method, `missing native method ${name}`)
  runInNewContext(transpileModule(`exports.handler = ({ ${method} }).${name}`, { compilerOptions: { module: 1, target: 7 } }).outputText, scope)
  return scope.exports.handler
}

test('自动侧边按钮关闭时仍保留命令卡片锚点；重新选卡取消旧反馈页', () => {
  const owner: any = { window: {}, cardMistakePanel: {} }, calls: string[] = []
  const scope: any = { exports: {}, self: owner, MN: { currentWindow: owner.window },
    closeCardMistakePanel: (value: any) => { assert.equal(value, owner); calls.push('cancel'); value.cardMistakePanel = undefined },
    isCardToolbarEnabled: () => false, parsePopupWinRect: (value: any) => value }
  const popup = nativePluginMethod('onPopupMenuOnNote', scope)
  const rect = { x: 100, y: 80, width: 90, height: 60 }
  popup({ userInfo: { note: { noteId: 'new-card' }, winRect: rect } })
  assert.deepEqual(calls, ['cancel'])
  assert.equal(owner.answerToolbarNoteId, 'new-card')
  assert.equal(owner.answerToolbarTargetRect, rect)
  assert.equal(owner.cardMistakePanel, undefined)
  scope.MN.currentWindow = {}
  popup({ userInfo: { note: { noteId: 'other-window' } } })
  assert.equal(owner.answerToolbarNoteId, 'new-card')
})

test('宿主卡片菜单关闭不移除反馈页，新卡片的迟到关闭事件也不清理锚点', async () => {
  const owner: any = { window: {}, answerToolbarShownAt: 1, cardMistakePanel: {}, answerToolbarNoteId: 'event-card' }
  let release!: () => void, hides = 0
  const scope: any = { exports: {}, self: owner, MN: { currentWindow: owner.window },
    delay: () => new Promise<void>(resolve => { release = resolve }),
    isCurrentNotePopupStillVisible: () => false, hideAnswerToolbar: () => hides++ }
  const close = nativePluginMethod('onClosePopupMenuOnNote', scope)
  let closing = close(); release(); await closing
  assert.equal(hides, 0)
  assert.equal(owner.answerToolbarNoteId, 'event-card')
  owner.cardMistakePanel = undefined
  closing = close(); owner.answerToolbarShownAt = 2; release(); await closing
  assert.equal(hides, 0)
  closing = close(); release(); await closing
  assert.equal(hides, 1)
  assert.equal(owner.answerToolbarNoteId, undefined)
})

test('学习集、场景、插件退出都注销原生侧边反馈页', () => {
  const plugin = readFileSync('src/plugin.ts', 'utf8')
  for (const name of ['notebookWillClose', 'sceneDidDisconnect', 'addonWillDisconnect']) {
    const scope: any = { exports: {} }
    const ast = createSourceFile('plugin.ts', plugin, ScriptTarget.Latest, true)
    let body = ''
    function visit(node: Node): void {
      if (isMethodDeclaration(node) && node.name.getText(ast) === name) body = node.getText(ast)
      forEachChild(node, visit)
    }
    visit(ast)
    assert.match(body, /closeCardMistakePanel\(self\)/, name)
  }
})

test("定位原题设置由原生选择器处理，取消时保留原选项", async () => {
  const core = readFileSync("src/rails-core.ts", "utf8")
  const web = readFileSync("web/src/main.jsx", "utf8")
  const start = core.indexOf('if (command === "chooseSourceLocateMode")')
  const body = core.slice(start, core.indexOf("\n  }", start) + 4)
  const run = transpileModule('exports.choose = async function(command: string) {' + body + '}', { compilerOptions: { module: 1, target: 7 } }).outputText
  for (const current of ["locate", "focus", "float"]) {
    for (const index of [-1, 0, 1, 2]) {
      const saved: string[] = []
      const scope: any = { exports: {}, delay: async () => {}, loadMatcherSettings: () => ({ sourceLocateMode: current }),
        select: async (choices: string[], title: string) => {
          assert.equal(title, "定位原题方式")
          assert.deepEqual([...choices], ["在脑图中定位", "在脑图中定位并聚焦", "在浮窗中定位"].map((label, i) =>
            label + (["locate", "focus", "float"][i] === current ? "（当前）" : "")))
          return { index }
        },
        saveMatcherSettings: (value: any) => saved.push(value.sourceLocateMode) }
      runInNewContext(run, scope)
      const result = await scope.exports.choose("chooseSourceLocateMode")
      const expected = index < 0 ? current : ["locate", "focus", "float"][index]
      assert.equal(result.mode, expected)
      assert.deepEqual(saved, expected === current ? [] : [expected])
    }
  }
  assert.match(web, /"定位原题方式"[\s\S]*?action\("chooseSourceLocateMode", null, false\)/)
  assert.doesNotMatch(web, /className="sourceLocateSelect"/)
})

test("关闭侧边按钮只持久化设置并隐藏当前工具栏，重新开启不创建第二套 UI", () => {
  const source = readFileSync("src/card-toolbar-state.ts", "utf8")
  const fn = source.match(/export function setCardToolbarEnabled[\s\S]*?\n\}/)?.[0]
  assert.ok(fn)
  const writes: boolean[] = [], hides: string[] = []
  const context: any = {
    exports: {},
    saveMatcherSettings: (value: any) => writes.push(value.cardToolbarEnabled),
    hideAnswerToolbar: () => hides.push("toolbar")
  }
  runInNewContext(transpileModule(fn, { compilerOptions: { module: 1, target: 7 } }).outputText, context)
  const addon = { answerToolbar: {} }
  assert.equal(context.exports.setCardToolbarEnabled(false, addon).enabled, false)
  assert.equal(context.exports.setCardToolbarEnabled(true, addon).enabled, true)
  assert.deepEqual(writes, [false, true])
  assert.deepEqual(hides, ["toolbar"])
})

test("侧边标签只受运行中的摘题临时抑制，准备和暂停保留用户开关", () => {
  let enabled = true
  const owner: any = { questionClipper: { running: false } }
  const sandbox: any = { exports: {}, self: owner, require: (name: string) => name === "./settings"
    ? { loadMatcherSettings: () => ({ cardToolbarEnabled: enabled }), saveMatcherSettings: (v: any) => { enabled = v.cardToolbarEnabled } }
    : { hideAnswerToolbar() {} } }
  runInNewContext(transpileModule(readFileSync("src/card-toolbar-state.ts", "utf8"), { compilerOptions: { module: 1, target: 7 } }).outputText, sandbox)
  const api = sandbox.exports
  assert.equal(api.isCardToolbarEnabled(owner), true)
  owner.questionClipper.running = true
  assert.equal(api.isCardToolbarEnabled(owner), false)
  assert.equal(api.setCardToolbarEnabled(true, owner).enabled, false)
  assert.equal(enabled, true)
  owner.questionClipper.running = false
  assert.equal(api.isCardToolbarEnabled(owner), true)
  api.setCardToolbarEnabled(false, owner)
  owner.questionClipper = undefined
  assert.equal(api.isCardToolbarEnabled(owner), false)
})

test("选择卡片触发相同布局时，不重复赋面板 frame 或重置根滚动", () => {
  const source = readFileSync("rails-native/WebPanelController.js", "utf8")
  const body = source.match(/function ensureLayout\(controller\) \{([\s\S]*?)\n  \}/)?.[1]
  assert.ok(body)
  let assignments = 0
  let frame = { x: 16, y: 16, width: 720, height: 560 }
  const controller = { sessionFrame: { ...frame }, panelSurface: {
    hidden: false,
    get frame() { return frame },
    set frame(value) { assignments++; frame = value }
  } }
  const host = { bounds: { width: 1024, height: 768 } }
  const layout = new Function("controller", "savedFrame", "layoutCloseButton", "panelCloseButtonSide", "lockWebViewRootScroll", "panelHost", body!)
  const run = () => layout(controller, () => controller.sessionFrame, () => {}, () => "left", () => {}, () => host)
  run(); run()
  assert.equal(assignments, 0)
  controller.sessionFrame = { ...frame, width: 680 }
  run()
  assert.equal(assignments, 0, "宿主未变，不响应选卡期间临时尺寸")
  host.bounds.width = 800
  run()
  assert.equal(assignments, 1)
})

test("转正式版后首次启动明确提醒不能与 Beta 版共存", () => {
  const source = readFileSync("src/plugin.ts", "utf8")
  const build = readFileSync("build.mjs", "utf8")
  assert.match(source, /async function remindFormalBetaConflict/)
  // 渠道与版本号解耦：正式项目内 2.3.3-beta.N 版本号仍触发共存提醒
  assert.match(source, /if \(__MN_CHANNEL__ !== "stable"\) return/)
  assert.match(source, /__MN_CHANNEL__ === "beta" \? "cardlink-beta" : "cardlink"/)
  assert.match(build, /const betaChannel = pkg\.mnChannel === "beta"/)
  assert.match(source, /正式版不能与 Beta 版同时启用/)
  assert.match(source, /关闭或卸载.*Beta/)
  assert.match(source, /FORMAL_BETA_CONFLICT_NOTICE_KEY/)
  assert.match(source, /void remindFormalBetaConflict\(\)/)
})

test("切换卡片时旧 close 事件不会隐藏新卡片工具栏", () => {
  const source = readFileSync("src/plugin.ts", "utf8")
  assert.match(source, /const shownAt = self\.answerToolbarShownAt/)
  assert.match(source, /await delay\(0\.15\)/)
  assert.match(source, /if \(shownAt !== self\.answerToolbarShownAt\) return/)
  assert.match(source, /PopupMenu\.currentMenu\(\)/)
  assert.match(source, /menu\?\.visible/)
  assert.match(source, /samePopupTarget\(expectedTarget, menu\.targetWinRect\)/)
  assert.match(source, /if \(isCurrentNotePopupStillVisible\(\)\) return/)
  assert.match(source, /hideAnswerToolbar\(\)/)
})

test("标签恢复已迁移为手动触发：生命周期不再自动调度，仅随刷新错题分类索引执行", () => {
  const plugin = readFileSync("src/plugin.ts", "utf8")
  const manager = readFileSync("src/mistake-manager.ts", "utf8")
  // 生命周期与调度器全部退役
  assert.doesNotMatch(plugin, /scheduleMistakeTagRecovery/)
  assert.doesNotMatch(manager, /scheduleMistakeTagRecovery|FULL_TAG_RECOVERY_INTERVAL|scheduledRecoveryTokens/)
  // 手动入口：repair 内全量强制恢复（串行队列保留）
  assert.match(manager, /const tagScan = await recoverMistakesFromTags\(\)/)
  assert.match(manager, /let tagRecoveryQueue: Promise<void> = Promise\.resolve\(\)/)
  // HUD 收录标签收编数
  assert.match(manager, /新收编 \$\{tagScan\.added\} 道/)
})

test("卡片弹窗关闭后不再用残留选中节点阻止侧边工具栏隐藏", () => {
  const source = readFileSync("src/plugin.ts", "utf8")
  const start = source.indexOf("async onClosePopupMenuOnNote()")
  const end = source.indexOf("export function queryAddonCommandStatus", start)
  const handler = source.slice(start, end)
  assert.doesNotMatch(handler, /NodeNote\.getSelectedNodes\(\)/)
  assert.doesNotMatch(handler, /selectedNodes\?\.length/)
  assert.match(handler, /hideAnswerToolbar\(\)/)
})

test("错题迁移不再自动提示，旧命令不会重写标签，兼容弹窗保留倒计时", () => {
  const plugin = readFileSync("src/plugin.ts", "utf8")
  const manager = readFileSync("src/mistake-manager.ts", "utf8")
  const webAddon = readFileSync("rails-native/WebAddon.js", "utf8")
  const core = readFileSync("src/rails-core.ts", "utf8")
  const web = readFileSync("web/src/main.jsx", "utf8")
  const sceneStart = plugin.indexOf("sceneWillConnect()")
  const sceneEnd = plugin.indexOf("notebookWillOpen", sceneStart)
  assert.doesNotMatch(plugin.slice(sceneStart, sceneEnd), /legacyMistakeTagMigrationCount|prepareMistakeMigrationForPanelOpen/)
  assert.doesNotMatch(webAddon, /toggleWebPanel[\s\S]{0,500}prepareMistakeMigrationForPanelOpen/)
  assert.match(core, /mistakeRefreshConsentRequired: false/)
  const retired = core.match(/if \(command === "acceptMistakeRefreshConsent"\) \{[\s\S]*?\n  \}/)?.[0]
  assert.ok(retired)
  const result = runInNewContext('(function(command){' + retired + '})("acceptMistakeRefreshConsent")')
  assert.deepEqual({ ...result }, { accepted: false, disabled: true })
  assert.doesNotMatch(retired, /repairAndOrganizeMistakes|rememberLegacyMistakeTagMigration/)
  assert.doesNotMatch(web, /<MistakeRefreshConsent\b|action\("acceptMistakeRefreshConsent"/)
  assert.match(web, /function MistakeRefreshConsent/)
  assert.match(web, /useState\(10\)/)
  assert.match(manager, /mistake-level-refresh\.accepted\.v1/)
  assert.match(web, /接受刷新（\$\{seconds\} 秒）/)
  assert.match(web, /disabled=\{seconds > 0 \|\| accepting\}/)
  assert.match(web, /if \(seconds > 0 \|\| accepting\) return/)
  assert.match(web, /return \(\) => window\.clearInterval\(timer\)/)
  assert.match(web, /onClick=\{onCancel\}/)
  assert.match(manager, /defaults\.boolForKey\(legacyLevelTagMigrationKey\(\)\) && defaults\.boolForKey\(tagSchemeMigrationKey\(\)\)/)
  assert.match(manager, /setBoolForKey\(true, legacyLevelTagMigrationKey\(\)\)[\s\S]*?setBoolForKey\(true, tagSchemeMigrationKey\(\)\)/)
  assert.match(web, />迁移提示</)
  assert.match(web, /0–1级[\s\S]*level level0[\s\S]*不会/)
  assert.match(manager, /legacyMistakeTagMigrationCompleted/)
  assert.match(manager, /rememberLegacyMistakeTagMigration\(\)/)
})

test("两个原生入口都注册点击和拖动回调", () => {
  for (const file of ['src/main.ts', 'src/rails-core.ts']) {
    const source = readFileSync(file, 'utf8')
    for (const callback of ['onMistakeToolbarPress', 'onCardMistakeDrag', 'onCardMistakeExpand', 'onCardMistakePanelLevel', 'onCardMistakePanelReason'])
      assert.ok(source.split(callback).length >= 3)
  }
})

test("错题恢复仍隔离纯答案范围，批量标记不再使用选卡过滤", () => {
  const manager = readFileSync("src/mistake-manager.ts", "utf8")
  assert.match(manager, /answerOnlyBindingScopes\(loadBindings\(\)\)/)
  assert.doesNotMatch(manager, /scanBoundAnswerRecordKeys/)
  assert.doesNotMatch(manager, /recoverBeta12ReversedMistakes/)
  assert.match(manager, /archiveMistakeRecords\(archived\)/)
})

test("索引失效只引导手动重建：查找路径不自动重建，refreshIndex 仅在手动确认之后", () => {
  const plugin = readFileSync("src/plugin.ts", "utf8")
  const matcher = readFileSync("src/matcher.ts", "utf8")
  // 自动重建（检测到失效信号即全量扫描）已被明确否决：任何隐式重建入口都不得存在
  assert.doesNotMatch(plugin, /rebuildIndexAndRematch|自动重建答案索引/)
  assert.doesNotMatch(matcher, /autoRebuildAllowed|AUTO_REBUILD_MIN_INTERVAL_MS/)
  const find = plugin.slice(
    plugin.indexOf("export async function findCurrentAnswer"),
    plugin.indexOf("async function runSafely")
  )
  // 空匹配仍弹窗引导；refreshIndex 只能出现在“刷新索引后重试”确认之后
  const popupIndex = find.indexOf("刷新索引后重试")
  const refreshCall = find.indexOf("await refreshIndex(answerTarget)")
  assert.ok(popupIndex >= 0, "手动刷新引导弹窗必须保留")
  assert.ok(refreshCall > popupIndex, "refreshIndex 仅可由用户确认后触发")
})

test("查找答案按钮单击零等待打开答案，长按打开原生编辑器", () => {
  const plugin = readFileSync("src/plugin.ts", "utf8")
  const toolbar = readFileSync("src/floating-toolbar.ts", "utf8")
  assert.match(toolbar, /new UILongPressGestureRecognizer\(self, "onAnswerToolbarLongPress:"\)/)
  assert.match(toolbar, /answerLongPress\.minimumPressDuration = 0\.55/)
  assert.match(plugin, /export function onAnswerToolbarSingleTap/)
  assert.match(plugin, /self\.answerToolbarTapStartedAt = Date\.now\(\)/)
  assert.match(plugin, /void onAnswerToolbarClick\(\)/)
  assert.doesNotMatch(plugin, /delay\(0\.3\)/)
  assert.match(plugin, /export function onAnswerToolbarLongPress/)
  assert.match(plugin, /findCurrentAnswer\(true, undefined, true\)/)
  assert.match(plugin, /MNUtil\.openNoteEditor\(noteId\)/)
  assert.match(plugin, /cardedit: 1, cardid: noteId/)
  assert.match(plugin, /Date\.now\(\) - Number\(self\.answerToolbarTapStartedAt \|\| 0\) < 500/)
})

test("答案缺失时确认生成且复用唯一同分支", () => {
  const plugin = readFileSync("src/plugin.ts", "utf8")
  assert.match(plugin, /"生成答案卡片"/)
  assert.match(plugin, /buttons: \["刷新索引后重试", "生成答案卡片"\][\s\S]*retry\.buttonIndex < 0/)
  assert.match(plugin, /retry\.buttonIndex === 1[\s\S]*createAnswerCardFromQuestion\(resolved, openInEditor\)/)
  assert.match(plugin, /await refreshIndex\(answerTarget\)[\s\S]*?findCurrentAnswer\(false, questionOverride, openInEditor, owner, sourceOverride\)/)
  assert.doesNotMatch(plugin, /buttons: \["取消", "(?:生成答案卡片|刷新索引后重试)"\]/)
  assert.match(plugin, /lookupQuestionNoteId = String\(lookupQuestion\.note\?\.noteId/)
  assert.match(plugin, /createNoteWithTitleTopicid\(title, notebookId\)/)
  assert.match(plugin, /answerTargetRoot\(answerTarget\)/)
  assert.match(plugin, /selectReusableAnswerParent\(path, candidatesBeforeCreation, answerTarget\.rootNodeId\)/)
  assert.match(plugin, /attachAnswerChild\(targetRoot, createdParent, answerTarget\.notebookId\)/)
  assert.match(plugin, /attachAnswerChild\(answerParent, created, answerTarget\.notebookId\)/)
  assert.match(plugin, /verifyAnswerPlacement\(noteIdOf\(created\), answerTarget\)/)
  const create = plugin.match(/async function createAnswerCardFromQuestion\([\s\S]*?\n\}/)?.[0]
  assert.ok(create)
  assert.doesNotMatch(create, /refreshIndex\(/)
  assert.doesNotMatch(create, /lookupQuestion\.note/)
  assert.doesNotMatch(create, /cloneNotesToTopic/)
  assert.match(create, /deleteBookNote\(noteId\)/)
})

test("复习模式入口冻结当前队列并提供原生导航、信息和退出报告", () => {
  const web = readFileSync("web/src/main.jsx", "utf8")
  const core = readFileSync("src/rails-core.ts", "utf8")
  const review = readFileSync("src/review-mode.ts", "utf8")
  const nativeBridge = readFileSync("rails-native/WebBridgeCommands.js", "utf8")
  assert.match(web, /<ReviewStartButton disabled=\{!visibleRecords\.length\} onStart=\{beginReviewMode\}/)
  assert.match(web, /展开全部题目[^\n]*onClick=\{toggleAllQuestions\}/)
  assert.match(web, /筛选后 [^\n]*visibleRecords\.length[^\n]* 道题/)
  assert.match(web, /if \(!visibleRecords\.length\) return\s+if \(adapter\) return adapter\.start\(visibleRecords\)/)
  assert.match(web, /action\("startReviewMode", \{[\s\S]*records: visibleRecords\.map/)
  assert.match(web, /sourceNoteId: item\.sourceNoteId[\s\S]*sourceNotebookId: item\.sourceNotebookId/)
  assert.match(core, /command === "startReviewMode"[\s\S]*?await chooseReviewWritingMode[\s\S]*?writingMode \? startReviewMode\(payload\?\.records, owner \?\? self, "fixed", writingMode\) : \{ started: false, count: 0 \}/)
  assert.match(nativeBridge, /bridge\(command, payload, context\.addon\)/)
  assert.match(review, /onReviewModeIndex:[\s\S]*onReviewModePrevious:[\s\S]*onReviewModeNext:[\s\S]*onReviewModeAnswer:[\s\S]*onReviewModeExpand:[\s\S]*onReviewModeExit:/)
  assert.match(review, /addTargetActionForControlEvents\(owner, action, 1 << 6\)/)
  assert.match(review, /images\[icon\] \|\|= UIImage\.imageWithDataScale[\s\S]*?review-toolbar\/\$\{icon\}\.png/)
  assert.match(review, /cardLinkReviewIcon !== icon[\s\S]*?setImageForState\(images\[icon\], 0\)/)
  assert.match(readFileSync("build.mjs", "utf8"), /"assets", "review-toolbar"[\s\S]*?addonRoot, "review-toolbar"/)
  for (const icon of ["previous", "forward", "next", "answer", "category", "collapse", "exit", "history", "mark"]) {
    const png = readFileSync("assets/review-toolbar/" + icon + ".png")
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", icon)
    assert.ok(png.readUInt32BE(16) > 0 && png.readUInt32BE(20) > 0, icon)
  }
  assert.doesNotMatch(readFileSync("build.mjs", "utf8"), /review-symbols|loader: \{ "\.svg": "text" \}/)
  assert.equal(reviewToolbarAction({ writingMode: "mindmap" }).icon, "forward")
  assert.equal(reviewToolbarAction({ writingMode: "annotation" }).icon, "next")
  assert.match(review, /cardLinkReviewProgressSvgView \|\|= new UIWebView\([^\n]*width: 30, height: 30/)
  assert.match(review, /function configureReviewSvgSurface[\s\S]*opaque = false[\s\S]*backgroundColor = UIColor\.clearColor\(\)[\s\S]*scrollView\.opaque = false[\s\S]*scrollView\.backgroundColor = UIColor\.clearColor\(\)/)
  assert.match(review, /userInteractionEnabled = false[\s\S]*scrollView\.userInteractionEnabled = false/)
  assert.match(review, /layer\.cornerRadius = radius[\s\S]*layer\.masksToBounds = true/)
  assert.match(review, /configureReviewSvgSurface\(view, 15\)[\s\S]*onReady: \(\) => configureReviewSvgSurface\(view, 15\)/)
  assert.match(review, /reviewProgressSvg\(reviewProgress\(current\)\)[\s\S]*?reviewProgressScript\(\)/)
  assert.match(review, /method: 'setReviewProgress', args: \[progress,/)
  assert.match(review, /active: \(\) => state\(owner\) === current && owner\.cardLinkReviewIndexButton === button && !!panel\.superview && !panel\.hidden/)
  assert.match(review, /cardLinkReviewAnnotationNumber : new \(UILabel as any\)\(numberFrame\)/)
  assert.match(review, /number\.text = String\(current\.index \+ 1\)/)
  assert.match(review, /number\.textAlignment = 1/)
  assert.match(review, /number\.userInteractionEnabled = false/)
  assert.match(review, /accessibilityLabel = title[\s\S]*?button\.enabled = enabled/)
  assert.match(review, /button\.setTitleForState\("", 0\)/)
  assert.doesNotMatch(review, /\["上一题",\s*"‹"\]|\["下一题",\s*"›"\]|\["错题信息",\s*"ⓘ"\]/)
  assert.match(review, /sameMindMap[\s\S]*await focusNoteInMindMapFocusMode\(item\.sourceNoteId\)[\s\S]*openSourceByMistakeId\(item\.recordId, \{ enterFocusMode: true \}\)/)
  assert.doesNotMatch(review, /focusNoteInFloatMindMapById/)
  assert.match(review, /const busy = current\.navigating \|\| !!current\.submitting \|\| annotationCommandBlocked\(current\)/)
  assert.match(review, /'onReviewModePrevious:', 'previous', !busy && current\.index > 0/)
  assert.match(review, /'onReviewModeNext:', action\.icon, !busy/)
  assert.match(review, /current\.index === 0 \? 0\.28 : 1/)
  assert.match(review, /current\.queueFinished === true/)
  assert.match(review, /onReviewModeControlPress:/)
  assert.match(review, /onReviewModeControlRelease:/)
  assert.match(review, /onReviewModeControlHover:/)
  assert.match(review, /UIHoverGestureRecognizer[\s\S]*hoverBackground\(\)/)
  assert.match(review, /colorWithHexString\(HOVER\)\.colorWithAlphaComponent\(0\.14\)/)
  const surface = readFileSync("src/quick-menu-surface.ts", "utf8")
  assert.match(review, /styleAnnotationReviewSurface\(panel, "chrome"\)/)
  assert.match(review, /styleAnnotationReviewSurface\(dropdown, "list"\)/)
  assert.match(surface, /whiteColor\(\)\.colorWithAlphaComponent\(0\.58\)[\s\S]*?cornerRadius = 16[\s\S]*?borderWidth = 0\.5/)
  assert.match(surface, /"#f7f8fa"\)\.colorWithAlphaComponent\(0\.78\)[\s\S]*?cornerRadius = 20[\s\S]*?borderWidth = 0\.75/)
  assert.match(surface, /borderColor = UIColor\.colorWithHexString\("#94a3b8"\)\.colorWithAlphaComponent\(0\.65\)/)
  assert.match(review, /panel\.addGestureRecognizer\(new UIPanGestureRecognizer\(owner, "onMnutilsEntrancePan:"\)\)/)
  for (const horizontal of [true, false]) {
    assert.equal(reviewToolbarHorizontal(horizontal ? 400 : 0, horizontal ? 0 : 350, 800, 700), horizontal)
    for (const count of [7, 8]) {
      const closed = reviewToolbarLayout(horizontal, false, 240, { width: 800, height: 700 }, count)
      const opened = reviewToolbarLayout(horizontal, true, 240, { width: 800, height: 700 }, count)
      assert.equal(opened.buttons.length, count)
      assert.equal(opened.mainWidth, closed.mainWidth)
      assert.ok(opened.width <= 800 && opened.height <= 700)
      for (const [i, b] of opened.buttons.entries()) {
        assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= opened.width && b.y + b.height <= opened.height)
        assert.equal(b.width, closed.buttons[i].width)
        assert.equal(b.height, closed.buttons[i].height)
        if (i) {
          const prev = opened.buttons[i-1]
          assert.ok(horizontal ? b.x >= prev.x + prev.width : b.y >= prev.y + prev.height)
        }
      }
    }
  }
  assert.match(review, /title\.text = current\.items\[current\.index\]\.sourceTitle/)
  assert.match(review, /title\.numberOfLines = 2[\s\S]*title\.lineBreakMode = 4/)
  assert.doesNotMatch(review, /const label = new UILabel\(\)/)
  assert.match(review, /const rows = current\.items\.map[\s\S]*?item\.sourceTitle[\s\S]*?completed\[index\][\s\S]*?select\(\s*rows,/)
  assert.match(review, /state\(self\) !== current\) return[\s\S]*?goTo\(result\.index, self\)/)
  assert.match(web, /sourcePathTitles: item\.sourcePathTitles,\s+level: item\.level,\s+reviewCount: item\.reviewCount,\s+history: item\.history/)
  assert.match(review, /message: current\.algorithm === "fsrs"[\s\S]*?已查看[\s\S]*?不会[\s\S]*?不熟[\s\S]*?掌握/)
  assert.match(review, /title: "本次复习结果"/)
})

test("插件面板原生拖动显式接收 iPad 间接指针", () => {
  const panel = readFileSync("rails-native/WebPanelController.js", "utf8")
  assert.match(panel, /headerPan\.allowedTouchTypes = \[0, 4\]/)
  assert.match(panel, /headerPan\.allowedScrollTypesMask = 3/)
  assert.match(panel, /resizePan\.allowedTouchTypes = \[0, 4\]/)
})

test("多题目脑图绑定开关可持久化关闭并恢复学习集级绑定", () => {
  const settings = readFileSync("src/settings.ts", "utf8")
  const plugin = readFileSync("src/plugin.ts", "utf8")
  const web = readFileSync("web/src/main.jsx", "utf8")
  const core = readFileSync("src/rails-core.ts", "utf8")
  assert.match(settings, /allowSameStudySetMindMap: value\?\.allowSameStudySetMindMap !== false/)
  assert.doesNotMatch(settings, /allowSameStudySetMindMap: true/)
  assert.match(plugin, /setScopedBindingEnabled\(enabled: boolean\)[\s\S]*saveMatcherSettings\(\{ allowSameStudySetMindMap: enabled \}\)/)
  assert.match(plugin, /setBinding\(bindings, questionNotebookId, sourceRootNodeId, target\)/)
  assert.match(core, /command === "setScopedBinding"[\s\S]*setScopedBindingEnabled\(payload\?\.enabled === true\)/)
  assert.match(web, /action\("setScopedBinding", \{ enabled: !data\?\.matching\?\.scopedBinding \}\)/)
})

test("重建索引重置脑图形态探测缓存；工作台剔除已删除答案卡", () => {
  const matcher = readFileSync("src/matcher.ts", "utf8")
  const noteTree = readFileSync("src/note-tree.ts", "utf8")
  const plugin = readFileSync("src/plugin.ts", "utf8")
  assert.match(noteTree, /export function clearNotebookShapeCache\(\)/)
  // refreshIndex 是形态探测缓存唯一能整体纠正的重建时机
  assert.match(matcher, /clearNotebookShapeCache\(\)/)
  const workbench = plugin.slice(
    plugin.indexOf("export function answerWorkbenchData"),
    plugin.indexOf("export async function onMistakeLinkToolbarClick")
  )
  assert.match(workbench, /\.filter\(answerNoteExists\)/)
})

test("面板可见性变化的三条路径都必须调用 refreshAddonCommands（图标选中态同步）", () => {
  const commands = readFileSync("rails-native/WebBridgeCommands.js", "utf8")
  const addon = readFileSync("rails-native/WebAddon.js", "utf8")
  const closeBody = commands.slice(commands.indexOf('command === "closePanel"'), commands.indexOf("closed: true"))
  assert.match(closeBody, /refreshAddonCommands\(\)/)
  // notebookWillOpen 恢复面板 / notebookWillClose 隐藏面板
  const openBody = addon.slice(addon.indexOf("notebookWillOpen"), addon.indexOf("notebookWillClose"))
  assert.match(openBody, /refreshAddonCommands\(\)/)
  const closeAddonBody = addon.slice(addon.indexOf("notebookWillClose"), addon.indexOf("sceneDidDisconnect"))
  assert.match(closeAddonBody, /refreshAddonCommands\(\)/)
  // toggleWebPanel 原有刷新保留
  assert.match(addon, /toggleWebPanel[\s\S]*refreshAddonCommands\(\)/)
})

test("MN Utils 可用时使用 MNButton 创建带插件图标的第二入口", () => {
  const entrance = readFileSync("src/mnutils-entrance.ts", "utf8")
  const plugin = readFileSync("src/plugin.ts", "utf8")
  const core = readFileSync("src/rails-core.ts", "utf8")
  const addon = readFileSync("rails-native/WebAddon.js", "utf8")
  const panel = readFileSync("rails-native/WebPanelController.js", "utf8")
  const colors = readFileSync("src/ui-tokens.ts", "utf8")
  assert.match(entrance, /typeof MNButton !== "undefined"/)
  assert.match(entrance, /MNButton\.new\(/)
  assert.match(entrance, /MNButton\.setImage\(button\.button, `\$\{owner\.mainPath\}\/logo\.png`, 2\)/)
  assert.match(entrance, /button\.addClickAction\(owner, "onMnutilsEntranceClick:"\)/)
  assert.match(entrance, /button\.addPanGesture\(owner, "onMnutilsEntrancePan:"\)/)
  assert.match(entrance, /MNButton\.addLongPressGesture\(button\.button \?\? button, owner, "onMnutilsEntranceLongPress:", 1\)/)
  assert.match(entrance, /color: UI_COLORS\.grayFill[\s\S]*?alpha: 0\.72/)
  assert.match(colors, /accent: "#0e8dfd"/)
  assert.match(colors, /grayFill: "#d8d8dd"/)
  assert.doesNotMatch(entrance, /if \(!MNUtil\.mindmapView\) return/)
  assert.match(entrance, /button\.button\.alpha = 0\.72/)
  assert.match(entrance, /resetAnswerCardPosition\(\)/)
  // v64 长按复位缺陷修复：面板不可见不再阻断答案窗口复位（两个窗口分别判断）
  assert.doesNotMatch(entrance, /isVisible\(controller\)\)\s*\{\s*\n\s*return/)
  assert.match(entrance, /controller && controller\.webView/)
  assert.match(entrance, /__MNAM_WEB_PANEL_GLOBAL__\.resetFrame\(controller\)/)
  assert.doesNotMatch(entrance, /resetAndShowPanel\(controller\)/)
  assert.doesNotMatch(entrance, /controller\.addon\.window =/)
  assert.match(entrance, /studyController\(self\.window\)/)
  assert.match(entrance, /self\.answerCardView && !self\.answerCardView\.hidden && self\.answerCardView\.superview/)
  assert.match(entrance, /sender\.locationInView/)
  assert.match(entrance, /function nearestDock/)
  assert.match(entrance, /ENTRANCE_DOCK_KEY/)
  assert.match(entrance, /storedDock\(\)/)
  assert.match(entrance, /sender\.translationInView\(window\)/)
  assert.match(entrance, /sender\.setTranslationInView\(/)
  assert.match(entrance, /MNUtil\.animate\(update/)
  assert.match(plugin, /notebookWillOpen[\s\S]*ensureMnutilsEntrance\(\)/)
  assert.match(plugin, /sceneDidDisconnect[\s\S]*removeMnutilsEntrance\(\)/)
  assert.match(core, /onMnutilsEntranceClick[\s\S]*onMnutilsEntranceLongPress[\s\S]*onMnutilsEntrancePan/)
  assert.match(addon, /controllerWillLayoutSubviews[\s\S]*call\(core\.instanceMethods, "ensureMnutilsEntrance"\)/)
})

test("答案窗口刷新按钮同时复位位置尺寸并重新载入当前答案", () => {
  const view = readFileSync("src/answer-card-view.ts", "utf8")
  const controls = readFileSync("src/window-controls.ts", "utf8")
  const plugin = readFileSync("src/plugin.ts", "utf8")
  const main = readFileSync("src/main.ts", "utf8")
  assert.match(view, /onRefreshAnswerCard:/)
  assert.match(view, /createWindowControlButton\("[^"]*", "onRefreshAnswerCard:", undefined, owner\)/)
  assert.match(controls, /export function answerControlBarLayout/)
  assert.match(controls, /export function createWindowControlButton/)
  assert.match(view, /owner\.answerCardHtml = next\.html/)
  assert.match(view, /loadAnswerCardDocument\(owner, \{ html, annotationKey \}\)/)
  assert.match(view, /export function refreshAnswerCard\(\)[\s\S]*resetAnswerCardPosition\(\)[\s\S]*if \(self\.answerCardHtml\)[\s\S]*loadAnswerCardDocument\(self\)/)
  assert.match(view, /loadAnswerPreview\(owner\.answerCardWebView, owner\.answerCardHtml, "native", html => answerInkDocument\(owner, html\)\)/)
  assert.match(readFileSync("src/answer-preview-mode.ts", "utf8"), /view\.loadHTMLStringBaseURL\(decorate \? decorate\(document\) : document, null\)/)
  assert.match(plugin, /export function onRefreshAnswerCard/)
  assert.match(main, /onRefreshAnswerCard/)
})

test("答案窗口关闭、定位、刷新与候选按钮共用连续胶囊规格", () => {
  const view = readFileSync("src/answer-card-view.ts", "utf8")
  const controls = readFileSync("src/window-controls.ts", "utf8")
  assert.match(view, /createWindowControlButton\("✕", "onCloseAnswerCard:", undefined, owner\)/)
  assert.match(view, /createWindowControlButton\("↗", "onLocateAnswerCard:", undefined, owner\)/)
  assert.match(view, /createWindowControlButton\("[^"]*", "onRefreshAnswerCard:", undefined, owner\)/)
  assert.doesNotMatch(controls, /systemImageNamed|setImageForState/)
  assert.match(view, /createWindowControlButton\("", "onChooseAnswerCandidate:", true, owner\)/)
  assert.match(controls, /ANSWER_BAR_CONTROL_WIDTH = 44/)
  assert.match(controls, /ANSWER_BAR_HEIGHT = 36/)
  assert.match(controls, /const barWidth = count \* ANSWER_BAR_CONTROL_WIDTH/)
  assert.match(controls, /button\.layer\.cornerRadius = 0/)
  assert.match(controls, /onAnswerControlPress:/)
  assert.match(controls, /onAnswerControlRelease:/)
  assert.match(controls, /titleEdgeInsets = \{ top: 0, left: 0, bottom: 0, right: 0 \}/)
})

test("答案窗口控件合并为可左右换边的悬浮条，候选复用原生弹窗", () => {
  const view = readFileSync("src/answer-card-view.ts", "utf8")
  const controls = readFileSync("src/window-controls.ts", "utf8")
  const plugin = readFileSync("src/plugin.ts", "utf8")
  const core = readFileSync("src/rails-core.ts", "utf8")
  const matcher = readFileSync("src/matcher.ts", "utf8")
  const domain = readFileSync("src/domain.ts", "utf8")
  // 三个控件位于共享半透明悬浮条内，候选仅在多答案时显示。
  assert.match(view, /createWindowControlButton\("", "onChooseAnswerCandidate:", true, owner\)/)
  assert.match(controls, /button\.addTargetActionForControlEvents\(owner, action, 1 << 6\)/)
  assert.match(view, /const controlBar = new UIView/)
  assert.match(view, /styleWindowControlCapsule\(controlBar\)/)
  assert.match(view, /controlBar\.addSubview\(closeButton\)[\s\S]*controlBar\.addSubview\(refreshButton\)[\s\S]*controlBar\.addSubview\(candidatesButton\)/)
  assert.match(view, /owner\.answerCardControlBar = controlBar/)
  assert.match(view, /owner\.answerCandidatesButton = candidatesButton/)
  assert.match(view, /export function syncAnswerCandidatesControl/)
  assert.match(view, /if \(count < 2\) \{[\s\S]*?answerCandidatesButton\.hidden = true/)
  // 悬浮条整体跟随关闭按钮位置设置；右侧时控件顺序镜像。
  assert.match(view, /answerControlBarLayout\(width, side, candidatesVisible\)/)
  assert.match(controls, /close: slot\(left \? 0 : count - 1\)/)
  assert.match(controls, /locate: slot\(left \? 1 : count - 2\)/)
  assert.match(controls, /candidates: slot\(left \? 3 : 0\)/)
  assert.match(view, /setTitleForState\(String\(safeIndex \+ 1\), 0\)/)
  // 选择器与切换逻辑：路径、标准答案标记、正文摘要和弹窗文案沿用 beta.61。
  assert.match(plugin, /export async function onChooseAnswerCandidate/)
  assert.match(plugin, /\[\.\.\.candidate\.pathTitles\]\.reverse\(\)\.join\(" \/ "\)/)
  assert.match(plugin, /answerText\(candidate\)\.replace\(\/\\s\+\/g, " "\)\.slice\(0, 42\)/)
  assert.match(plugin, /`找到 \$\{candidates\.length\} 个答案`/)
  assert.match(plugin, /"请选择要展示的答案卡片"/)
  assert.match(core, /instanceMethods:[\s\S]*onChooseAnswerCandidate/)
  assert.match(plugin, /showAnswerCard\(answerCardHtml\(answer, questionTitle, undefined, true, true, \{[\s\S]*?excludeAnswerInk: true, respectCommentDisplay: true[\s\S]*?\}\), owner, annotationKey\)/)
  assert.match(plugin, /question === answerQuestion && self\.answerCardView && !self\.answerCardView\.hidden\) await showAnswer\(/)
  // 候选数按答案卡去重；多答案记忆的行为由 personal-preferences.test.ts 验证。
  assert.match(domain, /export function distinctAnswers[\s\S]*answer\.noteId \|\| answer\.id/)
  // 自绘下拉和卡片内 HTML 候选条均已退役。
  assert.doesNotMatch(view, /answerCandidatesDropdown|answerCardCandidateButtons|CANDIDATE_ROW_HEIGHT/)
  assert.doesNotMatch(matcher, /candidateBarHtml|AnswerCandidateOption/)
  assert.doesNotMatch(core, /switchAnswerCandidate/)
})

test("答案窗口置顶校正随显示启动并在关闭后停止", () => {
  const view = readFileSync("src/answer-card-view.ts", "utf8")
  assert.match(view, /ANSWER_WINDOW_Z_POSITION = 100000/)
  assert.match(view, /bringSubviewToFront\?\.\(view\)/)
  assert.match(view, /NSTimer\.scheduledTimerWithTimeInterval\([\s\S]*true,[\s\S]*keepAnswerCardInFront/)
  assert.match(view, /export function closeAnswerCard[\s\S]*stopAnswerCardFrontCorrection\(\)/)
})

test("答案窗口定位当前答案并为脑图绑定手写启用双击切换", () => {
  const plugin = readFileSync("src/plugin.ts", "utf8")
  const matcher = readFileSync("src/matcher.ts", "utf8")
  const main = readFileSync("src/main.ts", "utf8")
  assert.match(plugin, /owner\.answerCardAnswerNoteId = answer\.noteId/)
  assert.match(plugin, /export async function onLocateAnswerCard[\s\S]*focusNoteInFloatMindMap\(noteId\)/)
  assert.match(main, /onLocateAnswerCard/)
  assert.match(plugin, /answerCardHtml\(answer, questionTitle, undefined, true, true, \{/)
  assert.match(matcher, /readBoundMindMapHandwriting\(answer\.notebookId, answer\.noteId\)/)
  assert.match(matcher, /includeBoundHandwriting && contentOptions\.handwriting !== false[\s\S]*?appendBoundMindMapHandwriting\([\s\S]*?readBoundMindMapHandwriting\(answer\.notebookId, answer\.noteId\),\s+includeRuntime/)
})

test("插件面板默认与复位位置位于左侧垂直中部", () => {
  const panel = readFileSync("rails-native/WebPanelController.js", "utf8")
  assert.match(panel, /function defaultFrame[\s\S]*x: 16,[\s\S]*y: Math\.max\(safeAreaTop\(controller\), \(bounds\.height - height\) \/ 2\)/)
})

test("答案窗口胶囊按压驱动整体果冻回弹并尊重减弱动态", () => {
  const view = readFileSync("src/answer-card-view.ts", "utf8")
  const plugin = readFileSync("src/plugin.ts", "utf8")
  const core = readFileSync("src/rails-core.ts", "utf8")
  assert.match(view, /export function onAnswerControlPress/)
  assert.match(view, /animateAnswerControlJelly\(0\.94, 1\.08\)/)
  assert.match(view, /animateAnswerControlJelly\(1\.04, 0\.96\)/)
  assert.match(view, /animateAnswerControlJelly\(0\.985, 1\.02\)/)
  assert.match(view, /isReduceMotionEnabled/)
  assert.match(plugin, /onAnswerControlPress, onAnswerControlRelease/)
  assert.match(core, /onAnswerControlPress[\s\S]*onAnswerControlRelease/)
})

test("关闭按钮位置设置即时同步答案窗口且不会创建、显示或复位窗口", () => {
  const view = readFileSync("src/answer-card-view.ts", "utf8")
  const plugin = readFileSync("src/plugin.ts", "utf8")
  const core = readFileSync("src/rails-core.ts", "utf8")
  const panel = readFileSync("rails-native/WebPanelController.js", "utf8")
  assert.match(view, /export function syncAnswerCardWindowControlSide[\s\S]*if \(!self\.answerCardView\) return[\s\S]*layoutAnswerCardWindowControls/)
  assert.doesNotMatch(view.match(/export function syncAnswerCardWindowControlSide[\s\S]*?\n\}/)?.[0] || "", /hidden = false|addSubview|resetAnswerCardPosition/)
  assert.match(plugin, /export function onPanelCloseButtonSideChanged[\s\S]*syncAnswerCardWindowControlSide/)
  assert.match(core, /instanceMethods:[\s\S]*onPanelCloseButtonSideChanged/)
  assert.match(panel, /setCloseButtonSide[\s\S]*onPanelCloseButtonSideChanged\(normalized\)/)
})

test("原题跳转：以真实焦点为成功判据，官方聚焦失败后才恢复 UI 状态", () => {
  const navigation = readFileSync("src/note-navigation.ts", "utf8")
  const manager = readFileSync("src/mistake-manager.ts", "utf8")
  const web = readFileSync("web/src/main.jsx", "utf8")
  assert.match(navigation, /function focusNoteInMindmapByOfficialApi\(noteId: string\)/)
  assert.match(navigation, /MN\.studyController\.focusNoteInMindMapById\(noteId\)/)
  assert.match(navigation, /function bookToMindMapSyncState\(\): SyncStateProbe/)
  assert.match(navigation, /MNCommand\.canSyncBookToMindMap\(\)/)
  assert.match(navigation, /await focusWithFallback\(noteId, runId\)[\s\S]*?if \(result === "focused"\) return options\.enterFocusMode \? LOCATE_FOCUS_MODE_HINT : undefined[\s\S]*?finally \{\s*clearPendingNavigation\(runId\)/)
  assert.match(navigation, /result === "sync-off" \? LOCATE_SYNC_OFF_HINT : LOCATE_TIMEOUT_HINT/)
  assert.match(navigation, /跳转失败，请检查脑图文档同步模式/)
  assert.match(navigation, /const hint = await focusPendingNavigation\(target\)\s*if \(hint\) self\.mn4PendingLocateHint = hint/)
  assert.match(navigation, /export async function openNoteInMindMap\([\s\S]*options: OpenNoteInMindMapOptions = \{\}[\s\S]*Promise<string \| undefined>/)
  assert.match(manager, /export async function openSourceByMistakeId\([\s\S]*options: \{ enterFocusMode\?: boolean \} = \{\}[\s\S]*Promise<\{ locateHint\?: string \}>/)
  assert.match(web, /<MistakeBrowser[\s\S]*showLocateHint=\{showLocateHint\}/)
  assert.match(web, /<DueReviewList[\s\S]*showLocateHint=\{showLocateHint\}/)
  assert.match(web, /function DueReviewList\(\{[^}]*\bfocusRecordId\b[^}]*\}\)/)
  assert.match(navigation, /setUIStatusByConfigAsync/)
  assert.match(navigation, /selectNotesInMindmap/)
  assert.doesNotMatch(navigation, /retryPendingNavigation|focusPendingNote/)
})

test("跨学习集优先直开文档、缺失时派发官方链接，前台与 notebookWillOpen 共用聚焦入口", () => {
  const navigation = readFileSync("src/note-navigation.ts", "utf8")
  assert.match(navigation, /const openStudySet = controller\?\.openNotebookAndDocument[\s\S]*?openStudySet\.call\(controller, target\.notebookId, docMd5\)\s+dispatched = true/)
  assert.match(navigation, /if \(!dispatched\) \{\s*try \{\s*MN\.app\.openURL\(genNSURL\(notebookReferenceUrl\(target\.notebookId\), true\)\)/)
  assert.match(navigation, /if \(isTargetStudySetReady\(target\.notebookId\)\) return focusPendingNavigation\(target\)/)
  assert.match(navigation, /PENDING_NAVIGATION_MAX_AGE_MS = 30_000/)
  assert.match(navigation, /从跨学习集接力记录恢复定位/)
  assert.match(navigation, /忽略非目标学习集/)
  assert.match(navigation, /locateJumpCrossStudySet\(\{ \.\.\.options, noteId, notebookId: actualNotebookId, runId, createdAtMs: Date\.now\(\) \}, note\.docMd5\)/)
  assert.match(navigation, /savePendingNavigation\(target, true\)/)
  assert.match(navigation, /crossStudyFocus\.get\(target\.runId\)[\s\S]*?locateJumpInCurrentStudySet\(target\.noteId, target\.runId, target\)\s*\.finally\(\(\) => crossStudyFocus\.delete\(target\.runId\)\)/)
  assert.match(navigation, /const hint = await focusPendingNavigation\(target\)/)
  assert.match(navigation, /controller\.changeFocusToNote\(target\)/)
  assert.match(navigation, /controller\.changeFocusToNote\(target\)[\s\S]*await delay\(0\.08\)[\s\S]*focusNoteInMindmapByOfficialApi\(noteId\)/)
  const focusModeBody = navigation.match(/export async function focusNoteInMindMapFocusMode[\s\S]*?\n\}/)?.[0] || ""
  assert.doesNotMatch(focusModeBody, /isTargetFocused\(noteId\)/)
})

test("卡片侧边按钮开关持久化且不再关闭全局后台服务", () => {
  const addon = readFileSync("rails-native/WebAddon.js", "utf8")
  const core = readFileSync("src/rails-core.ts", "utf8")
  const bridge = readFileSync("rails-native/WebBridgeCommands.js", "utf8")
  const panel = readFileSync("rails-native/WebPanelController.js", "utf8")
  const navigation = readFileSync("src/note-navigation.ts", "utf8")
  const settings = readFileSync("src/settings.ts", "utf8")
  assert.match(settings, /cardToolbarEnabled: value\?\.cardToolbarEnabled !== false/)
  assert.doesNotMatch(addon, /GLOBAL_ENABLED_KEY|mnAnswerMatcherPluginEnabled|runtimeControl/)
  // 状态由普通 JS 服务拥有，不暴露 JSExtension 自定义 boolean selector。
  assert.doesNotMatch(addon, /methods\.(?:set|is)PluginEnabled = function/)
  assert.match(core, /cardToolbar: \{ isEnabled: isCardToolbarEnabled, setEnabled: setCardToolbarEnabled \}/)
  assert.match(bridge, /cardToolbar\.setEnabled\([\s\S]*context\.addon\)/)
  assert.doesNotMatch(core, /export const runtimeControl/)
  // Bridge：dashboard 附加 pluginEnabled；设置页经 setPluginEnabled 命令改状态
  assert.match(bridge, /command === "setPluginEnabled"/)
  assert.match(bridge, /value\.matching\.pluginEnabled = context\.pluginEnabled\(\)/)
  // PanelController 仍给设置页提供同一套持久化和布局函数。
  assert.match(panel, /panelCloseButtonSide: panelCloseButtonSide/)
  assert.match(panel, /setPanelCloseButtonSide: setCloseButtonSide/)
  // 跨学习集定位跳转：跳过面板恢复时的自动刷新（跳转不改变错题数据）
  assert.match(navigation, /self\.mn4LocateJumpStartedAtMs = Date\.now\(\)/)
  assert.match(addon, /methods\.shouldSuppressPanelReload = function/)
  assert.match(panel, /window\.__onPanelShow&&window\.__onPanelShow\(" \+ \(skipReload \? "true" : "false"\)/)
})
