import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { transpileModule, createSourceFile, ScriptTarget, isFunctionDeclaration } from 'typescript'
import { windowOpacityFixture } from './window-opacity-fixture'
import { reviewResultHint, reviewMistake, REVIEW_CURVES, type MistakeLevel, type MistakeRecord, type MistakeReviewCurves } from '../src/mistake-domain'

const plain = (value: any): any => JSON.parse(JSON.stringify(value))
const flush = () => new Promise(resolve => setImmediate(resolve))

function harness(size = { width: 900, height: 700 }, deferred = false, reduced = false) {
  const animations: number[] = [], delays: number[] = []
  class View {
    frame: any; bounds: any; layer: any = {}; subviews: any[] = []; superview: any
    hidden = false; enabled = true; titleLabel: any = {}; title = ''; text = ''; backgroundColor: any
    constructor(frame: any = {}) { this.frame = frame; this.bounds = { x: 0, y: 0, width: frame.width, height: frame.height } }
    addGestureRecognizer(g: any) { g.view = this }
    removeGestureRecognizer(g: any) { g.view = undefined }
    addSubview(view: any) { this.subviews.push(view); view.superview = this }
    bringSubviewToFront(view: any) { this.subviews = this.subviews.filter(item => item !== view); this.subviews.push(view) }
    removeFromSuperview() { if (this.superview) this.superview.subviews = this.superview.subviews.filter((item: any) => item !== this); this.superview = undefined }
    setImageForState(image: any) { (this as any).image=image }
    setTitleForState(title: string) { this.title = title }
    setTitleColorForState(color: any) { (this as any).textColor = color }
    addTargetActionForControlEvents(owner: any, selector: string, event: number) {
      (this as any).target = owner
      if (event === 1) (this as any).down = selector
      else (this as any).selector = selector
    }
  }
  const host = new View({ x: 0, y: 0, ...size }), owner: any = { window: host }
  const writes: any[] = [], attempts: any[] = []
  let fail = false
  const pending: Array<() => void> = [], pendingWrites: Array<() => void> = []
  const windowOpacity = windowOpacityFixture(View)
  const color = (value: any, alpha = value === 'clear' ? 0 : 1): any => ({ value, alpha, colorWithAlphaComponent: (alpha: number) => color(value, alpha) })
  const reasons = {}, native = {}
  const scope: any = { exports: {}, self: owner, Promise, Error, UIView: View, UIScrollView: View, UILabel: class extends View { textColor = {...color('ink'),hexStringValue:'#111111'} },
    UIImageView: View, JSB: {defineClass: (_name:string, methods:any) => ({new:()=>methods})},
    UIToolbar: View, UITapGestureRecognizer: class {}, UILongPressGestureRecognizer: class {},
    UIAccessibility: { isReduceMotionEnabled: reduced },
    MNUtil: { animate: (update: () => void, duration: number) => { animations.push(duration); update(); return Promise.resolve() } },
    UIFont: { systemFontOfSize: (size: number) => size }, UIButton: { buttonWithType: () => new View() },
    UIColor: { clearColor: () => color('clear'), whiteColor: () => color('white'), colorWithHexString: color },
    require: (name: string) => {
      if (name === 'marginnote') return { showHUD() {}, delay: (duration: number) => {
        delays.push(duration)
        return deferred ? new Promise<void>(resolve => pending.push(resolve)) : Promise.resolve()
      } }
      if (name === './card-side-native') return native
      if (name === './window-opacity') return windowOpacity
      if (name === './error-reasons') return reasons
      if (name === './ui-tokens') return { UI_COLORS: { surface: '#f7f8fa', accent: '#0066ff', level0: '#f00', level1: '#f80', level2: '#080' } }
      throw Error(name)
    } }
  runInNewContext(transpileModule(readFileSync('src/error-reasons.ts', 'utf8'), { compilerOptions: { module: 1, target: 7 } }).outputText,
    { ...scope, exports: reasons, __MNAM_SCENE_WORKBENCH_GLOBAL__: {
      ensureReady: () => !!owner.template, enabled: () => true, sceneToken: () => 'test',
      openReviewAnnotation: () => ({ reasons: owner.template })
    } })
  const visualScope = {...scope,exports:native}
  runInNewContext(transpileModule(readFileSync('src/card-side-native.ts','utf8'), { compilerOptions: { module: 1, target: 7 } }).outputText, visualScope)
  runInNewContext(transpileModule(readFileSync('src/card-mistake-panel.ts', 'utf8'), { compilerOptions: { module: 1, target: 7 } }).outputText, scope)
  const api = scope.exports
  return { api, scope, visualScope, owner, host, writes, attempts, animations, delays, pending,
    fail() { fail = true },
    unblock() { const release = pendingWrites.shift(); assert.ok(release, '必须已有等待中的提交'); release() },
    async open(current?: number, blocking = false, reviewHint: (level: MistakeLevel) => string = level => reviewResultHint(undefined, level), onSaved: (feedback: any) => void = () => {}) {
      const result = api.showCardMistakePanel(owner, host, { x: 300, y: 250, width: 100, height: 80 }, '事件题目', current, async (feedback: any) => {
        attempts.push(plain(feedback))
        if (blocking) await new Promise<void>(resolve => pendingWrites.push(resolve))
        if (fail) { fail = false; throw Error('标签写入失败，请重试') }
        writes.push(plain(feedback))
        onSaved(feedback)
      }, reviewHint)
      await flush()
      return { result, panel: owner.cardMistakePanel }
    } }
}

test('等级天数复用默认及自定义曲线，已有同档推进、换档归零和掌握结束', async () => {
  const cases = [
    { record: undefined, curves: REVIEW_CURVES, expected: ['不会 +1天', '不熟 +2天', '掌握 +14天'] },
    { record: { level: 0, reviewCount: 0 }, curves: { 0: [2, 6, 12], 1: [4, 9], 2: [20] }, expected: ['不会 +6天', '不熟 +4天', '掌握 +20天'] },
    { record: { level: 1, reviewCount: 9 }, curves: { 0: [2, 6, 12], 1: [4, 9], 2: [20] }, expected: ['不会 +2天', '不熟 +9天', '掌握 +20天'] },
    { record: { level: 2, reviewCount: 0 }, curves: REVIEW_CURVES, expected: ['不会 +1天', '不熟 +2天', '掌握 结束'] }
  ]
  for (const item of cases) {
    const h = harness(), record = item.record as Pick<MistakeRecord, 'level' | 'reviewCount'> | undefined
    const { panel, result } = await h.open(record?.level, false, level => reviewResultHint(record, level, item.curves))
    assert.deepEqual(plain(panel.levels.map((view: any) => view.title)), item.expected)
    assert.deepEqual(h.writes, [], '显示提示不保存或推进记录')
    panel.outside.locationInView = () => ({ x: 0, y: 0 })
    h.api.onCardMistakePanelOutsideTap(panel.outside)
    assert.deepEqual(plain(await result), { cancelled: true })
  }
})

test('卡片命令把目标题最新记录与当前自定义曲线接到原生等级提示', async () => {
  const source = readFileSync('src/plugin.ts', 'utf8'), ast = createSourceFile('plugin.ts', source, ScriptTarget.Latest, true)
  const fn = ast.statements.find(node => isFunctionDeclaration(node) && node.name?.text === 'executeCardMenuCommand')!
  const host = {}, owner = { window: {} }, card = { noteId: 'event-card' }, anchor = { x: 1, y: 2, width: 3, height: 4 }
  let record: Pick<MistakeRecord, 'level' | 'reviewCount'> = { level: 0, reviewCount: 0 }
  let curves: MistakeReviewCurves = { 0: [2, 6, 12], 1: [4, 9], 2: [20] }
  let hint!: (level: MistakeLevel) => string
  const scope: any = { exports: {}, Application: { sharedInstance: () => ({ studyController: () => ({ view: { window: host } }) }) },
    cardMistakeAnchor: () => anchor, hideAnswerToolbar() {}, currentNotebookId: () => 'event-book',
    MN: { db: { getNoteById: (id: string) => { assert.equal(id, 'event-card'); return card } } },
    NodeNote: class { note: any; title = '事件题目'; constructor(note: any) { this.note = note } },
    runCardMenuCommand: (_command: any, noteID: string, deps: any) => deps.showFeedback({ noteID, notebookID: 'event-book' }, 0, async () => {}),
    mistakeRecordForSourceQuestion: (question: any, notebookID: string) => { assert.equal(question.note, card); assert.equal(notebookID, 'event-book'); return record },
    loadMatcherSettings: () => ({ mistakeReviewCurves: curves }), reviewResultHint,
    showCardMistakePanel: (value: any, parent: any, rect: any, title: string, level: number, submit: any, reviewHint: typeof hint) => {
      assert.equal(value, owner); assert.equal(parent, host); assert.equal(rect, anchor)
      assert.equal(title, '事件题目'); assert.equal(level, 0); assert.equal(typeof submit, 'function')
      hint = reviewHint
      return Promise.resolve({})
    } }
  runInNewContext(transpileModule(fn.getText(ast), { compilerOptions: { module: 1, target: 7 } }).outputText, scope)
  await scope.exports.executeCardMenuCommand('markMistake', 'event-card', owner)
  assert.equal(hint(0), '+6天')
  record = { level: 1, reviewCount: 0 }
  curves = { 0: [3, 7], 1: [5, 11], 2: [30] }
  assert.equal(hint(0), '+3天')
  assert.equal(hint(1), '+11天')
  record = { level: 2, reviewCount: 0 }
  assert.equal(hint(2), '结束')
})

test('卡片锚点只接受同一事件卡片矩形或同 ID 的真实选中视图', () => {
  const source = readFileSync('src/floating-toolbar.ts', 'utf8'), ast = createSourceFile('toolbar.ts', source, ScriptTarget.Latest, true)
  const fn = ast.statements.find(node => isFunctionDeclaration(node) && node.name?.text === 'cardMistakeAnchor')!
  let selected: any[] = []
  const scope: any = { exports: {}, Application: { sharedInstance: () => ({ studyController: () => ({ notebookController: { mindmapView: { get selViewLst() { return selected } } } }) }) } }
  runInNewContext(transpileModule(fn.getText(ast), { compilerOptions: { module: 1, target: 7 } }).outputText, scope)
  const window = { frame: { x: 20, y: 30 } }, host = { frame: { x: 80, y: 30 } }
  const owner = { window, answerToolbarNoteId: 'event', answerToolbarTargetRect: { x: 300, y: 200, width: 100, height: 80 } }
  assert.deepEqual(JSON.parse(JSON.stringify(scope.exports.cardMistakeAnchor(owner, 'event', window))), owner.answerToolbarTargetRect)
  assert.deepEqual(JSON.parse(JSON.stringify(scope.exports.cardMistakeAnchor(owner, 'event', host))), { x: 220, y: 170, width: 100, height: 80 })
  const cold = { window, cardLinkMenuAnchor: { id: 'event', rect: owner.answerToolbarTargetRect } }
  assert.deepEqual(JSON.parse(JSON.stringify(scope.exports.cardMistakeAnchor(cold, 'event', window))), owner.answerToolbarTargetRect)
  assert.equal(scope.exports.cardMistakeAnchor(cold, 'other', host), undefined)
  assert.equal(scope.exports.cardMistakeAnchor(owner, 'other', host), undefined)
  selected = [{ note: { noteId: 'other' }, view: { superview: {}, bounds: {}, convertRectToView: () => ({ x: 40, y: 50, width: 60, height: 70 }) } }]
  assert.deepEqual(JSON.parse(JSON.stringify(scope.exports.cardMistakeAnchor(owner, 'other', host))), { x: 40, y: 50, width: 60, height: 70 })
  assert.equal(scope.exports.cardMistakeAnchor(owner, 'absent', host), undefined)
  selected[0].view.convertRectToView = () => ({ x: NaN, y: 0, width: 20, height: 20 })
  assert.equal(scope.exports.cardMistakeAnchor(owner, 'other', host), undefined)
  selected[0].view.convertRectToView = () => { throw Error('native conversion failed') }
  assert.equal(scope.exports.cardMistakeAnchor(owner, 'other', host), undefined)
  selected[0].view.superview = undefined
  assert.equal(scope.exports.cardMistakeAnchor(owner, 'other', host), undefined)
})


function drag(h: any, panel: any, start: any) {
  let point = { x: start.frame.x + 10 + start.superview.frame.x, y: start.frame.y + 10 + start.superview.frame.y }
  const sender = { state: 1, view: start, locationInView: () => point }
  h.api.onCardMistakeDrag(sender)
  return (state: number, b?: any, offset = 12) => {
    sender.state = state
    point = b ? { x: b.frame.x + offset + b.superview.frame.x, y: b.frame.y + 12 + b.superview.frame.y } : { x: 0, y: 0 }
    return h.api.onCardMistakeDrag(sender)
  }
}

test('等级和模板错因在同一手势中一次保存，快速回退换行，旧事件无效', async () => {
  const h = harness()
  h.owner.template = [{ key: 'old-id', label: '自定义' }]
  const { panel:p } = await h.open()
  const before = plain(p.view.frame)
  const move = drag(h,p,p.levels[0])
  move(2,p.reasons[0])
  move(2,p.levels[1])
  assert.deepEqual(plain(p.view.frame), before)
  await move(3,p.reasons[0])
  await move(3,p.reasons[0])
  assert.deepEqual(h.writes, [{level:1,reason:{key:'old-id',label:'自定义'},oneShot:true}])
  assert.equal(h.host.subviews.length, 0)
})

test('取消、空白、关闭不写入，不启动大面积拦截层', async () => {
  for (const end of [3,4,5]) {
    const h = harness()
    const { panel:p, result } = await h.open()
    assert.equal(h.host.subviews.length,2)
    assert.equal(p.view.subviews[0].subviews[0].translucent,true)
    assert.equal(p.outside.cancelsTouchesInView,false)
    const move = drag(h,p,p.levels[0])
    move(end)
    assert.equal((await result).cancelled,true)
    assert.equal(h.attempts.length,0)
  }
})

test('普通按钮和辅助按钮支持无拖动操作，失败重试，忙时忽略重复点击', async () => {
  const h = harness()
  const {panel:p} = await h.open(undefined,true)
  h.api.onCardMistakeExpand(p.arrows[0])
  assert.equal(h.attempts.length,0)
  h.fail()
  const attempt = h.api.onCardMistakePanelReason(p.reasons[0])
  h.api.onCardMistakePanelReason(p.reasons[1])
  assert.equal(h.attempts.length,1)
  h.unblock()
  await attempt
  assert.equal(h.owner.cardMistakePanel,p)
  const retry = h.api.onCardMistakePanelLevel(p.levels[2])
  h.unblock()
  await retry
  assert.deepEqual(h.writes,[{level:2}])
  assert.equal(h.attempts.length,2)
})

test('左右边缘与短窗口反向展开，减少动态效果，等级松手无需错因', async () => {
  const h = harness({width:360,height:180},false,true)
  for (const x of [8,246]) {
    const card = {x,y:80,width:106,height:84}
    const g = h.api.cardMistakeGeometry(card,h.host.bounds,true)
    assert.equal(g.direction,x===8?1:-1)
    assert.ok(g.frame.x >= 6 && g.frame.x+g.frame.width <= 354)
    assert.ok(g.frame.y >= 6 && g.frame.y+g.frame.height <= 174)
  }
  const {panel:p} = await h.open(2)
  const move = drag(h,p,p.levels[1])
  await move(3,p.levels[1])
  assert.deepEqual(h.writes,[{level:1}])
  assert.deepEqual(h.animations,[])
})

test('异步加载期间关闭不会挂回旧面板',async()=>{
  const h=harness(undefined,true)
  const {result}=await h.open()
  h.api.closeCardMistakePanel(h.owner)
  h.pending.shift()!()
  assert.equal((await result).cancelled,true)
  assert.equal(h.host.subviews.length,0)
})

test('真实侧边入口按下即挂等级，选择变化仍提交原批次，宿主关闭不劫持，松手去重', async () => {
  const h = harness()
  const owner = h.owner
  const source = readFileSync('src/plugin.ts','utf8')
  const ast = createSourceFile('plugin.ts',source,ScriptTarget.Latest,true)
  const functions = ast.statements.filter(n => isFunctionDeclaration(n) && ['onMistakeToolbarPress','openSideFeedback','onMistakeToolbarClick'].includes(n.name?.text || '')).map(n => n.getText(ast)).join('\n')
  const writes: any[] = []
  let selection = ['a','b']
  owner.answerToolbar = { frame: {x:40,y:100,width:106,height:84},superview:h.host }
  owner.mistakeToolbarButton = {setTitleColorForState(){},frame:{x:4,y:43,width:98,height:37},superview:owner.answerToolbar}
  owner.cardLinkSideBook='book'
  owner.answerToolbarNoteId='a'
  const scope:any = { exports:{}, self:owner, ...h.api, currentNotebookId:()=> 'book',
    selectedQuestions:()=>selection.map(noteId=>({note:{noteId}})),loadMatcherSettings:()=>({}),reviewResultHint,
    MN:{db:{getNotebookById:()=>({}),getNoteById:(noteId:string)=>({noteId})}},notebookContainsNote:()=>true,
    NodeNote:class {constructor(public note:any){}},mistakeRecordForSourceQuestion:()=>undefined,
    showHUD(){},notifyWorkbenchDataChanged(){},sceneErrorReasons:async()=>[{key:'legacy',label:'漏项'}],
    markQuestionsAsMistakes:async(q:any[],book:string,level:number,reason:any)=>{writes.push([q.map(item=>item.note.noteId),book,level,reason]);return {added:2,updated:0,failed:0}},
    markQuestionAsMistake:async(q:any,book:string,level:number)=>{writes.push([q.note.noteId,book,level]);return {}}
  }
  runInNewContext(transpileModule(functions,{compilerOptions:{module:1,target:7}}).outputText,scope)
  let point = {x:80,y:160}
  const sender = {state:1,view:owner.mistakeToolbarButton,locationInView:()=>point}
  const press = scope.exports.onMistakeToolbarPress
  press(sender)
  const p = owner.cardMistakePanel
  assert.equal(p.levels.length,3)
  selection=['other']
  await flush()
  sender.state=2
  point={x:p.view.frame.x+30,y:p.view.frame.y+20}
  press(sender)
  sender.state=3
  point={x:p.reasonArea.frame.x+30,y:p.reasonArea.frame.y+18}
  press(sender);press(sender)
  await flush()
  assert.deepEqual(plain(writes),[[['a','b'],'book',0,{key:'legacy',label:'漏项'}]])
  owner.answerToolbar.hidden=false
  await scope.exports.onMistakeToolbarClick(sender.view)
  assert.equal(owner.cardMistakePanel,undefined,'同一次释放的 touchUp 不重开')
  press(sender.view)
  await scope.exports.onMistakeToolbarClick(sender.view)
  assert.ok(owner.cardMistakePanel,'下一次独立点击立即生效')
  await h.api.onCardMistakePanelLevel(owner.cardMistakePanel.levels[1])
  assert.deepEqual(plain(writes[1]),['a','book',1])
})

test('按住旗帜回退或系统取消均不接受之前的错因',async()=>{
  for(const state of [3,4]){
    const h=harness(), owner=h.owner
    owner.answerToolbar={frame:{x:600,y:80,width:106,height:84}}
    owner.mistakeToolbarButton={setTitleColorForState(){},frame:{x:4,y:43,width:98,height:37},superview:owner.answerToolbar}
    const result=h.api.showCardMistakePanel(owner,h.host,owner.answerToolbar.frame,'题目',undefined,async(f:any)=>h.writes.push(f),()=>'+1天',Promise.resolve([{key:'a',label:'错因'}]))
    await flush()
    const p=owner.cardMistakePanel,move=drag(h,p,owner.mistakeToolbarButton)
    assert.equal(p.direction,-1)
    move(2,p.levels[0],60);move(2,p.levels[1],60)
    assert.equal(p.reasonArea.hidden,false)
    assert.equal(p.level,1)
    assert.equal(p.reasonArea.hidden,false)
    move(2,p.reasons[0]);move(2,owner.mistakeToolbarButton)
    assert.ok(p.reasonArea.hidden)
    move(state,owner.mistakeToolbarButton)
    const tap=owner.cardLinkToolbarWatch.outside
    tap.locationInView=()=>({x:0,y:0})
    h.api.onCardMistakePanelOutsideTap(tap)
    assert.equal(owner.answerToolbar.hidden,true)
    assert.equal(tap.view,undefined)
    assert.equal((await result).cancelled,true)
    assert.equal(h.writes.length,0)
  }
})

test('Rails 冷启动在构造侧边按钮前提供资源目录，两张图标来自真实 PNG，改标题仍保留', () => {
  const h = harness()
  const reads: string[] = []
  const toolbar: any = {}
  const study = { view: h.host }
  const runtime: any = {
    ...h.scope, exports: toolbar,
    JSB: { defineClass: (_name:string, methods:any) => methods },
    __MNAM_WEB_PANEL_GLOBAL__: {createController: () => ({})},
    __MN_ANSWER_CORE_GLOBAL__: {configureUpdatePath() {}, lifecycle: {instanceMethods: {
      sceneWillConnect() { h.owner.answerToolbar = toolbar.createAnswerToolbar() }
    }}},
    NSData: { dataWithContentsOfFile(path: string) { reads.push(path); return readFileSync(path) } },
    UIImage: { imageWithDataScale(data: Buffer, scale: number) {
      assert.equal(data.readUInt32BE(0), 0x89504e47)
      return { width: data.readUInt32BE(16) / scale, height: data.readUInt32BE(20) / scale }
    }},
    require(name: string) {
      if (name === './card-mistake-panel') return h.api
      if (name === 'marginnote') return { MN: { studyController: study } }
      if (name === './settings') return { loadMatcherSettings: () => ({cardToolbarEnabled:true}) }
      return h.scope.require(name)
    }
  }
  Object.assign(h.visualScope,{NSData:runtime.NSData,UIImage:runtime.UIImage})
  runInNewContext(transpileModule(readFileSync('src/floating-toolbar.ts','utf8'), {compilerOptions:{module:1,target:7}}).outputText, runtime)
  runInNewContext(readFileSync('rails-native/WebAddon.js','utf8'),runtime)
  runtime.__MNAM_WEB_ADDON_GLOBAL__.createAddon('assets').sceneWillConnect()
  toolbar.showAnswerToolbar('{{80,100},{100,85}}')
  toolbar.updateMistakeToolbarTitle(true)
  assert.deepEqual(reads, ['assets/review-toolbar/side-pill.png','assets/review-toolbar/side-answer.png','assets/review-toolbar/side-mark.png'])
  assert.equal(h.owner.answerToolbar.superview,h.host)
  assert.equal(h.owner.mistakeToolbarButton.title,'复习结果')
  assert.equal(h.owner.answerToolbarButton.selector,'onAnswerToolbarSingleTap:')
  assert.equal(h.owner.mistakeToolbarButton.down,'onMistakeToolbarPress:')
  assert.equal(h.owner.mistakeToolbarButton.selector,'onMistakeToolbarClick:')
  assert.equal(h.owner.answerToolbarLongPressGesture.minimumPressDuration,.55)
  for (const b of [h.owner.answerToolbarButton,h.owner.mistakeToolbarButton]) {
    const [label,icon]=b.subviews
    assert.equal(label.text,b.title)
    assert.equal(icon.image.width,17)
    assert.equal(icon.image.height,17)
    assert.equal(label.frame.x-icon.frame.x-icon.frame.width,6)
    assert.equal(b.frame.width,98)
    assert.equal(b.frame.height,37)
  }
})

test('侧边标错整行聚焦，错因对齐当前行，回退和外部取消清除聚焦',async()=>{
  const h=harness(), owner=h.owner
  const card = {x:100,y:120,width:106,height:84}
  owner.answerToolbar={frame:card}
  const mark = owner.mistakeToolbarButton=h.scope.UIButton.buttonWithType(0)
  const options = Array.from({length:6},(_,i)=>({key:String(i),label:'错因'+i}))
  const result=h.api.showCardMistakePanel(owner,h.host,card,'题目',undefined,async(f:any)=>h.writes.push(f),()=>'+1天',Promise.resolve(options))
  await flush()
  const p=owner.cardMistakePanel, frame=plain(p.view.frame)
  assert.equal(mark.backgroundColor.value,'#fff0d9')
  assert.deepEqual(frame,{x:214,y:122.5,width:114,height:118})
  assert.deepEqual(plain(p.arrows.map((b:any)=>b.title)),['›','›','✓'])
  h.api.onCardMistakeExpand(p.arrows[0])
  assert.equal(p.highlights[0].frame.width,104)
  assert.equal(p.highlights[0].backgroundColor.value,'#ffe9e7')
  assert.equal(p.levels[0].subviews[0].textColor.value,p.arrows[0].textColor.value)
  assert.equal(p.reasonArea.frame.width,132)
  assert.equal(p.reasonArea.frame.height,225)
  assert.equal(p.reasonArea.frame.x,336)
  const move=drag(h,p,p.levels[1])
  move(2,p.reasons[3])
  assert.equal(p.reasons[3].backgroundColor.value,p.highlights[1].backgroundColor.value)
  assert.equal(p.reasons[3].subviews[0].textColor.value,p.levels[1].subviews[0].textColor.value)
  assert.equal(p.reasonArea.frame.y + 22,frame.y + 5 + 36 + 18)
  assert.deepEqual(plain(p.view.frame),frame)
  move(4)
  assert.equal(mark.backgroundColor.value,'clear')
  assert.equal((await result).cancelled,true)
  assert.equal(h.writes.length,0)
})

test('掌握右侧对勾和整行松手均仅提交一次，不带旧错因',async()=>{
  for(const useGesture of [false,true]){
    const h=harness(),{panel:p}=await h.open()
    h.api.onCardMistakeExpand(p.arrows[0])
    const check=p.arrows[2]
    assert.equal(check.selector,'onCardMistakePanelLevel:')
    if(useGesture) await drag(h,p,p.levels[1])(3,check)
    else await h.api.onCardMistakePanelLevel(check)
    await h.api.onCardMistakePanelLevel(p.levels[2])
    assert.deepEqual(h.writes,[{level:2}])
  }
})

test('两个入口的空白轻点与脑图同时识别，清理窗口手势和连接，不误关面板内操作',async()=>{
  for (const side of [true,false]) {
    const h=harness(),owner=h.owner
    const card={x:100,y:120,width:106,height:84}
    const window=(h.host as any).window=new h.scope.UIView(h.host.frame)
    owner.mainPath='assets'
    h.visualScope.NSData={dataWithContentsOfFile:(path:string)=>readFileSync(path)}
    h.visualScope.UIImage={imageWithDataScale:(data:Buffer)=>({w:data.readUInt32BE(16)})}
    owner.answerToolbar={frame:card,hidden:!side}
    owner.mistakeToolbarButton=h.scope.UIButton.buttonWithType(0)
    const result=h.api.showCardMistakePanel(owner,h.host,card,'题目',1,async(f:any)=>h.writes.push(f),()=>'+14天',
      side?Promise.resolve([{key:'q',label:'概念不清'}]):undefined)
    await flush()
    const p=owner.cardMistakePanel, tap=p.outside
    assert.equal(tap.view,window)
    assert.equal(tap.delegate.gestureRecognizerShouldRecognizeSimultaneouslyWithGestureRecognizer(),true)
    assert.equal(tap.cancelsTouchesInView,false)
    h.api.onCardMistakeExpand(p.arrows[0])
    if(side) assert.equal(p.firstLink.frame.x,card.x+card.width-1)
    assert.equal(p.secondLink.frame.x,p.view.frame.x+p.view.frame.width-1)
    assert.equal(p.secondLink.userInteractionEnabled,false)
    assert.equal(p.reasons[0].frame.x+p.reasons[0].subviews[0].frame.x,16)
    tap.locationInView=()=>({x:p.reasonArea.frame.x+12,y:p.reasonArea.frame.y+12})
    h.api.onCardMistakePanelOutsideTap(tap)
    assert.equal(owner.cardMistakePanel,p)
    tap.locationInView=()=>({x:30,y:35})
    h.api.onCardMistakePanelOutsideTap(tap)
    assert.equal((await result).cancelled,true)
    assert.equal(tap.view,undefined)
    assert.equal(owner.answerToolbar.hidden,true)
    assert.equal(h.host.subviews.length,0)
    assert.deepEqual(h.writes,[])
  }
})

test('深色与无法读取颜色的宿主均不使用不透明浅底，左右反向仍保留图文间距',async()=>{
  for(const hex of ['#ffffff',undefined]){
    const h=harness()
    h.visualScope.UILabel=class extends h.scope.UILabel {constructor(frame:any){super(frame);this.textColor.hexStringValue=hex}}
    const {panel:p}=await h.open(1)
    assert.ok(p.palette.fill[3].alpha<.25)
    assert.ok(p.highlights[1].backgroundColor.alpha<.25)
    assert.equal(p.levels[1].subviews[0].textColor,p.palette.focus[1])
    const level=h.visualScope.exports.clSideLevel(h.owner,h.host,0,'不会 +7天',114,36,-1,p.palette)
    const dot=h.host.subviews[h.host.subviews.length-3]
    assert.equal(level.b.frame.x+level.b.subviews[0].frame.x-(dot.frame.x+dot.frame.width),7)
    assert.ok(level.arrow.frame.x+level.arrow.frame.width<=dot.frame.x)
    h.api.closeCardMistakePanel(h.owner)
  }
})

test('旗帜左右快划直接命中，掉帧跨过整列和只收到松手时仍只保存一次',async()=>{
  for(const x of [80,650]) for(const mode of ['sweep','drop','release','cancel','switch']){
    const h=harness(),owner=h.owner,card={x,y:140,width:106,height:84}
    owner.answerToolbar={frame:card}
    const mark=owner.mistakeToolbarButton=h.scope.UIButton.buttonWithType(0)
    const options=[{key:'original',label:'概念不清'},{key:'other',label:'公式遗忘'}]
    const result=h.api.showCardMistakePanel(owner,h.host,card,'题目',undefined,async(f:any)=>h.writes.push(f),()=>'+7天',Promise.resolve(options))
    await flush()
    const p=owner.cardMistakePanel,dir=p.direction
    let point={x:x+53,y:card.y+61.5}
    const sender={view:mark,state:1,locationInView:()=>point}
    const move=(state:number,px:number,py:number)=>{
      sender.state=state;point={x:px,y:py}
      return h.api.onCardMistakeDrag(sender)
    }
    h.api.onCardMistakeDrag(sender)
    const edge=dir===1?p.frame.x:p.frame.x+p.frame.width
    const row=point.y
    const dest=edge+(p.frame.width+36)*dir
    if(mode==='sweep'||mode==='switch'){
      move(2,edge+13*dir,row)
      assert.equal(p.reasonArea.hidden,false,'首次明确水平移动立即展开')
      assert.equal(p.level,1)
      if(mode==='switch'){
        move(2,edge+14*dir,row-36)
        move(2,edge+15*dir,row-31)
        assert.equal(p.level,0)
      }
    }
    const y=mode==='switch'?row-36:row
    if(mode!=='release'){
      move(2,dest,y)
      assert.equal(p.reasonArea.hidden,false)
      assert.equal(p.painted.reason,0)
      assert.equal(p.level,mode==='switch'?0:1)
    }
    await move(mode==='cancel'?4:3,dest,y)
    await move(3,dest,y)
    assert.equal((await result).cancelled,mode==='cancel')
    assert.deepEqual(plain(h.writes),mode==='cancel'?[]:[{level:mode==='switch'?0:1,reason:options[0],oneShot:true}])
  }
})

test('拖出再移入后丢失结束事件，空白仍能关闭，旧松手不影响重开', async()=>{
  const h=harness(),{panel:p}=await h.open()
  const move=drag(h,p,p.levels[0])
  move(2);move(2,p.levels[1]);move(2,p.reasons[0])
  p.outside.locationInView=()=>({x:1,y:1})
  h.api.onCardMistakePanelOutsideTap(p.outside)
  assert.ok(!h.owner.cardMistakePanel)
  const {panel:next}=await h.open()
  move(3)
  assert.equal(h.owner.cardMistakePanel,next)
  assert.deepEqual(h.writes,[])
})

test('保存期间空白可收起，写入继续且不能重复提交',async()=>{
  const h=harness(),{panel:p,result}=await h.open(undefined,true)
  const saving=h.api.onCardMistakePanelLevel(p.levels[1])
  p.outside.locationInView=()=>({x:0,y:0})
  h.api.onCardMistakePanelOutsideTap(p.outside)
  assert.ok(!h.owner.cardMistakePanel)
  h.api.onCardMistakePanelLevel(p.levels[1])
  h.unblock();await saving
  assert.equal((await result).cancelled,false)
  assert.deepEqual(h.writes,[{level:1}])
  assert.equal(h.owner.cardMistakeSaving,false)
})

test('错因尚未加载时快划进入首行只保存等级，划到空白取消，迟到结果不挂回',async()=>{
  for(const x of [80,650]) for(const blank of [false,true]){
    const h=harness(),o=h.owner,card={x,y:100,width:106,height:84}
    o.answerToolbar={frame:card}
    const mark=o.mistakeToolbarButton=h.scope.UIButton.buttonWithType(0)
    let release!: (v:any[])=>void
    const result=h.api.showCardMistakePanel(o,h.host,card,'卡片',undefined,async(f:any)=>h.writes.push(f),()=>'+1天',new Promise(resolve=>release=resolve))
    const p=o.cardMistakePanel
    let point={x:x+50,y:161}
    const sender={state:1,view:mark,locationInView:()=>point}
    h.api.onCardMistakeDrag(sender)
    point={x:blank?1:p.frame.x+(p.direction>0?p.frame.width+32:-32),y:161}
    sender.state=3
    await h.api.onCardMistakeDrag(sender);await h.api.onCardMistakeDrag(sender)
    assert.deepEqual(plain(h.writes),blank?[]:[{level:1}])
    assert.equal(await Promise.race([result.then(()=>true),flush().then(()=>false)]),true)
    release([{key:'a',label:'旧'}]);await flush()
    assert.equal(h.host.subviews.length,0)
  }
})

test('左右展开仅横向裁切底板，按钮和命中区域从首帧固定',async()=>{
  for(const x of [60,680]){
    const h=harness(),owner=h.owner,card={x,y:130,width:106,height:84}
    owner.answerToolbar={frame:card}
    const options=[{key:'a',label:'漏项'},{key:'b',label:'审题'}]
    void h.api.showCardMistakePanel(owner,h.host,card,'题目',undefined,async()=>{},()=>'+1天',Promise.resolve(options))
    await flush()
    const p=owner.cardMistakePanel,area=p.reasonArea,material=area.subviews[0]
    const frames=plain(p.reasons.map((b:any)=>b.frame))
    let clipped=false
    h.visualScope.MNUtil.animate=(update:()=>void)=>{
      const f=material.frame
      if(f.width<area.frame.width){
        clipped=true
        assert.equal(f.y,0)
        assert.equal(f.height,area.frame.height)
        assert.equal(p.direction>0?f.x:f.x+f.width,p.direction>0?0:area.frame.width)
        assert.deepEqual(plain(p.reasons.map((b:any)=>b.frame)),frames)
        assert.deepEqual(plain(area.frame),plain(p.reasonFrame))
      }
      update()
    }
    h.api.onCardMistakeExpand(p.arrows[1])
    assert.ok(clipped)
    assert.equal(area.frame.y+22,p.frame.y+5+1.5*p.row)
    h.api.closeCardMistakePanel(owner)
  }
})
