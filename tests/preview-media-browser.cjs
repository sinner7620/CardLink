// Run after the build. Exercise the review source through the actual React frame.
const { webkit } = require("@playwright/test")
const es = require("esbuild")
const fs = require("node:fs")
const assert = require("node:assert/strict")
const { pathToFileURL } = require("node:url")
;(async () => {
  const out = "output/media-browser"
  fs.mkdirSync(out, { recursive:true })
  fs.copyFileSync("web-dist/preview-runtime.js", out+"/preview-runtime.js")
  fs.writeFileSync(out+"/index.html", '<div class="reviewAnswerViewport"></div><script src="fixture.js"></script>')
  await es.build({ stdin:{contents:`
    import React from 'react'
    import { createRoot } from 'react-dom/client'
    import { CardPreview } from './web/src/CardPreview'
    import { previewMedia } from './web/src/lib/previewMedia'
    window.previewMedia=previewMedia
    const root=createRoot(document.querySelector('.reviewAnswerViewport'))
    window.show=(html,id)=>root.render(html?<CardPreview review title="复习答案" html={html} noteId={id}/>:null)
  `, resolveDir:process.cwd(), loader:"jsx"}, outfile:out+"/fixture.js", bundle:true, jsx:"automatic",
    define:{"import.meta.env.DEV":"false","process.env.NODE_ENV":'"production"'},alias:{"@":process.cwd()+"/web/src"},
    loader:{".css":"empty",".svg":"text",".png":"dataurl"} })
  const browser = await webkit.launch()
  try {
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror",e=>console.error(e.message) || errors.push(e.message))
    await page.goto(pathToFileURL(process.cwd()+"/"+out+"/index.html").href)
    const result = await page.evaluate(async () => {
      const wait = async (fn) => {
        const end = performance.now()+5000
        while (!fn()) {
          if (performance.now()>end) throw Error(String(fn))
          await new Promise(requestAnimationFrame)
        }
      }
      const c = document.createElement("canvas")
      c.width=900; c.height=5400
      const ctx=c.getContext("2d")
      ctx.fillStyle="orange";ctx.fillRect(0,0,900,2700)
      ctx.fillStyle="navy";ctx.fillRect(0,2700,900,2700)
      const url=c.toDataURL()
      // Force a late idle callback across hide/show without depending on WebKit timing.
      const pane=document.createElement("div"), child=document.createElement("iframe")
      pane.append(child)
      document.body.append(pane)
      const inner=child.contentDocument, queue=[]
      inner.body.innerHTML='<style>img{display:block;width:100%}</style><figure style="margin:0"><img></figure>'
      const source=inner.images[0]
      source.src=url
      await source.decode()
      const media=window.previewMedia(child,()=>child.isConnected,run=>{
        const job={run,cancelled:false}
        queue.push(job)
        return ()=>{job.cancelled=true}
      })
      const hide=hidden=>{
        pane.setAttribute("aria-hidden",String(hidden))
        media.refresh()
      }
      try {
        media.remember(source)
        const pending=queue.shift()
        hide(true)
        hide(false)
        pending.run()
        if(!pending.cancelled || inner.querySelector("canvas")) throw Error("late tile after hide")
        queue.shift().run()
        await wait(()=>source.style.clipPath)
        const old=[...inner.querySelectorAll("canvas")]
        media.refresh()
        const stale=queue.shift()
        hide(true)
        if(!old.length || old.some(t=>t.width||t.height) || source.style.clipPath) throw Error("hidden tiles retained")
        hide(false)
        stale.run()
        queue.shift().run()
        await wait(()=>source.style.clipPath)
        if(inner.images[0]!==source || source.naturalWidth!==900) throw Error("lost source on resume")
        media.refresh()
        const pressure=queue.shift()
        media.trim()
        pressure.run()
        if(inner.querySelector("canvas") || source.style.clipPath) throw Error("late tile after trim")
        media.remember(source)
        const detached=queue.shift()
        pane.remove()
        detached.run()
        if(inner.querySelector("canvas")) throw Error("late tile after detach")
      } finally {
        media.stop()
        pane.remove()
      }
      const card = id => '<style>body,figure{margin:0}img{width:100%;display:block}</style><article class="card"><h1>'+id+
        '</h1><details open><summary>评论 1</summary><figure><img data-media-id="sheet" src="'+url+'"></figure></details>'+
        '<details open><summary>评论 2</summary><section class="child"><table><tr><td><math><mi>x</mi></math></td></tr></table></section></details></article>'
      window.show(card("A"),"A")
      await wait(()=>document.querySelector("iframe")?.contentDocument?.querySelector("canvas"))
      const frame=document.querySelector("iframe"), doc=frame.contentDocument
      const tiles=()=>[...doc.querySelectorAll("canvas")]
      const pixels=()=>tiles().reduce((sum,t)=>sum+t.width*t.height,0)
      const first=pixels(), scroll=doc.querySelector("[data-preview-scroll]")
      if (scroll.scrollHeight < doc.querySelector("article").offsetHeight) throw Error("tile preceded scroll range")
      // Allow an idle thumbnail before starting the gesture/close sequence.
      // A user who immediately closes the comment should not pay this cost.
      await new Promise(r=>setTimeout(r,450))
      const sample=()=>tiles()[0]?.getContext("2d").getImageData(10,10,1,1).data
      if(sample()[0]!==255)throw Error("wrong first tile")
      scroll.scrollTop=scroll.scrollHeight
      await wait(()=>sample()?.[2]===128)
      const last=pixels()
      doc.querySelector("summary").click()
      await wait(()=>tiles().length===0)
      if (!doc.querySelector(".child table math mi").getBoundingClientRect().height) throw Error("hidden sibling")
      doc.querySelector("summary").click()
      await wait(()=>tiles().length)
      const tile=tiles()[0]
      const ctrl=doc.defaultView.__mnCardPreview
      await wait(()=>doc.images[0].style.clipPath)
      ctrl.setScale(2)
      if (doc.images[0].style.clipPath || tiles().some(t=>!t.hidden)) throw Error("zoom stretched the old tiles")
      await wait(()=>tiles().length===0)
      ctrl.setScale(1)
      await wait(()=>doc.images[0].style.clipPath)
      await new Promise(r=>setTimeout(r,250))
      const liveUrls = new Set()
      const create=URL.createObjectURL.bind(URL), revoke=URL.revokeObjectURL.bind(URL)
      URL.createObjectURL=blob=>{const url=create(blob);liveUrls.add(url);return url}
      URL.revokeObjectURL=url=>{liveUrls.delete(url);revoke(url)}
      let thumb=false
      new MutationObserver(entries=>{
        if(entries.some(e=>e.target.hasAttribute("data-low")||e.oldValue===""))thumb=true
      }).observe(doc.body,{attributes:true,attributeFilter:["data-low"],attributeOldValue:true,subtree:true})
      window.show(card("B"),"B")
      await wait(()=>doc.querySelector("h1")?.textContent==="B" && doc.images[0]?.naturalWidth===900)
      await wait(()=>tiles().length)
      if (!thumb || liveUrls.size) throw Error("missing or retained long thumbnail")
      const live=tiles()[0]
      window.dispatchEvent(new Event("memorypressure"))
      if (live.width || tiles().length || doc.images[0].style.opacity==="0") throw Error("trim lost original")
      const authored=card("fixed").replace("<img ",'<img width="150" style="width:150px" ')
      window.show(authored,"fixed")
      await wait(()=>doc.querySelector("h1")?.textContent==="fixed" && doc.images[0]?.naturalWidth===900)
      await new Promise(r=>setTimeout(r,220))
      if (tiles().length || doc.images[0].clientWidth!==150) throw Error("authored width changed")
      // Use a ratio that changes after rounding the cached thumbnail.
      c.width=901;c.height=1301
      const photo=c.toDataURL()
      const coords=new Uint8Array(new Float32Array([1,10,1,100,10,1]).buffer)
      const path=[24,2,32,5,40,0,50,0,58,24,...coords]
      const ink=btoa(String.fromCharCode(119,114,100,42,path.length+2,42,path.length,...path))
      const overlay=id=>'<article class="card"><h1>'+id+'</h1><figure class="paint-note"><img data-media-id="overlay" src="'+photo+'"><canvas data-drawing-overlay="true" data-drawing="'+ink+'"></canvas></figure></article>'
      frame.style.height="600px"
      window.show(overlay("C"),"C")
      await wait(()=>doc.querySelector("h1")?.textContent==="C" && doc.querySelector("canvas")?.width>300)
      await new Promise(r=>setTimeout(r,450))
      doc.defaultView.Worker=undefined
      thumb=false
      window.show(overlay("D"),"D")
      await wait(()=>doc.querySelector("h1")?.textContent==="D" && doc.querySelector("canvas")?.width>300)
      const canvas=doc.querySelector("canvas")
      if(!thumb || doc.images[0].naturalWidth!==901 || Math.abs(canvas.height-canvas.width*1301/901)>1)
        throw Error("thumbnail ink geometry "+[thumb,canvas.width,canvas.height,doc.images[0].naturalWidth])
      const reused=frame===document.querySelector("iframe")
      window.show(null)
      await wait(()=>!frame.isConnected)
      return {first,last,thumb,reused,released:tile.width===0 && !liveUrls.size}
    })
    console.log(JSON.stringify({result,errors}))
    assert.deepEqual(errors,[])
    assert.ok(result.reused&&result.thumb&&result.released)
    assert.ok(result.first<=3145728&&result.last<=3145728)
  } finally { await browser.close() }
})().catch(e=>{console.error(e);process.exitCode=1})
