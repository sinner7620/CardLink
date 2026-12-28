import assert from "node:assert/strict"
import { test } from "node:test"
import { buildSync } from "esbuild"
import { runInNewContext } from "node:vm"
import { readFileSync } from "node:fs"

function fixture() {
  const views: any[] = []
  class Reader {
    layer = {}
    scripts:string[] = []
    evaluateJavaScript(script:string) { this.scripts.push(script) }
    addGestureRecognizer() {}
    scrollView = { scrollEnabled:false, zoomScale:1, minimumZoomScale:1, maximumZoomScale:1 }
    html = ""
    constructor(public frame:any) {}
    loadHTMLStringBaseURL(html: string) { this.html = html }
    removeFromSuperview() { views.splice(views.indexOf(this), 1) }
  }
  const events:string[] = []
  const host = { evaluateJavaScript(script:string) { events.push(script) }, bounds:{width:800,height:600}, addSubview(view:any) { views.push(view) } }
  const ctx:any = { UIWebView:Reader, UIColor:{clearColor() {}}, UIPanGestureRecognizer:class {}, JSB:{defineClass: (_name:string, methods:any) => ({new: () => methods})} }
  const code = buildSync({entryPoints:["src/native-detail-preview.ts"],bundle:true,write:false,format:"iife",globalName:"__MN_ANSWER_CORE_GLOBAL__"})
  runInNewContext(code.outputFiles[0].text,ctx)
  runInNewContext(readFileSync("rails-native/WebBridgeCommands.js","utf8"),ctx)
  const dispatch = (name:string, payload:any) => ctx.__MNAM_WEB_BRIDGE_GLOBAL__.dispatch({webView:host},name,payload)
  ctx.__MN_ANSWER_CORE_GLOBAL__.bridge = (_name:string, data:any) => data.content === "question" ?
    {questionHtml:'<body><article class="card">原题</article><script id="cardlink-preview-runtime">Panzoom()</script></body>'} :
    {answers:[{html:'<body><article class="card">答案</article></body>'}]}
  return {host,views,dispatch,events}
}

test("详情只加载核心生成的卡片，切换、缩放、窗口调整与卸载互不干扰",async () => {
  const {host,views,dispatch}=fixture()
  const response = await dispatch("mistakeDetail",{nativePreview:true,content:"question"})
  const q = response.nativePreviewKey
  assert.equal(response.questionHtml,undefined)
  assert.match(dispatch("nativeCardPreview",{key:q,fallback:true}).html,/原题/)
  const a = (await dispatch("mistakeDetail",{nativePreview:true,content:"answers",prefetch:true})).answers[0].nativePreviewKey
  const box={left:.25,top:.25,right:1,bottom:.75}
  const send = (key:string,data:any) => dispatch("nativeCardPreview",{key,owner:"1",...data})
  assert.equal(send("unknown",{box}).available,false)
  assert.equal(send(q,{box:{...box,left:-1}}).available,false)
  assert.equal(send(q,{box,html:"伪造"}).available,true)
  const view=views[0]
  assert.equal(view.frame.width,600)
  assert.match(view.html,/原题/)
  assert.doesNotMatch(view.html,/readerZoom|预览缩放/)
  assert.doesNotMatch(view.html,/Panzoom|伪造/)
  const scroll=view.scrollView
  scroll.minimumZoomScale=1
  view.delegate.webViewDidFinishLoad(view)
  assert.equal(scroll.minimumZoomScale,.6)
  assert.equal(scroll.maximumZoomScale,3)
  assert.equal(scroll.scrollEnabled,true)
  const zoom=(action:string)=>view.delegate.webViewShouldStartLoadWithRequestNavigationType(view,{URL:()=>({absoluteString:()=>"cardlink-reader://"+action})})
  for(let i=0;i<6;i++) assert.equal(zoom("out"),false)
  assert.equal(scroll.zoomScale,.6)
  for(let i=0;i<30;i++) zoom("in")
  assert.equal(scroll.zoomScale,3)
  send(q,{box:null});send(a,{box})
  assert.equal(view.hidden,true)
  assert.match(views[1].html,/答案/)
  host.bounds.width=600
  send(a,{box:null});send(q,{box})
  assert.equal(view.frame.width,450)
  assert.equal(view.hidden,false)
  assert.equal(scroll.zoomScale,3)
  zoom("reset")
  assert.equal(scroll.zoomScale,1)
  send(q,{owner:"old",release:true})
  assert.equal(views.length,2)
  send(q,{release:true});send(a,{release:true})
  assert.equal(views.length,0)
})

test("原生工具条浮在预览上，换边、折叠和拖动不裁切或重载卡片", async () => {
  const {views,dispatch,events}=fixture()
  const key=(await dispatch("mistakeDetail",{nativePreview:true,content:"question"})).nativePreviewKey
  const box={left:.25,top:.25,right:1,bottom:.75}
  const dock={left:.2,top:.8,width:.6,height:.15,vertical:false,items:[{label:"答案"}]}
  const send=(args:any)=>dispatch("nativeCardPreview",{key,owner:"one",box,dock,...args})
  assert.ok(send({}).available)
  const [reader,tools]=views
  const original=reader.frame
  assert.equal(original.height,300)
  assert.equal(original.width,600)
  assert.equal(tools.frame.height,45)
  assert.equal(tools.scrollView.scrollEnabled,false)
  assert.equal(reader.scrollView.scrollEnabled,true)
  reader.scrollView.zoomScale=1.8
  tools.delegate.webViewDidFinishLoad(tools)
  assert.match(tools.scripts[0],/答案/)
  const tap = (revision:number) => tools.delegate.webViewShouldStartLoadWithRequestNavigationType(tools,
    {URL:()=>({absoluteString:()=>"cardlink-dock://action/"+revision+"/0"})})
  assert.equal(tap(1),false)
  assert.match(events[0],/"owner":"one","index":0/)
  send({dock:{...dock,top:.01,left:.9,width:.07,items:[{label:"展开操作条"}]}})
  assert.equal(reader.frame,original)
  assert.equal(reader.scrollView.zoomScale,1.8)
  assert.doesNotMatch(reader.scripts.join(""), /readerZoom/)
  tap(1)
  assert.equal(events.length,1)
  const gesture={view:tools,translationInView:()=>({x:-100,y:50}),locationInView:()=>({x:500,y:300}),state:2}
  tools.delegate.dragDetailDock(gesture)
  assert.equal(tools.frame.x,640)
  assert.equal(reader.frame,original)
  gesture.state=3
  tools.delegate.dragDetailDock(gesture)
  assert.match(events[1],/"drop":\[0.5,0.5\]/)
  send({box:null})
  assert.ok(reader.hidden && tools.hidden)
  tap(2)
  assert.equal(events.length,2)
  send({release:true})
  assert.equal(views.length,0)
})

test("底部、侧面、收起和拖动时返回相同的全尺寸预览区域，弹窗期间暂停", () => {
  const dock = { contains: (node:any) => node === dock }
  const stage = { querySelector: () => dock }
  const slot = {
    closest: (query:string) => query === ".detailStage" ? stage : null,
    getBoundingClientRect: () => ({left:200,top:150,right:800,bottom:450}),
    contains: (node:any) => node === slot
  }
  let dialog = false
  let hit:any = slot
  const context:any = { window:{innerWidth:800,innerHeight:600}, getComputedStyle:()=>({visibility:"visible"}),
    document:{querySelector:()=>dialog ? {} : null,elementFromPoint:()=>hit} }
  const js = buildSync({entryPoints:["web/src/lib/nativePreview.js"],bundle:true,write:false,format:"iife",globalName:"layout"})
  runInNewContext(js.outputFiles[0].text,context)
  for (const bounds of [[280,390,540,434],[210,165,254,429],[210,165,250,205],[380,280,640,324]]) {
    Object.assign(dock,{getBoundingClientRect:()=>bounds})
    hit = bounds[0] === 380 ? dock : slot
    assert.deepEqual({...context.layout.readerBox(slot)},{left:.25,top:.25,right:1,bottom:.75})
  }
  dialog = true
  assert.equal(context.layout.readerBox(slot),null)
})

test("错题详情默认返回内嵌原题和答案，不创建原生预览层", async () => {
  const {dispatch,views} = fixture()
  const question = await dispatch("mistakeDetail", {content:"question"})
  const answer = (await dispatch("mistakeDetail", {content:"answers",prefetch:true})).answers[0]
  assert.match(question.questionHtml, /cardlink-preview-runtime/)
  assert.match(answer.html, /答案/)
  assert.equal(question.nativePreviewKey, undefined)
  assert.equal(answer.nativePreviewKey, undefined)
  assert.equal(views.length, 0)
})
