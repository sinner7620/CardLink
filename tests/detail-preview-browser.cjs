const fs = require("fs"),
  pw = require("@playwright/test"),
  es = require("esbuild"),
  assert = require("node:assert/strict")
const floats = (...values) => {
  const b = Buffer.alloc(values.length * 4)
  values.forEach((v, i) => b.writeFloatLE(v, i * 4))
  return [...b]
}
const strokes = Array.from({ length: 512 }, (_, i) => {
  const path = [24, 2, 32, 5, 40, 0, 50, 0, 58, 24, ...floats(1, i * 0.3, 1, 100, i * 0.3, 1)]
  const stroke = [42, path.length, ...path]
  return [42, stroke.length, ...stroke]
}).flat()
const ink = Buffer.from([119, 114, 100, ...strokes]).toString("base64")
// Real React entry, simulated host, generated 2048 × 3072 PNG pages.
;(async () => {
  fs.mkdirSync("output/detail-preview", { recursive: true })
  for (const file of ["app.css", "preview-runtime.js"])
    fs.copyFileSync("web-dist/" + file, "output/detail-preview/" + file)
  await es.build({
    entryPoints: ["web/src/main.jsx"],
    outfile: "output/detail-preview/harness.js",
    bundle: true,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    alias: { "@": process.cwd() + "/web/src" },
    logLevel: "error",
    loader: { ".svg": "text", ".png": "dataurl", ".css": "empty" },
    plugins: [
      {
        name: "fixture",
        setup(b) {
          b.onResolve({ filter: /previewFeatures/ }, () => ({ path: process.cwd() + "/web/src/addonFeatures.js" }))
          b.onLoad({ filter: /mnBridge\.js$/ }, () => ({
            contents: `
import { previewSend } from './previewBridge'
import {registerDetail,readDetailPart} from '../../../src/detail-stream'
import {streamCard} from './detailStream'
window.fixtureStream = streamCard
export function isBridgeBusy(){return false}
function sheet(page) {
  const c=document.createElement("canvas");c.width=2048;c.height=3072
  const ctx=c.getContext("2d");ctx.fillStyle="white";ctx.fillRect(0,0,c.width,c.height)
  ctx.fillStyle="black";ctx.font="30px serif"
  for(let i=0;i<70;i++)ctx.fillText(page+" / "+i+"    ∫  x² dx   +   sin(x)   =   ?",50,i*42+40)
  return c.toDataURL().split(",")[1]
}
const host={}, photo=sheet(1), extra=sheet(2), ink='${ink}'
window.calls=[];window.fixtureInk=ink
const card=(title,full,index)=>'<html><head><style>.card{padding:20px}img{width:100%}${process.env.CARDLINK_BENCH_ONLY ? "article{min-height:2200px}" : ""}</style></head><body><article class="card"><h1>'+title+'</h1><img data-preview-image="'+index("photo",true)+'">'+(full?'<details class="card-comment" open data-comment-key="abc"><summary>评论</summary>comment <a href="#more">link</a><math><mi>x</mi></math></details><details><summary>more</summary><img data-preview-image="'+index("extra",true)+'"></details><div data-bound-handwriting hidden><canvas data-preview-drawing="'+index("ink",false)+'"></canvas></div>':'')+'</article></body></html>'
export default {async send(cmd,p={}){
if(cmd==='detailPart'){calls.push(p.phase==="asset"&&p.index===2?"ink":p.phase==="asset"&&p.index===1?"secondary":p.phase);return readDetailPart(host,p)}
const d=await previewSend(cmd,p)
if(cmd!=='mistakeDetail')return d
calls.push([p.content,p.answerId,p.prefetch,p.recordId])
const plan=(id,title)=>({identity:id,question:p.content==='question',version:()=>1,media:hash=>hash==="photo"?photo:hash==="extra"?extra:ink,first:index=>card(title,false,index),complete:async(active,fallback,index)=>{await new Promise(r=>setTimeout(r,18));return card(title,true,index)}})
if(p.content==='question'){d.questionHtml='';d.previewPlan=plan(p.recordId,d.record.sourceTitle)}
else d.answers=d.answers.map((a,i)=>({...a,html:'',previewPlan:(p.answerId?a.id===p.answerId:!i)?plan(a.id,a.title):undefined}))
const r=registerDetail(host,p.recordId,d);if(r.cached)calls.push("cacheHit");return r
}}
`,
          }))
        },
      },
    ],
  })
  fs.writeFileSync(
    "output/detail-preview/harness.html",
    "<meta charset=utf-8><link rel=stylesheet href=app.css><div id=root></div><script>window.__MN_FULL_UI_PREVIEW__=true</script><script src=harness.js></script>",
  )
  const b = process.env.CARDLINK_CHROMIUM
    ? await pw.chromium.launch({channel:"chromium",args:["--allow-file-access-from-files"]})
    : await pw.webkit.launch()
  try {
    const page = await b.newPage({ viewport: { width: 1200, height: 820 } })
    const errors = []
    page.on("pageerror", (e) => errors.push(e.message))
    page.on("console", (m) => {
      if (m.type() === "error") console.log("console", m.text().slice(0, 130))
    })
    await page.goto(require("node:url").pathToFileURL(process.cwd() + "/output/detail-preview/harness.html").href)
    await page.waitForTimeout(Number(process.env.CARDLINK_SETTLE_MS || 2500))

    await page.waitForSelector(".mistakeItem", { timeout: 3000 })
    const result = await page.evaluate(async ({verifyExpansion, disableWorker}) => {
      const wait = async (f) => {
        let t = performance.now()
        while (!f()) {
          if (performance.now() - t > 3000) throw Error(String(f) + JSON.stringify(calls))
          await new Promise((r) => requestAnimationFrame(r))
        }
      }
      const q = () => document.querySelector('[title="错题原题"]')?.contentDocument
      const select = async (i) => {
        const el = document.querySelectorAll(".mistakeItem")[i],
          name = el.querySelector("strong").innerText,
          t = performance.now()
        el.click()
        await wait(() => document.querySelector(".detail h2")?.innerText === name)
        const feedback = performance.now() - t
        await wait(() => q()?.querySelector("h1")?.innerText === name && q().querySelector("img")?.naturalWidth)
        const first = performance.now() - t
        const lead = q().querySelector("img")
        const heading = q().querySelector("h1")
        const body = q().querySelector("[data-preview-scroll]"), win = q().defaultView
        const wheel = (deltaX, deltaY) => win.dispatchEvent(new win.WheelEvent("wheel", { deltaX, deltaY, cancelable:true }))
        if (body.scrollTop || body.scrollLeft || win.__mnCardPreview.getScale() !== 1) throw Error("stale position")
        wheel(0, 70)
        await wait(() => body.scrollTop > 0)
        const interactive = performance.now() - t
        await wait(() => q()?.querySelector("canvas[data-drawing]"))
        if (heading !== q().querySelector("h1") || lead !== q().querySelector("img") || lead.naturalWidth !== 2048 || !body.scrollTop) throw Error("lost first image or scroll")
        return { feedback, first, interactive, full: performance.now() - t }
      }
      let frames = [],
        last = performance.now(),
        collect = true
      function frame(t) {
        if (collect) {
          frames.push(t - last)
          last = t
          requestAnimationFrame(frame)
        }
      }
      requestAnimationFrame(frame)
      const row = Array.from(document.querySelectorAll(".mistakeItem strong")).findIndex(
        (el) => el.innerText === "1994数一",
      )
      const cold = await select(row)
      cold.maxFrame = Math.max(...frames)
      cold.gaps = frames.filter((t) => t > 24).length
      const doc = q(),
        w = doc.defaultView,
        c = doc.querySelector("canvas"),
        before = c.width
      await new Promise((r) => setTimeout(r, 120))
      if (c.width !== before || calls.includes("ink")) throw Error("hidden ink")
      if (calls.includes("secondary")) throw Error("closed image decoded")
      if (doc.querySelector('[aria-label="预览缩放"]')) throw Error("unexpected zoom controls")
      let transfers=0
      if (disableWorker) w.Worker=undefined
      else if (w.Worker) {
        const Worker=w.Worker
        w.Worker=class extends Worker {
          constructor(...args) {
            super(...args)
            this.addEventListener("message",e=>{if(e.data.bitmap)transfers++})
          }
        }
      }
      const touch = (type, pointerId, clientX, clientY) => doc.body.dispatchEvent(
        new w.PointerEvent("pointer" + type, { pointerType: "touch", pointerId, clientX, clientY, bubbles: true }))
      const rect = () => doc.querySelector(".card").getBoundingClientRect()
      const origin = rect()
      touch("down", 1, 100, 200)
      touch("down", 2, 200, 200)
      touch("move", 2, 300, 200)
      await new Promise(r => w.requestAnimationFrame(r))
      const zoomed = rect()
      if (Math.abs(zoomed.width / origin.width - 2) > .01 ||
          Math.abs(zoomed.left + 100) > 1 || Math.abs(zoomed.top - 2 * origin.top + 200) > 1) throw Error("pinch anchor")
      touch("down", 3, 20, 10)
      touch("move", 2, 280, 200)
      touch("up", 3, 20, 10)
      touch("move", 2, 280, 200)
      await new Promise(r => w.requestAnimationFrame(r))
      if (Math.abs(rect().width - zoomed.width) > 1) throw Error("third touch changed zoom")
      touch("up", 2, 280, 200)
      touch("move", 1, 100, 148)
      await new Promise(r => w.requestAnimationFrame(r))
      if (Math.abs(rect().top - zoomed.top + 52) > 1) throw Error("pan after pinch")
      touch("cancel", 1, 100, 148)
      touch("down", 4, 100, 148)
      touch("down", 5, 300, 148)
      touch("move", 4, 100, 200)
      touch("move", 5, 200, 200)
      touch("up", 5, 200, 200)
      touch("up", 4, 100, 200)
      await new Promise(r => w.requestAnimationFrame(r))
      if (Math.abs(rect().top - origin.top) > 1 || Math.abs(rect().width - origin.width) > 1)
        throw Error("pinch return")
      const initialOffset = doc.querySelector("[data-preview-scroll]").scrollTop
      doc.querySelector("button[aria-expanded]").click()
      await wait(() => c.width !== before)
      await new Promise((r) => setTimeout(r, 850))
      const target = c.toDataURL(),
        size = [c.width, c.height]
      const copy = c.cloneNode(true)
      copy.setAttribute("data-drawing", window.fixtureInk)
      c.replaceWith(copy)
      w.__mnProgressive = false
      w.__mnRenderDrawings()
      const identical = target === copy.toDataURL()
      if (document.querySelector('[title="错题答案"]')) throw Error("hidden answer mounted")
      const beforeAnswer = doc.querySelector("[data-preview-scroll]").scrollTop
      document.querySelector('button[aria-label="答案"]').click()
      await wait(() => document.querySelector('[title="错题答案"]')?.contentDocument?.querySelector("h1"))
      const candidate = document.querySelector(".answerVariantSelect")
      if (candidate) {
        candidate.value = "1"
        candidate.dispatchEvent(new Event("change", { bubbles: true }))
        await wait(() =>
          document
            .querySelector('[title="错题答案"]')
            ?.contentDocument?.querySelector("h1")
            ?.innerText.includes("解法二"),
        )
      }
      document.querySelector('button[aria-label="题目"]').click()
      await wait(() => document.querySelector(".cardFrame[aria-hidden=false] iframe")?.title === "错题原题")
      const same = q() === doc
      if (!initialOffset || doc.querySelector("[data-preview-scroll]").scrollTop !== initialOffset) throw Error("position lost "+[initialOffset, beforeAnswer, doc.querySelector("[data-preview-scroll]").scrollTop])
      const samples = []
      for (let i=0;i<90;i++) {
        await new Promise(requestAnimationFrame)
        if (i<15) w.__mnCardPreview.setScale(1+(i+1)*.02)
        else w.dispatchEvent(new w.WheelEvent("wheel",{deltaX:i<50?4:-4,deltaY:i<50?8:-8,cancelable:true}))
        samples.push([doc.querySelector("[data-preview-scroll]").scrollLeft,doc.querySelector("[data-preview-scroll]").scrollTop])
      }
      if (!samples.some(([x,y]) => x>0 && y>100)) throw Error("pan")
      w.__mnCardPreview.setScale(1.5)
      await wait(() => w.__mnCardPreview.getScale() === 1.5)
      w.__mnCardPreview.setScale(1)
      await wait(() => w.__mnCardPreview.getScale() === 1)
      if (verifyExpansion) {
        const more = doc.querySelector("details:last-of-type")
        more.open = true
        const extra = more.querySelector("img")
        await new Promise(r=>setTimeout(r,200))
        w.dispatchEvent(new w.WheelEvent("wheel",{deltaY:850,cancelable:true}))
        await wait(() => extra.naturalWidth === 2048)
      }
      await select(1)
      if (copy.width || copy.height) throw Error("canvas not released")
      const beforeHot = calls.length
      const hot = await select(row)
      const pan = samples[48]; const reused = q() === doc
      if (!calls.slice(beforeHot).includes("cacheHit")) throw Error("reopened question missed cache")
      const beforeRapid = calls.length
      const rows = document.querySelectorAll(".mistakeItem")
      rows[3].click()
      rows[4].click()
      rows[1].click()
      await wait(() => q()?.querySelector("h1")?.innerText === rows[1].querySelector("strong").innerText)
      await wait(() => q()?.querySelector("canvas[data-drawing]"))
      const rapid = calls.slice(beforeRapid).filter((c) => Array.isArray(c) && c[0] === "question")
      const sidebar = document.querySelector(".mistakeSidebar")
      const mounted = () => document.querySelectorAll(".mistakeItem").length
      const first = document.querySelector(".mistakeItem strong").innerText
      sidebar.scrollTop = sidebar.scrollHeight
      await wait(() => document.querySelector(".mistakeItem strong").innerText !== first)
      await wait(() => document.querySelector(".mistakeItem:last-child")?.getBoundingClientRect().bottom <= sidebar.getBoundingClientRect().bottom + 1)
      sidebar.scrollTop = 0
      await wait(() => document.querySelector(".mistakeItem strong").innerText === first)
      const rowsMounted = mounted()
      document.querySelector("[data-tab=overview]").click()
      await wait(() => !mounted())
      const start = performance.now()
      document.querySelector("[data-tab=mistakes]").click()
      await wait(mounted)
      await new Promise(r => requestAnimationFrame(r))
      const back = performance.now() - start
      await wait(() => q()?.querySelector("img")?.naturalWidth)
      collect=false
      frames.sort((a,b)=>a-b)
      return { transfers, cold, hot, pan, reused, p95:frames[Math.floor(frames.length*.95)], slow:frames.filter(t=>t>24).length/frames.length, same, identical, size, candidates: !!candidate, rapid: rapid.length, rowsMounted, back, calls }
    }, {verifyExpansion:!process.env.CARDLINK_BENCH_ONLY, disableWorker:!!process.env.CARDLINK_NO_WORKER})
    await page.waitForTimeout(1200)
    const plain = await page.evaluate(async () => {
      const frame = document.createElement("iframe")
      frame.style.cssText = "position:fixed;left:0;top:0;width:500px;height:360px"
      document.body.appendChild(frame)
      const doc = frame.contentDocument
      doc.head.innerHTML = '<style id="preview-styles"></style>'
      const markup = '<article class="card"><img width="200" data-preview-image="0"><img width="200" data-preview-image="0"></article>'
      const canvas = document.createElement("canvas")
      canvas.width = 1024
      canvas.height = 512
      const url = canvas.toDataURL()
      let reads = 0, mounts = 0, stop, first
      const bridge = { async send(_, {phase}) {
        if (phase === "asset") { reads++; return {chunk:url, done:true} }
        return {markup}
      }}
      try {
        await new Promise((resolve, reject) => {
          stop = window.fixtureStream(frame, "plain", bridge, () => {
            mounts++
            first ??= doc.querySelector("img")
          }, reject, resolve)
        })
        const start = performance.now()
        while (doc.images.length !== 2 || ![...doc.images].every(i => i.naturalWidth === 1024 && i.naturalHeight === 512)) {
          if (performance.now() - start > 3000) throw new Error("重复图片未完整加载")
          await new Promise(resolve => requestAnimationFrame(resolve))
        }
        return {reads, mounts, same:first === doc.images[0]}
      } finally { stop?.(); frame.remove() }
    })
    console.log(JSON.stringify({plain}))
    assert.deepEqual(plain, {reads:1,mounts:1,same:true})
    assert.deepEqual(errors, [])
    console.log(JSON.stringify(result))
    if (process.env.CARDLINK_CHROMIUM && !process.env.CARDLINK_NO_WORKER) assert.ok(result.transfers>0)
    assert.ok(
      result.rowsMounted < 40 && !result.calls.includes("fallback") && result.calls.includes("cacheHit") &&
        result.same && result.reused && result.pan.every(n=>n>0) &&
        result.identical &&
        result.candidates &&
        result.rapid === 1,
    )
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.log(e.message.slice(0, 650))
  process.exitCode = 1
})
