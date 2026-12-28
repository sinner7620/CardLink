import { windowOpacityFixture } from "./window-opacity-fixture"
import assert from "node:assert/strict"
import test from "node:test"
import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"
import { build } from "esbuild"
import { mountCardPreview } from "../src/card-preview"
import { observeMapInk, mapInk } from "../src/pkdrawing-map"
import * as ink from "../src/pkdrawing-core"
import { pkDrawingRendererScript } from "../src/pkdrawing-renderer"
import { transpileModule } from "typescript"
import { collectQuestionTree, mindMapScopeOf, questionIdsInTree, renderedMindMapNoteIds, selectedQuestionIds } from "../src/quick-menu-selection"
import { reviewToolbarHorizontal } from "../src/review-toolbar-layout"
import * as reviewToolbarLayoutApi from "../src/review-toolbar-layout"
import { quickMenuGeometry } from "../src/quick-menu-geometry"
import * as bindings from "../src/binding"

function librarySurface(handwritingEnabled = false) {
  function target(extra: any = {}) {
    const events = new Map<string, Set<any>>()
    return { ...extra, events,
      addEventListener(name: string, fn: any) { if (!events.has(name)) events.set(name, new Set()); events.get(name)!.add(fn) },
      removeEventListener(name: string, fn: any) { events.get(name)?.delete(fn) },
      emit(name: string, event: any = {}) { events.get(name)?.forEach(fn => fn({ type: name, ...event })) }
    }
  }
  const card = target({ style: {}, scrollHeight: 1800, offsetWidth: 400, offsetHeight: 1800 })
  const root: any = { style: {}, dataset: {}, clientWidth: 400, clientHeight: 500 }
  const button: any = { setAttribute() {}, remove() { this.removed = true } }
  const handwriting: any = { hidden: true, before() {} }
  const meta: any = { setAttribute(_key: string, value: string) { this.content = value } }
  const doc = target({ body: target({ style: {} }), documentElement: root, createElement: () => button, querySelectorAll: () => [],
    querySelector: (selector: string) => selector === '.card' ? card : selector.startsWith('meta') ? meta : handwritingEnabled ? handwriting : null })
  const win = target({ document: doc, innerWidth: 400, innerHeight: 500, setTimeout: () => 1, clearTimeout() {}, requestAnimationFrame: () => 1, cancelAnimationFrame() {} })
  let scale = 1, pan = { x: 0, y: 0 }, options: any, zooms = 0, dead = false
  const moves: any[] = [], downs: any[] = [], ups: any[] = []
  const engine = { eventNames: { down: 'pointerdown', move: 'pointermove', up: 'pointerup pointercancel' },
    getScale: () => scale, getPan: () => pan,
    pan(x: number, y: number) { pan = { x, y } },
    zoomToPoint(value: number) { scale = value; zooms++; card.emit('panzoomzoom') },
    handleDown(event: any) { downs.push(event) }, handleMove(event: any) { moves.push(event) }, handleUp(event: any) { ups.push(event) },
    destroy() { dead = true }, zoomWithWheel() {}
  }
  const Panzoom: any = (_card: any, settings: any) => { options = settings; return engine }
  Panzoom.defaultOptions = { setTransform(_card: any, state: any) { card.style.transform = `scale(${state.scale}) translate(${state.x}px, ${state.y}px)` } }
  return { target, win, root, card, doc, meta, button, handwriting, Panzoom, engine, moves, downs, ups, options: () => options, zooms: () => zooms, dead: () => dead }
}

test("预览由原库变换正文，百分比回写不重复缩放，范围与边界生效", () => {
  const s = librarySurface(), controller = mountCardPreview(s.win, s.Panzoom)
  assert.equal(mountCardPreview(s.win, s.Panzoom), controller)
  assert.equal(s.root.style.overflow, 'hidden')
  assert.equal(s.root.style.touchAction, 'none')
  assert.match(s.meta.content, /user-scalable=no/)
  assert.equal(s.options().step, .75)
  const changes: number[] = []
  controller.subscribe((value: number) => { changes.push(value); controller.setScale(Math.round(value * 100) / 100) })
  controller.setScale(1.754)
  assert.equal(s.zooms(), 1)
  assert.equal(changes[changes.length - 1], 1.754)
  assert.match(s.card.style.transform, /scale\(1.754\)/)
  assert.equal(s.card.style.zoom, undefined)
  controller.setScale(8); assert.equal(controller.getScale(), 3)
  controller.setScale(.1); assert.equal(controller.getScale(), .6)
  s.engine.pan(10000, -10000); s.options().setTransform()
  assert.ok(s.engine.getPan().x <= 200)
  assert.ok(s.engine.getPan().y > -10000)
  assert.equal(controller.naturalHeight(), 1800)
  controller.destroy(); assert.equal(s.dead(), true); assert.equal(s.win.__mnCardPreview, undefined)
  for (const target of [s.win, s.doc, s.doc.body, s.card]) for (const handlers of target.events.values()) assert.equal(handlers.size, 0)
})

test("错题详情滚轮和滚动条只平移一次，无悬浮缩放控件", t => {
  const s = librarySurface()
  const items: any[] = []
  s.win.frameElement = { ownerDocument:{defaultView:s.win}, closest: () => ({}), addEventListener() {}, removeEventListener() {} }
  s.card.classList = { contains: () => true }
  s.card.before = () => {}
  Object.assign(s.doc.body, { clientWidth:400, clientHeight:500, appendChild() {} })
  const scroll = s.target({style:{},dataset:{},scrollTop:0,scrollLeft:0,appendChild(){}})
  let first = true
  s.doc.createElement = (tag: string) => {
    if (first) { first = false; return scroll }
    const el = { style:{}, appendChild() {}, setAttribute() {}, remove() {} }
    if (tag === "button") items.push(el)
    return el
  }
  const initial = { startX:0, startY:0 }
  Object.assign(s.engine, { setOptions: (options:any) => Object.assign(initial, options) })
  let ready!: () => void
  s.win.setTimeout = (fn:()=>void) => { ready ??= fn; return 1 }
  s.card.offsetHeight = 500
  const controller = mountCardPreview(s.win, s.Panzoom)
  assert.equal(s.doc.body.style.overflow, "hidden")
  assert.equal(scroll.style.overflow, "auto")
  for (const key of ["window", "document"]) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value: key === "window" ? s.win : s.doc })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  // Intrinsic image height arrived before the queued layout callback.
  s.card.offsetHeight = 1800
  s.win.emit("resize")
  let consumed = false
  s.win.emit("wheel", {deltaX: 0, deltaY: 140, timeStamp: 1, preventDefault() { consumed = true }})
  assert.ok(consumed)
  assert.equal(scroll.scrollTop, 140)
  // Panzoom's delayed first pan must not undo a wheel event in the same turn.
  s.engine.pan(initial.startX, initial.startY)
  ready()
  s.options().setTransform()
  assert.equal(scroll.scrollTop, 140)
  assert.deepEqual(initial, {startX:0, startY:0})
  scroll.scrollTop = 180
  scroll.emit("scroll")
  assert.equal(s.engine.getPan().y, -180)
  assert.equal(items.length, 0)
  controller.destroy()
})

test("库输入适配只转交已开始指针，笔独占且不接收悬停或手掌结束", () => {
  const s = librarySurface(), controller = mountCardPreview(s.win, s.Panzoom)
  const event = (pointerId: number, pointerType = 'touch') => ({ pointerId, pointerType, buttons: 1, pressure: .5 })
  s.doc.emit('pointermove', event(9, 'pen')); assert.equal(s.moves.length, 0)
  s.doc.body.emit('pointerdown', event(1)); s.doc.body.emit('pointerdown', event(9, 'pen'))
  assert.equal(s.ups[0].pointerId, 1)
  s.doc.body.emit('pointerdown', event(2)); s.doc.emit('pointermove', event(2)); s.doc.emit('pointerup', event(2))
  s.doc.emit('pointermove', event(9, 'pen')); assert.equal(s.moves.length, 1)
  s.doc.emit('pointermove', { ...event(9, 'pen'), buttons: 0, pressure: 0 })
  s.doc.emit('pointermove', event(9, 'pen')); assert.equal(s.moves.length, 1)
  controller.destroy()
})

test("手写显式按钮保持可用且销毁移除", () => {
  const s = librarySurface(true), controller = mountCardPreview(s.win, s.Panzoom)
  assert.equal(s.button.textContent, '显示脑图手写')
  s.button.onclick(); assert.equal(s.handwriting.hidden, false)
  s.button.onclick(); assert.equal(s.handwriting.hidden, true)
  controller.destroy(); assert.equal(s.button.removed, true)
})
function paintFixture(attributes: Record<string,string>, dpr: number, x: number, y: number) {
  const transforms: number[][] = [], paths: string[] = []
  const img = { complete: true, naturalWidth: 400, naturalHeight: 200, clientWidth: 400 }
  const canvas: any = {
    style: {}, ownerDocument: { defaultView: {} }, parentElement: { querySelector: () => img },
    closest: () => ({ querySelector: () => ({ clientWidth: 400, clientHeight: 300, children: [] }) }),
    getAttribute: (key: string) => attributes[key] ?? null,
    getContext: () => ({ scale: (...args: number[]) => transforms.push(args), translate() {},
      save() {}, restore() {}, transform() {}, fill() {}, beginPath() {}, moveTo() {}, lineTo() {},
      stroke() { paths.push("stroke") } })
  }
  runInNewContext(pkDrawingRendererScript, {
    Path2D: class { constructor(path: string) { paths.push(path) } },
    __mnPkdrawingCore: { ...ink, observeMapInk, drawingData: () => [], decodeStrokes: () => [{
      color: "black", transform: [1,0,0,1,0,0], points: [{ x,y,width:1,height:1 }, { x:x+30,y:y+20,width:1,height:1 }]
    }] },
    document: { querySelectorAll: () => [canvas] }, devicePixelRatio: dpr
  })
  assert.equal(canvas.outerHTML, undefined)
  assert.equal(paths.length, 1)
  return { canvas, transforms }
}

test("图片笔迹按 1024 等比映射，越界点不改变底图比例，预留三倍缩放像素", () => {
  for (const x of [800, 1100]) {
    const { canvas, transforms: [[sx,sy]] } = paintFixture({ "data-drawing-overlay": "true" }, 2, x, 10)
    assert.ok(canvas.width >= 400 * 2 * 3)
    assert.equal(canvas.width, canvas.height * 2)
    assert.equal(sx, sy)
    assert.equal(800 * sx / canvas.width * 400, 312.5)
  }
})

test("绑定笔迹保留局部偏移，脑图全局坐标只减一次节点原点", () => {
  const attrs = { "data-node-frame": "5000,7000,200,100" }
  const local = paintFixture(attrs, 2, 49, 29).canvas.style
  const global = paintFixture(attrs, 2, 5049, 7029).canvas.style
  assert.deepEqual(local, global)
  const moved = { ...attrs, "data-ink-anchor": "12500.5,9800" }
  assert.deepEqual(paintFixture(moved, 2, 12549.5, 9829).canvas.style, local)
  assert.deepEqual(paintFixture(attrs, 2, 10049, 10029).canvas.style, local)
  assert.deepEqual(paintFixture(moved, 2, 5049, 7029).canvas.style, global)
  assert.equal(local.left, "88px")
  assert.equal(local.top, "77px")
  assert.equal(local.width, "80px")
  assert.equal(local.pointerEvents, "none")
  assert.equal(paintFixture(attrs, 2, 3000, 3000).canvas.style.position, "absolute")
  const fit = paintFixture({ "data-ink-fit": "true" }, 2, 3000, 3000).canvas.style
  assert.equal(fit.position, "absolute")
  assert.ok(parseFloat(fit.width) <= 417 && parseFloat(fit.height) <= 317)
})

test("同一笔从标题跨到摘录和评论，纵向按区间对齐，卡片外保持等比", () => {
  const ss = [{ color: "black", transform: [1,0,0,1,100,200],
    points: [-80,40,85,150,240,340].map(y => ({x:100,y,width:1,height:1})) }]
  const mapped = mapInk(ss,[100,200],[0,0,400,300],640,780,[
    {source:[40,20,320,40],target:[0,0,640,30]},
    {source:[40,110,320,80],target:[0,80,640,160]},
    {source:[40,200,320,80],target:[0,300,640,440]}
  ])[0]
  assert.deepEqual(mapped.points.map(p => p.y),[-160,15,55,160,520,860])
  assert.ok(mapped.points.every(p => p.x === 120 && p.width === 2))
})

test("滚轮可达卡片上方与下方的外伸笔迹，修饰键滚轮和触控板缩放互不重复", () => {
  const s = librarySurface()
  s.card.offsetHeight = 500
  s.card.getBoundingClientRect = () => ({top:0,left:0,right:400,bottom:500,width:400})
  const canvas = {getBoundingClientRect: () => ({top:-180,left:10,right:410,bottom:620,width:400,height:800})}
  s.doc.querySelectorAll = (key: string) => key.includes("data-node-frame") ? [canvas] : []
  let zoomCount = 0
  s.engine.zoomWithWheel = () => { zoomCount++ }
  const controller = mountCardPreview(s.win, s.Panzoom)
  const wheel = (deltaY: number, keys = {}) => s.win.emit("wheel",{preventDefault(){},deltaY,...keys})
  wheel(-240)
  assert.equal(s.engine.getPan().y,180)
  wheel(24,{deltaMode:1})
  assert.equal(s.engine.getPan().y,-120)
  wheel(30,{shiftKey:true})
  assert.equal(s.engine.getPan().x,-10)
  wheel(-1,{metaKey:true}); wheel(1,{ctrlKey:true})
  assert.equal(zoomCount,2)
  s.win.emit("gesturestart",{preventDefault(){}})
  s.win.emit("gesturechange",{preventDefault(){},scale:1.5})
  wheel(-1,{ctrlKey:true})
  assert.equal(zoomCount,2)
  assert.equal(controller.getScale(),1.5)
  s.win.emit("gestureend",{preventDefault(){}})
  controller.destroy()
})

test("HTML携带库预览运行时，场景页可延后挂载空文档", async () => {
  const runtime = await build({ entryPoints: ["src/card-preview-webview.ts"], bundle: true, write: false, minify: true, format: "iife", target: "safari13" })
  const script = runtime.outputFiles[0].text.trim()
  assert.match(script, /__mnCardPreview/)
  assert.doesNotMatch(script, /<\/script/i)
  const window: any = { document: { querySelector: () => null } }
  runInNewContext(script, { window })
  assert.equal(typeof window.__mnMountCardPreview, "function")
  const renderer = await build({ entryPoints: ["src/card-html.ts"], bundle: true, write: false, format: "iife", globalName: "renderer", define: { __CARD_PREVIEW_SCRIPT__: JSON.stringify(script) } })
  const sandbox: any = {}
  runInNewContext(renderer.outputFiles[0].text, sandbox)
  const html = sandbox.renderer.renderCardHtml({ noteTitle: "测试", comments: [] }, "题目", () => null, () => null)
  assert.ok(html.includes('<script id="cardlink-preview-runtime">' + script + "</script>"))
})

test("短笔迹不被拉满容器，DPR只影响位图清晰度不影响CSS比例", () => {
  const widths: string[] = []
  for (const dpr of [1, 2, 3]) {
    const { canvas } = paintFixture({}, dpr, 10, 10)
    assert.equal(canvas.style.width, "48px")
    widths.push(canvas.style.width)
  }
  assert.equal(new Set(widths).size, 1)
})

test("Bridge开关直接调用JS服务并携带所属addon，不调用宿主自定义getter", () => {
  const context: any = { addon: { isPluginEnabled() { throw Error("不应进入宿主") } } }
  let supplied: any
  const sandbox: any = { __MN_ANSWER_CORE_GLOBAL__: { cardToolbar: { setEnabled: (enabled: boolean, owner: any) => { supplied = owner; return { enabled } } } } }
  runInNewContext(readFileSync("rails-native/WebBridgeCommands.js", "utf8"), sandbox)
  assert.equal(sandbox.__MNAM_WEB_BRIDGE_GLOBAL__.dispatch(context, "setPluginEnabled", { enabled: false }).enabled, false)
  assert.equal(supplied, context.addon)
})

test("悬浮球快捷区展开、收起并从快捷项打开插件页面", async () => {
  const rightEdge = quickMenuGeometry({ x: 962, y: 570, width: 44, height: 44 }, { width: 1024, height: 768 }, { width: 272, height: 520 }, "right")
  const movedUp = quickMenuGeometry({ x: 962, y: 220, width: 44, height: 44 }, { width: 1024, height: 768 }, { width: 272, height: 520 }, "right")
  assert.equal(rightEdge.frame.x + rightEdge.frame.width, 1018)
  assert.ok(rightEdge.frame.height < movedUp.frame.height)
  const bottomEdge = quickMenuGeometry({ x: 500, y: 706, width: 44, height: 44 }, { width: 1024, height: 768 }, { width: 272, height: 520 }, "bottom")
  assert.equal(bottomEdge.frame.y + bottomEdge.frame.height, 762)
  class View {
    frame: any; layer: any = {}; children: any[] = []; superview: any; alpha = 1; enabled = true; imageView: any; backgroundColor: any; titleLabel: any = {}
    storedBounds: any
    get bounds() { return this.storedBounds || { x: 0, y: 0, width: this.frame?.width, height: this.frame?.height } }
    set bounds(value: any) { this.storedBounds = value }
    constructor(frame?: any) { this.frame = frame }
    addSubview(view: any) { this.children.push(view); view.superview = this }
    bringSubviewToFront(view: any) { const index = this.children.indexOf(view); if (index >= 0) this.children.push(...this.children.splice(index, 1)) }
    addGestureRecognizer() {}
    removeGestureRecognizer() {}
    removeFromSuperview() { this.superview?.children.splice(this.superview.children.indexOf(this), 1); this.superview = null }
    addTargetActionForControlEvents(_owner: any, selector: string) { this.selector = selector }
    setTitleForState() {}
    setTitleColorForState() {}
    setImageForState() {}
    loadHTMLStringBaseURL(html: string) { this.html = html }
    evaluateJavaScript(script: string) { this.script = script }
    html = ""
    script = ""
    selector = ""
  }
  class Label extends View {
    constructor(frame: any) {
      assert.ok(frame && [frame.x, frame.y, frame.width, frame.height].every(Number.isFinite))
      super(frame)
    }
  }
  const window: any = new View({ x: 0, y: 0, width: 1024, height: 768 })
  const root: any = { noteId: "root", noteTitle: "章节", colorIndex: 0 }
  const question: any = { noteId: "question", noteTitle: "题目", colorIndex: 1, parentNote: root }
  const answer: any = { noteId: "answer", noteTitle: "答案", colorIndex: 2, parentNote: question }
  const directory: any = { noteId: "directory", noteTitle: "文档目录", colorIndex: 3 }
  let selectedCards = [question]
  const notes = [root, { ...question, colorIndex: 9 }, answer, directory]
  const mindmap = { mindmapNodes: [root, question, answer].map(note => ({ note })) }
  const panelModule = {}
  let visible = false, shown = 0
  let startedSelection: string[] = []
  let startError = false
  let practiceActive = false, practiceCurrentId: string | undefined
  let answerBinding: bindings.BindingTarget = { notebookId: "answers", designatedAnswer: "mindmap", questionColors: [1] }
  const startedModes: boolean[] = []
  const menuLogs: string[] = []
  const hudMessages: string[] = []
  const ball = new View({ x: 900, y: 60, width: 44, height: 44 }); ball.imageView = { alpha: 1 }; window.addSubview(ball)
  const entrance = {
    button: ball,
    layer: ball.layer,
    get frame() { return ball.frame },
    set frame(value: any) { ball.frame = value },
    set alpha(value: number) { ball.alpha = value },
    set backgroundColor(value: any) { ball.backgroundColor = value }
  }
  let globalColors: number[] = []
  let writingChoice = 0
  const writingModes: string[] = []
  const owner: any = { window, webController: {}, mnutilsEntranceBall: entrance }
  Object.defineProperty(owner, "isPluginEnabled", { get() { throw Error("不能访问宿主getter") } })
  const color = { colorWithAlphaComponent(alpha: number) { return { ...this, alpha } } }
  const preferences = new Map<string, string>()
  const quickSurface: any = {}
  let animationNow = Date.now()
  const sandbox: any = {
    self: owner, exports: {}, console,
    Date: { now: () => animationNow },
    NSTimer: { scheduledTimerWithTimeInterval(_seconds: number, _repeat: boolean, callback: () => void) {
      const timer = { active: true, invalidate() { this.active = false } }
      setImmediate(() => { if (timer.active) { animationNow += 1000; callback() } })
      return timer
    } },
    JSB: { defineClass: (_declaration: string, methods: any) => ({ new: () => ({ ...methods }) }) },
    MNUtil: { currentWindow: window, animate: (update: any) => { update(); return Promise.resolve() } },
    NSUserDefaults: { standardUserDefaults: () => ({
      objectForKey: (key: string) => preferences.get(key),
      setObjectForKey: (value: string, key: string) => { preferences.set(key, value) }, synchronize() {}
    }) },
    UIView: View, UIToolbar: View, UIScrollView: View, UILabel: Label, UIWebView: class extends View { scrollView = new View() }, UIImageView: View, UITapGestureRecognizer: class { cancelsTouchesInView = true }, UILongPressGestureRecognizer: class {},
    UIButton: { buttonWithType: () => new View() }, UIPanGestureRecognizer: class {},
    UIImage: { imageWithContentsOfFile: () => ({}), imageWithDataScale: () => ({}) },
    NSData: { dataWithContentsOfFile: () => ({}) },
    UIColor: { colorWithHexString: () => color, clearColor: () => color, blackColor: () => color, whiteColor: () => color },
    UIFont: { systemFontOfSize() {}, boldSystemFontOfSize() {} },
    Application: { sharedInstance: () => ({ studyController: () => ({ refreshAddonCommands() {} }) }) },
    __MNAM_WEB_PANEL_GLOBAL__: {
      isVisible: () => visible,
      showPanel: () => { visible = true; shown++ },
      hidePanel: () => { visible = false }
    },
    require: (name: string) => name === "./plugin-panel" ? panelModule : name === "./window-opacity" ? windowOpacityFixture(View, { failClass: true }) : name === "./quick-menu-surface" ? quickSurface : name === "./card-toolbar-state"
      ? {}
      : name === "./ui-tokens" ? { UI_COLORS: { accent: "#0e8dfd", grayFill: "#d8d8dd", surface: "#f7f8fa" } }
      : name === "./review-toolbar-layout" ? reviewToolbarLayoutApi
      : name === "./quick-menu-geometry" ? { quickMenuGeometry }
      : name === "./settings" ? { loadMatcherSettings: () => ({ entranceDefaultMode: "practice", allowSameStudySetMindMap: true, globalQuestionColors: globalColors }) }
      : name === "./note-navigation" ? { recordRuntimeState: (_scope: string, label: string, detail: string) => menuLogs.push(`${label} ${detail}`) }
      : name === "./question-clipper" ? { clipperModeActive: () => false, exitClipperMode() {} }
      : name === "./review-mode" ? { updateReviewToolbarOrientation() {}, startPracticeMode: (_book: string, ids: string[], _root: string, mask: boolean, mode: string) => { if (startError) throw new Error("native selection failed"); startedSelection = [...ids]; startedModes.push(mask); writingModes.push(mode); return { started: true, count: ids.length } } }
      : name === "./same-map-practice" ? { sameMapPracticeActive: () => practiceActive, sameMapPracticeCurrentQuestionId: () => practiceCurrentId, sameMapPracticeQuestionIds: () => startedSelection, stopSameMapPractice() {}, startSameMapPractice: (_book: string, ids: Set<string>, options: { maskAnswers: boolean }) => { if (startError) throw new Error("native selection failed"); startedSelection = [...ids]; startedModes.push(options.maskAnswers); return { started: true, answerCount: options.maskAnswers ? 1 : 0, maskAnswers: options.maskAnswers } } }
      : name === "./quick-menu-selection" ? { collectQuestionTree, mindMapScopeOf, questionIdsInTree, renderedMindMapNoteIds, selectedQuestionIds }
      : name === "./note-tree" ? { notebookNotes: () => notes }
      : name === "./mindmap-candidate" ? { MAIN_MINDMAP_SCOPE_ID: "__mn4_main_mindmap__", mindMapScopeIdForNote: (note: any) => note?.childMindMap?.noteId || "__mn4_main_mindmap__" }
      : name === "./store" ? { loadBindings: () => ({ "book::root::__mn4_main_mindmap__": answerBinding }) }
      : name === "./binding" ? bindings
      : name === "marginnote" ? {
        select: async (choices: string[]) => { assert.deepEqual(Array.from(choices), ["脑图内书写", "批注窗口书写"]); if (writingChoice === 1) windowTap(-1, 10); return { index: writingChoice } },
        showHUD(message: string) { hudMessages.push(message) }, MN: { currnetNotebookId: "book", db: { getNotebookById: () => ({ notes }) }, notebookController: { mindmapView: mindmap } },
        NodeNote: { getSelectedNodes: () => selectedCards.map(note => ({ note })) }
      }
      : { showHUD() {} }
  }
  runInNewContext(transpileModule(readFileSync("src/plugin-panel.ts", "utf8"), { compilerOptions: { module: 1, target: 7 } }).outputText, { ...sandbox, exports: panelModule })
  runInNewContext(transpileModule(readFileSync("src/quick-menu-surface.ts", "utf8"), { compilerOptions: { module: 1, target: 7 } }).outputText, {
    exports: quickSurface, UIColor: sandbox.UIColor, require: sandbox.require
  })
  runInNewContext(transpileModule(readFileSync("src/mnutils-entrance.ts", "utf8"), { compilerOptions: { module: 1, target: 7 } }).outputText, sandbox)
  sandbox.exports.onMnutilsEntranceClick({})
  assert.equal(shown, 0)
  assert.equal(owner.mnutilsQuickMenu.open, true)
  const observer = owner.mnutilsQuickMenu.dismissTap
  assert.equal(observer.cancelsTouchesInView, false)
  assert.equal(observer.delaysTouchesBegan, false)
  assert.equal(observer.delaysTouchesEnded, false)
  assert.equal(observer.delegate.gestureRecognizerShouldRecognizeSimultaneouslyWithGestureRecognizer(observer, {}), true)
  assert.equal(ball.frame.width, 44)
  assert.equal(ball.frame.x, 900)
  assert.equal(owner.mnutilsQuickMenu.content.frame.width, 44)
  assert.equal(owner.mnutilsQuickMenu.content.superview, window)
  assert.equal(owner.mnutilsQuickMenu.content.layer.mask, undefined)
  assert.equal(window.children.length, 2)
  assert.equal(owner.mnutilsQuickMenu.controls.alpha, 1)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(owner.mnutilsQuickMenu.content.frame.width, 272)
  assert.equal(owner.mnutilsQuickMenu.content.frame.height, 122)
  assert.equal(owner.mnutilsQuickMenu.content.backgroundColor.alpha, 0.94)
  assert.equal(ball.frame.width, 44)
  assert.equal(ball.frame.x, 900)
  assert.equal(owner.mnutilsQuickMenu.controls.alpha, 1)
  assert.equal(ball.children.length, 0)
  // UIKit reports coordinates in the requested view even when the window and
  // menu have different origins. A tap on either control must not dismiss it.
  const windowTap = (x: number, y: number) => sandbox.exports.onMnutilsQuickMenuWindowTap({
    state: 3,
    locationInView(view: any) {
      const content = owner.mnutilsQuickMenu.content
      if (view === content) return { x, y }
      if (view === window) return { x: content.frame.x + x, y: content.frame.y + y }
      throw new Error("Unexpected coordinate space")
    }
  })
  const startFrame = owner.mnutilsQuickMenu.startButton.frame
  const actualFrame = owner.mnutilsQuickMenu.content.frame
  owner.mnutilsQuickMenu.content.frame = { ...actualFrame, x: actualFrame.x - 400 }
  windowTap(startFrame.x + 10, startFrame.y + 10)
  assert.equal(owner.mnutilsQuickMenu.open, true)
  owner.mnutilsQuickMenu.content.frame = actualFrame
  const filterFrame = owner.mnutilsQuickMenu.filterButton.frame
  const segmentFrame = owner.mnutilsQuickMenu.segment.frame
  windowTap(segmentFrame.x + filterFrame.x + 10, segmentFrame.y + filterFrame.y + 10)
  assert.equal(owner.mnutilsQuickMenu.open, true)
  assert.equal(owner.mnutilsQuickMenu.mode, "selected")
  assert.equal(owner.mnutilsQuickMenu.selectedIds.has("question"), true)
  sandbox.exports.onMnutilsQuickMenuFilter()
  assert.equal(owner.mnutilsQuickMenu.mode, "all")
  sandbox.exports.onMnutilsQuickMenuFilter()
  assert.equal(owner.mnutilsQuickMenu.mode, "filter")
  assert.match(owner.mnutilsQuickMenu.segmentVisual.html, /transition:transform 0\.45s var\(--ease-main\)/)
  assert.match(owner.mnutilsQuickMenu.segmentVisual.script, /setQuickMenuMode\("filter"\)/)
  assert.equal(owner.mnutilsQuickMenu.selectedIds.size, 0)
  assert.equal(owner.mnutilsQuickMenu.tree.some((node: any) => node.id === "directory"), false)
  assert.equal(owner.mnutilsQuickMenu.startButton.frame.y, 12)
  assert.equal(owner.mnutilsQuickMenu.segment.frame.y, 68)
  assert.equal(owner.mnutilsQuickMenu.listContainer.alpha, 1)
  assert.equal(owner.mnutilsQuickMenu.content.frame.width, 272)
  assert.equal(owner.mnutilsQuickMenu.scroll.contentSize.height >= 42, true)
  // The window gesture may also arrive after the filter action relayouts the menu.
  windowTap(segmentFrame.x + filterFrame.x + 10, segmentFrame.y + filterFrame.y + 10)
  assert.equal(owner.mnutilsQuickMenu.open, true)
  const firstTag = owner.mnutilsQuickMenu.rowControls.keys().next().value
  const list = owner.mnutilsQuickMenu.listContainer
  for (let i = 0; i < 101; i++) sandbox.exports.onMnutilsQuickMenuToggleQuestion({ tag: firstTag })
  assert.equal(owner.mnutilsQuickMenu.listContainer, list)
  assert.equal(owner.mnutilsQuickMenu.selectedIds.size, 1)
  const previousList = owner.mnutilsQuickMenu.listContainer
  sandbox.exports.onMnutilsQuickMenuToggleBranch({ tag: firstTag })
  sandbox.exports.onMnutilsQuickMenuToggleQuestion({ tag: firstTag })
  assert.equal(owner.mnutilsQuickMenu.selectedIds.size, 1)
  assert.equal(previousList.alpha, 0)
  assert.equal(owner.mnutilsQuickMenu.listContainer.alpha, 1)
  assert.equal(previousList.superview, owner.mnutilsQuickMenu.controls)
  assert.equal(owner.mnutilsQuickMenu.content.frame.width, 272)
  sandbox.exports.onMnutilsQuickMenuSelectAll({ tag: 1 })
  assert.equal(owner.mnutilsQuickMenu.selectedIds.size, 3)
  assert.equal(owner.mnutilsQuickMenu.expandedIds.size, 0)
  // 收起全部后重新筛选、关闭重开都保留空集合，不恢复默认顶层展开。
  sandbox.exports.onMnutilsQuickMenuFilter()
  assert.equal(owner.mnutilsQuickMenu.expandedIds.size, 0)
  sandbox.exports.onMnutilsQuickMenuDismiss()
  await new Promise(resolve => setImmediate(resolve))
  sandbox.exports.onMnutilsEntranceClick({})
  sandbox.exports.onMnutilsQuickMenuFilter()
  sandbox.exports.onMnutilsQuickMenuFilter()
  assert.equal(owner.mnutilsQuickMenu.expandedIds.size, 0)
  sandbox.exports.onMnutilsQuickMenuToggleBranch({ tag: owner.mnutilsQuickMenu.rowControls.keys().next().value })
  assert.equal(owner.mnutilsQuickMenu.expandedIds.has("root"), true)
  sandbox.exports.onMnutilsQuickMenuDismiss()
  await new Promise(resolve => setImmediate(resolve))
  sandbox.exports.onMnutilsEntranceClick({})
  sandbox.exports.onMnutilsQuickMenuFilter()
  sandbox.exports.onMnutilsQuickMenuFilter()
  assert.equal(owner.mnutilsQuickMenu.expandedIds.has("root"), true)
  sandbox.exports.onMnutilsQuickMenuSelectAll({ tag: 1 })
  sandbox.exports.onMnutilsEntrancePan({ state: 1, translationInView: () => ({ x: 0, y: 0 }), setTranslationInView() {} })
  sandbox.exports.onMnutilsEntrancePan({ state: 2, translationInView: () => ({ x: -30, y: 20 }), setTranslationInView() {} })
  assert.equal(owner.mnutilsQuickMenu.open, true)
  sandbox.exports.onMnutilsEntrancePan({ state: 3, translationInView: () => ({ x: 0, y: 0 }), setTranslationInView() {} })
  assert.equal(owner.mnutilsQuickMenu.open, true)
  assert.ok(ball.frame.x === 18 || ball.frame.x === 962 || ball.frame.y === 18 || ball.frame.y === 706, '展开快捷区拖动结束应吸附窗口边缘')
  assert.ok(preferences.has('marginnote.extension.mn4-answer-matcher.entrance-dock.v1'))
  const anchoredX = ball.frame.x, anchoredY = ball.frame.y
  const closingContent = owner.mnutilsQuickMenu.content
  sandbox.exports.onMnutilsQuickMenuDismiss()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(closingContent.alpha, 1)
  assert.equal(owner.mnutilsQuickMenu, undefined)
  assert.equal(ball.frame.width, 44)
  assert.equal(ball.frame.x, anchoredX)
  assert.equal(ball.frame.y, anchoredY)
  ball.frame = { x: 820, y: 350, width: 44, height: 44 }
  sandbox.exports.onMnutilsEntrancePan({ state: 1, translationInView: () => ({ x: 0, y: 0 }), setTranslationInView() {} })
  sandbox.exports.onMnutilsEntrancePan({ state: 3, translationInView: () => ({ x: 0, y: 0 }), setTranslationInView() {} })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(ball.frame.x, 962, '收起后的悬浮球应恢复右侧吸附')
  assert.equal(ball.frame.y, 350)
  assert.equal(owner.mnutilsEntranceNativeFrame, undefined)
  owner.mnutilsEntranceSuppressClick = 0
  sandbox.exports.onMnutilsEntranceClick({})
  sandbox.exports.onMnutilsEntranceClick({})
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(shown, 1)
  assert.equal(owner.mnutilsQuickMenu, undefined)
  sandbox.exports.onMnutilsEntranceClick({})
  sandbox.exports.onMnutilsQuickMenuOpenPanel()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(shown, 1)
  sandbox.exports.onMnutilsEntranceClick({})
  sandbox.exports.onMnutilsQuickMenuSelectAll({ tag: 1 })
  writingChoice = -1
  await sandbox.exports.onMnutilsQuickMenuStart()
  assert.equal(startedSelection.length, 0)
  assert.equal(owner.mnutilsQuickMenu.open, true)
  writingChoice = 0
  await sandbox.exports.onMnutilsQuickMenuStart()
  assert.deepEqual(startedSelection, ["root", "question", "answer"])
  assert.equal(owner.mnutilsQuickMenu.open, true)
  assert.deepEqual(startedModes, [false])
  assert.ok(hudMessages.includes("已开始做题"))
  for (const target of [
    { notebookId: "book", designatedAnswer: "subcard" as const, questionColors: [1] },
    { notebookId: "answers", selectionMode: "mixed" as const, questionColors: [1] }
  ]) {
    answerBinding = target
    await sandbox.exports.onMnutilsQuickMenuStart()
  }
  assert.deepEqual(startedModes, [false, true, true])
  writingChoice = 1
  await sandbox.exports.onMnutilsQuickMenuStart()
  assert.equal(writingModes[writingModes.length - 1], "annotation")
  writingChoice = 0
  startError = true
  await sandbox.exports.onMnutilsQuickMenuStart()
  assert.equal(owner.mnutilsQuickMenu.open, true)
  assert.ok(hudMessages.some(message => message.includes("native selection failed")))
  assert.ok(menuLogs.some(line => line.includes("start.error native selection failed")))
  windowTap(Number.NaN, 0)
  assert.equal(owner.mnutilsQuickMenu.open, true)
  windowTap(-1, 10)
  assert.equal(owner.mnutilsQuickMenu.open, false)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(owner.mnutilsQuickMenu, undefined)
  assert.ok(menuLogs.some(line => line.includes("close reason=outside-tap")))
  owner.cardLinkReviewEntranceRender = (host: any) => { owner.cardLinkReviewEntranceHost = host }
  sandbox.exports.onMnutilsEntranceClick({})
  await new Promise(resolve => setImmediate(resolve))
  const reviewMenu = owner.mnutilsQuickMenu
  assert.equal((ball as any).hidden, true)
  assert.equal(reviewMenu.closeButton.hidden, true)
  assert.equal(reviewMenu.reviewBackdrop, undefined)
  assert.equal(reviewMenu.expandedFrame.width, 52)
  assert.equal(reviewMenu.expandedFrame.height, 316)
  assert.equal(reviewMenu.content.backgroundColor.alpha, 0.78)
  assert.equal(reviewMenu.content.layer.masksToBounds, false)
  assert.equal(reviewMenu.content.layer.shadowOpacity, 0.14)
  assert.equal(reviewMenu.controls.layer.masksToBounds, true)
  assert.equal(reviewMenu.controls.layer.cornerRadius, 20)
  assert.equal(reviewMenu.reviewControls.frame.x, 4)
  assert.equal(reviewMenu.reviewControls.frame.y, 4)
  owner.cardLinkReviewMode = { writingMode: "mindmap", annotationHorizontal: true }
  owner.cardLinkReviewEntranceResize(44, 308)
  owner.cardLinkReviewEntranceCommit()
  assert.equal(reviewMenu.expandedFrame.width, 316)
  assert.equal(reviewMenu.expandedFrame.height, 52)
  assert.ok(reviewMenu.expandedFrame.x + reviewMenu.expandedFrame.width <= window.frame.width)
  assert.equal(reviewMenu.reviewControls.frame.width, 308)
  const shellStyle = {
    background: reviewMenu.content.backgroundColor,
    borderWidth: reviewMenu.content.layer.borderWidth,
    shadowOpacity: reviewMenu.content.layer.shadowOpacity
  }
  owner.cardLinkReviewMode = { annotationHorizontal: true }
  owner.cardLinkReviewEntranceResize(300, 500)
  owner.cardLinkReviewEntranceCommit()
  assert.deepEqual({
    background: reviewMenu.content.backgroundColor,
    borderWidth: reviewMenu.content.layer.borderWidth,
    shadowOpacity: reviewMenu.content.layer.shadowOpacity
  }, shellStyle, '横排下拉继续使用同一外壳，不更换背景或叠加第二层')
  const reviewToolbar = new View({ x: 0, y: 0, width: 308, height: 44 })
  reviewMenu.reviewControls.addSubview(reviewToolbar)
  owner.cardLinkReviewToolbar = reviewToolbar
  owner.cardLinkReviewMode = { annotationHorizontal: true, expanded: true, resultsVisible: true }
  owner.cardLinkReviewShellShape = { side: 'left', toolbarWidth: 308, toolbarHeight: 44, detailX: 0, detailY: 52, detailWidth: 256, detailHeight: 200 }
  owner.cardLinkReviewEntranceResize(252, 308)
  owner.cardLinkReviewEntranceCommit()
  assert.equal(reviewMenu.reviewSplit.toolbar.hidden, false)
  assert.equal(reviewMenu.reviewSplit.right.hidden, false)
  assert.deepEqual({ ...reviewMenu.reviewSplit.toolbar.frame }, { x: 0, y: 0, width: 158, height: 52 })
  assert.deepEqual({ ...reviewMenu.reviewSplit.right.frame }, { x: 158, y: 0, width: 158, height: 52 })
  assert.equal(reviewMenu.reviewSplit.toolbar.layer.cornerRadius, 0)
  assert.equal(reviewMenu.reviewSplit.toolbar.layer.maskedCorners, 1 | 4)
  assert.equal(reviewMenu.reviewSplit.right.layer.cornerRadius, 20)
  assert.equal(reviewMenu.reviewSplit.right.layer.maskedCorners, 2 | 8)
  assert.deepEqual({ ...reviewMenu.reviewSplit.dropdown.frame }, { x: 0, y: 52, width: 264, height: 208 })
  assert.equal(reviewMenu.reviewSplit.dropdown.layer.maskedCorners, 4 | 8)
  assert.equal(reviewMenu.reviewSplit.joins.length, 2)
  assert.equal(reviewMenu.reviewSplit.joins[0].hidden, true)
  assert.equal(reviewMenu.reviewSplit.joins[1].hidden, false)
  assert.deepEqual({ ...reviewMenu.reviewSplit.joins[1].frame }, { x: 264, y: 52, width: 6, height: 6 })
  assert.equal(reviewMenu.content.layer.borderWidth, 0)
  owner.cardLinkReviewShellShape = { side: 'right', toolbarWidth: 308, toolbarHeight: 44, detailX: 176, detailY: 52, detailWidth: 132, detailHeight: 120 }
  owner.cardLinkReviewEntranceResize(172, 308)
  owner.cardLinkReviewEntranceCommit()
  assert.equal(reviewMenu.reviewSplit.toolbar.layer.maskedCorners, 1 | 4)
  assert.equal(reviewMenu.reviewSplit.right.layer.maskedCorners, 2 | 8)
  assert.equal(reviewMenu.reviewSplit.right.layer.cornerRadius, 0)
  assert.deepEqual({ ...reviewMenu.reviewSplit.dropdown.frame }, { x: 176, y: 52, width: 140, height: 128 })
  assert.equal(reviewMenu.reviewSplit.joins[0].hidden, false)
  assert.deepEqual({ ...reviewMenu.reviewSplit.joins[0].frame }, { x: 170, y: 52, width: 6, height: 6 })
  assert.equal(reviewMenu.reviewSplit.joins[1].hidden, true)
  for (const right of [true, false]) {
    owner.cardLinkReviewShellShape = { side: right ? 'right' : 'left', toolbarWidth: 308, toolbarHeight: 44,
      detailX: right ? 176 : 0, detailY: -128, detailWidth: right ? 132 : 256, detailHeight: 120 }
    owner.cardLinkReviewEntranceResize(172, 308, { x: 0, y: -128 })
    owner.cardLinkReviewEntranceCommit()
    const split = reviewMenu.reviewSplit
    assert.equal(split.toolbar.frame.y, 128)
    assert.equal(split.toolbar.layer.maskedCorners, 1 | 4)
    assert.equal(split.right.layer.maskedCorners, 2 | 8)
    assert.equal(split.dropdown.frame.y, 0)
    assert.equal(split.dropdown.frame.x, right ? 176 : 0, '同尺寸切换也刷新背景')
    assert.equal(split.dropdown.layer.maskedCorners, 3)
    assert.equal(split.joins[right ? 0 : 1].frame.y, 122)
    assert.equal(split.joins[right ? 1 : 0].hidden, true)
  }
  owner.cardLinkReviewShellShape = undefined
  owner.cardLinkReviewMode = { annotationHorizontal: true }
  owner.cardLinkReviewEntranceResize(44, 308)
  owner.cardLinkReviewEntranceCommit()
  assert.equal(reviewMenu.reviewSplit.toolbar.hidden, true)
  assert.equal(reviewMenu.reviewSplit.dropdown.hidden, true)
  assert.equal(reviewMenu.content.layer.borderWidth, 0.75)
  owner.cardLinkReviewEntranceResize(44, 308)
  owner.cardLinkReviewEntranceCommit()
  let classificationDismissals = 0
  owner.cardLinkReviewDismissClassification = () => { classificationDismissals++ }
  windowTap(20, 20)
  assert.equal(classificationDismissals, 0)
  windowTap(-1, 10)
  assert.equal(classificationDismissals, 1)
  sandbox.exports.onMnutilsQuickMenuDismiss()
  sandbox.exports.closeMnutilsQuickMenu()
  sandbox.exports.onMnutilsEntranceLongPress({ state: 1 })
  sandbox.exports.onMnutilsQuickMenuOpenPanel()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(owner.mnutilsQuickMenu, reviewMenu)
  assert.equal(reviewMenu.open, true)
  assert.ok(reviewMenu.content.superview)
  sandbox.exports.onMnutilsEntrancePan({ state: 1, translationInView: () => ({ x: 0, y: 0 }), setTranslationInView() {} })
  animationNow += 1000
  sandbox.exports.onMnutilsEntrancePan({ state: 2, translationInView: () => ({ x: -40, y: -20 }), setTranslationInView() {} })
  const reviewDraggedCore = { ...reviewMenu.reviewCore }
  sandbox.exports.onMnutilsEntrancePan({ state: 3, translationInView: () => ({ x: 0, y: 0 }), setTranslationInView() {} })
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual({ ...reviewMenu.reviewCore }, reviewDraggedCore, '松手恢复完整工具条，但主控保留自由拖动位置')
  assert.equal(reviewMenu.content.frame.width, reviewMenu.expandedFrame.width)
  assert.equal(reviewMenu.content.frame.height, reviewMenu.expandedFrame.height)
  sandbox.exports.closeReviewQuickMenu(owner)
  assert.equal((ball as any).hidden, false)
  assert.equal(owner.cardLinkReviewEntranceResize, undefined)
  owner.cardLinkReviewEntranceRender = undefined
  await new Promise(resolve => setImmediate(resolve))
  for (const position of [{ x: 450, y: 8, horizontal: true }, { x: 8, y: 250, horizontal: false }]) {
    ball.frame = { x: position.x, y: position.y, width: 44, height: 44 }
    owner.mnutilsEntranceNativeFrame = { ...ball.frame }
    owner.mnutilsEntranceSuppressClick = 0
    owner.cardLinkReviewMode = { purpose: 'practice', writingMode: 'mindmap' }
    owner.cardLinkReviewEntranceRender = (host: any) => {
      owner.cardLinkReviewEntranceHost = host
      owner.cardLinkReviewEntranceResize(position.horizontal ? 44 : 352, position.horizontal ? 352 : 44)
      owner.cardLinkReviewEntranceCommit()
    }
    sandbox.exports.onMnutilsEntranceClick({})
    const opened = owner.mnutilsQuickMenu
    assert.equal(owner.cardLinkReviewMode.annotationHorizontal, position.horizontal)
    assert.equal(opened.content.frame.width, 44, '首帧保持球体宽度，渲染提交不能提前展开')
    assert.equal(opened.content.frame.height, 44)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(opened.content.frame.width, position.horizontal ? 360 : 52)
    assert.equal(opened.content.frame.height, position.horizontal ? 52 : 360)
    ball.frame = { x: 460, y: 20, width: 44, height: 44 }
    sandbox.exports.closeReviewQuickMenu(owner)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(owner.mnutilsEntranceDock.edge, 'top')
    assert.equal(owner.mnutilsEntranceNativeFrame, undefined)
    assert.ok(ball.frame.y < 20, '退出恢复顶部贴边')
    owner.cardLinkReviewEntranceRender = undefined
    owner.cardLinkReviewMode = undefined
  }
  const chapter = { noteId: 'chapter-two', noteTitle: '第二章', colorIndex: 0 }
  const more = Array.from({ length: 40 }, (_, i) => ({ noteId: `q${i}`, noteTitle: `题${i}`, colorIndex: 1, parentNote: chapter }))
  notes.push(chapter, ...more)
  mindmap.mindmapNodes.push(...[chapter, ...more].map(note => ({ note })))
  startError = false
  owner.mnutilsEntranceSuppressClick = 0
  sandbox.exports.onMnutilsEntranceClick({})
  sandbox.exports.onMnutilsQuickMenuFilter()
  sandbox.exports.onMnutilsQuickMenuFilter()
  const selection = owner.mnutilsQuickMenu
  const control = (id: string) => [...selection.rowControls.values()].find((c: any) => c.node.id === id) as any
  if (!selection.expandedIds.has("chapter-two")) sandbox.exports.onMnutilsQuickMenuToggleBranch(control("chapter-two").button)
  const tap = (id: string) => sandbox.exports.onMnutilsQuickMenuToggleQuestion(control(id).button)
  const title = selection.startButton.setTitleForState
  selection.startButton.setTitleForState = () => {
    selection.startButton.setTitleForState = title
    tap("q26")
    tap("q25")
  }
  tap("q25")
  assert.deepEqual([...selection.selectedIds], ["q26"])
  assert.equal(control("chapter-two").state, 1)
  tap("chapter-two")
  assert.equal(control("chapter-two").state, 2)
  assert.equal(control("q25").state, 2)
  tap("chapter-two")
  assert.equal(control("q26").state, 0)
  assert.equal(selection.selectedIds.size, 0)
  sandbox.exports.onMnutilsQuickMenuSelectAll({ tag: 1 })
  assert.ok(owner.mnutilsQuickMenu.selectedIds.has('q25'), JSON.stringify({ selected: [...owner.mnutilsQuickMenu.selectedIds], logs: menuLogs.slice(-7) }))
  await sandbox.exports.onMnutilsQuickMenuStart()
  practiceActive = true
  practiceCurrentId = 'q25'
  preferences.clear()
  sandbox.exports.onMnutilsQuickMenuDismiss()
  await new Promise(resolve => setImmediate(resolve))
  sandbox.exports.onMnutilsEntranceClick({})
  await new Promise(resolve => setImmediate(resolve))
  const reopened = owner.mnutilsQuickMenu
  assert.equal(reopened.mode, 'queue')
  assert.ok(reopened.expandedIds.has('chapter-two'))
  const currentRow = reopened.rowIds.indexOf('q25')
  assert.ok(currentRow > 5, JSON.stringify(reopened.rowIds))
  assert.ok(reopened.scroll.contentOffset.y > 0)
  assert.equal(currentRow * 42 + 21 - reopened.scroll.contentOffset.y, reopened.scroll.frame.height / 2)
  practiceActive = false
  sandbox.exports.closeMnutilsQuickMenu()
  owner.mnutilsEntranceSuppressClick = 0
  owner.cardLinkReviewMode = undefined
  answerBinding = { notebookId: 'answers', selectionMode: 'designated', designatedAnswer: 'mindmap', questionColors: [] } as any
  sandbox.exports.onMnutilsEntranceClick({})
  sandbox.exports.onMnutilsQuickMenuFilter()
  sandbox.exports.onMnutilsQuickMenuFilter()
  sandbox.exports.onMnutilsQuickMenuSelectAll({ tag: 1 })
  assert.ok(owner.mnutilsQuickMenu.selectedIds.has('chapter-two'), '答案脑图无颜色绑定时包含所有卡片')
  assert.ok(owner.mnutilsQuickMenu.selectedIds.has('q25'))
  assert.equal(owner.mnutilsQuickMenu.maskAnswers, false)
  globalColors = [1]
  sandbox.exports.onMnutilsQuickMenuFilter()
  sandbox.exports.onMnutilsQuickMenuSelectAll({ tag: 1 })
  assert.equal(owner.mnutilsQuickMenu.selectedIds.has('chapter-two'), true, '答案脑图不受全局颜色限制')
  assert.ok(owner.mnutilsQuickMenu.selectedIds.has('q25'))

  answerBinding.questionColors = [1]
  globalColors = [0]
  sandbox.exports.onMnutilsQuickMenuFilter()
  sandbox.exports.onMnutilsQuickMenuSelectAll({ tag: 1 })
  assert.ok(owner.mnutilsQuickMenu.selectedIds.has('chapter-two'), '答案脑图忽略旧局部与全局颜色')
  globalColors = [1]
  sandbox.exports.onMnutilsQuickMenuSelectAll()
  assert.equal(owner.mnutilsQuickMenu.mode, "selected")
  assert.deepEqual([...owner.mnutilsQuickMenu.selectedIds], ["question"])
  assert.equal(owner.mnutilsQuickMenu.customAllButton.hidden, true)
  sandbox.exports.onMnutilsQuickMenuFilter()
  assert.equal(owner.mnutilsQuickMenu.customAllButton.hidden, false)
  assert.equal(owner.mnutilsQuickMenu.filterButton.frame.width, owner.mnutilsQuickMenu.customAllButton.frame.width)
  sandbox.exports.closeMnutilsQuickMenu()
  await new Promise(resolve => setImmediate(resolve))
  selectedCards = []
  sandbox.exports.onMnutilsEntranceClick({})
  assert.equal(owner.mnutilsQuickMenu.mode, "all")
  assert.equal(owner.mnutilsQuickMenu.customAllButton, undefined)
  sandbox.exports.onMnutilsQuickMenuFilter()
  assert.equal(owner.mnutilsQuickMenu.mode, "filter")
  assert.equal(owner.mnutilsQuickMenu.selectedIds.size, 0)

  // Independent answer maps may put a question below a same-colored parent.
  // Exercise actual start actions through all three source-selection entries.
  sandbox.exports.closeMnutilsQuickMenu()
  await new Promise(resolve => setImmediate(resolve))
  root.colorIndex = 1
  globalColors = [1]
  answerBinding = { notebookId: "answers", selectionMode: "designated", designatedAnswer: "mindmap", questionColors: [1] }
  selectedCards = [question]
  sandbox.exports.onMnutilsEntranceClick({})
  assert.equal(owner.mnutilsQuickMenu.mode, "selected")
  await sandbox.exports.onMnutilsQuickMenuStart()
  assert.deepEqual(startedSelection, ["question"])
  assert.equal(startedModes[startedModes.length - 1], false)
  sandbox.exports.onMnutilsQuickMenuFilter()
  assert.equal(owner.mnutilsQuickMenu.mode, "all")
  await sandbox.exports.onMnutilsQuickMenuStart()
  assert.ok(startedSelection.includes("question"))
  sandbox.exports.onMnutilsQuickMenuFilter()
  assert.equal(owner.mnutilsQuickMenu.mode, "filter")
  const filterMenu = owner.mnutilsQuickMenu
  if (!filterMenu.expandedIds.has("root")) {
    sandbox.exports.onMnutilsQuickMenuToggleBranch({ tag: [...filterMenu.rowControls.keys()][filterMenu.rowIds.indexOf("root")] })
  }
  const questionRow = filterMenu.rowIds.indexOf("question")
  assert.ok(questionRow >= 0)
  sandbox.exports.onMnutilsQuickMenuToggleQuestion({ tag: [...filterMenu.rowControls.keys()][questionRow] })
  await sandbox.exports.onMnutilsQuickMenuStart()
  assert.deepEqual(startedSelection, ["question"])
  // Pure answer-map sources ignore both stale local and global color settings.
  globalColors = [15]
  answerBinding.questionColors = [14]
  sandbox.exports.onMnutilsQuickMenuSelectAll({ tag: 1 })
  await sandbox.exports.onMnutilsQuickMenuStart()
  assert.ok(startedSelection.includes("question"))
  assert.ok(startedSelection.includes("chapter-two"))
  assert.equal(owner.mnutilsQuickMenu.maskAnswers, false)
  // Subcard sources still require matching colors.
  answerBinding = { notebookId: "book", designatedAnswer: "subcard", questionColors: [14] }
  sandbox.exports.onMnutilsQuickMenuSelectAll({ tag: 1 })
  await sandbox.exports.onMnutilsQuickMenuStart()
  assert.ok(hudMessages[hudMessages.length - 1]?.includes("题目颜色筛选"))

})
