import { webkit } from "@playwright/test"
import assert from "node:assert/strict"
import {resolve} from "node:path"

const browser = await webkit.launch()
try {
  const page = await browser.newPage({viewport:{width:960,height:720}})
  const baseline = process.argv.includes("--baseline")
  for (const height of [3000, 150]) {
    await page.setContent(`<iframe class="cardFrame" style="width:800px;height:600px" srcdoc="<article class=card style='height:${height}px'>original</article>"></iframe>`)
    const frame = page.frames()[1]
    await frame.waitForSelector("article")
    await frame.addScriptTag({path:resolve("web-dist/preview-runtime.js")})
    await frame.waitForFunction(()=>window.__mnCardPreview)
    await page.mouse.move(310,210)
    await page.waitForTimeout(150)
    await frame.evaluate(()=>{
      window.stats = { changes:0, frames:[], wheels:0, blocked:0 }
      const card = document.querySelector("article")
      new MutationObserver(entries => { stats.changes += entries.length }).observe(card,{attributes:true,attributeFilter:["style"]})
      window.addEventListener("wheel", e=> { stats.wheels++; if (e.defaultPrevented) stats.blocked++ })
      let last = performance.now()
      function tick(now){stats.frames.push(now-last);last=now;requestAnimationFrame(tick)}
      requestAnimationFrame(tick)
    })
    const state = () => frame.evaluate(()=>{
      const scroll = document.querySelector("[data-preview-scroll]") || document.body
      const box = document.querySelector("article").getBoundingClientRect()
      return { scale:window.__mnCardPreview.getScale(), y:scroll.scrollTop, body:document.body.scrollTop,
        top:box.top, left:box.left, changes:stats.changes, blocked:stats.blocked,wheels:stats.wheels,
        p95:stats.frames.slice().sort((a,b)=>a-b)[Math.floor(.95*stats.frames.length)] }
    })
    for (let i=0;i<30;i++) { await page.mouse.wheel(0,20); await page.waitForTimeout(17) }
    await page.waitForTimeout(150)
    const normal = await state()
    console.log(JSON.stringify({height,normal}))
    if (height>600) assert.ok(normal.y>100)
    if (baseline) continue
    assert.equal(normal.body,0)
    if (height>600) assert.equal(normal.blocked,0)
    else assert.equal(normal.y,0)
    assert.ok(normal.changes<3)
    if (height===3000) {
      // Exercise a real delayed Panzoom init and an image-sized expansion
      // before the observer, with no artificial wait before the first wheel.
      await frame.evaluate(async () => {
        const article = document.querySelector("article")
        for (let i=0;i<150;i++) {
          window.__mnCardPreview.destroy()
          article.style.height = (i%2 ? 150 : 601)+"px"
          window.__mnMountCardPreview()
          article.style.height = "3000px"
          article.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,deltaY:70}))
          await new Promise(r=>setTimeout(r,0))
          const y=document.querySelector("[data-preview-scroll]").scrollTop
          if (y!==70) throw Error("initial wheel "+i+" offset "+y)
        }
      })
      console.log("PASS 150 initial wheels")
    }
    // Compare a burst with individual frames, including a reversal away
    // from the scale limit and different pointer anchors.
    const zoomPath = async spaced => {
      await frame.evaluate(() => window.__mnCardPreview.resetContent())
      await page.waitForTimeout(60)
      await frame.evaluate(async spaced => {
        const target = document.querySelector("article")
        for (const [clientX,clientY,deltaY] of [[260,170,-120],[380,250,-120],[140,350,-120],
          [310,220,-120],[205,290,-120],[440,400,80],[300,210,50]]) {
          target.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,ctrlKey:true,clientX,clientY,deltaY}))
          if (spaced) await new Promise(resolve => requestAnimationFrame(resolve))
        }
      }, spaced)
      await page.waitForTimeout(80)
      return state()
    }
    const spaced = await zoomPath(true), burst = await zoomPath(false)
    assert.ok(spaced.scale > 1 && spaced.scale < 3)
    for (const key of ["scale","left","top","y"]) {
      assert.ok(Math.abs(spaced[key]-burst[key]) < (key === "scale" ? .00001 : 1.1), JSON.stringify({key,spaced,burst}))
    }
    for (const key of ["Control","Meta"]) {
      await frame.evaluate(()=>window.__mnCardPreview.resetContent())
      await page.waitForTimeout(60)
      await page.keyboard.down(key)
      await page.mouse.wheel(0,-120)
      await page.keyboard.up(key)
      await page.waitForTimeout(120)
      const scaled = await state()
      assert.ok(scaled.scale>1.2)
      if (height>600) assert.ok(Math.abs((200-scaled.top)/scaled.scale-200)<3)
    }
    for (const origin of [page,frame]) {
      for (const reset of ["keyup","blur","visibilitychange","switch","suspend"]) {
        await frame.evaluate(()=>window.__mnCardPreview.resetContent())
        await page.waitForTimeout(50)
        await origin.evaluate(()=>window.dispatchEvent(new KeyboardEvent("keydown",{key:"Control"})))
        const wheel = count=>frame.evaluate(n=>{
          const target=document.querySelector("article")
          for(let i=0;i<n;i++)target.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,clientX:300,clientY:200,deltaY:-20}))
        },count)
        const before = await state()
        await wheel(29)
        await page.waitForTimeout(60)
        const after = await state()
        console.log(JSON.stringify({height,reset,changes:after.changes-before.changes,scale:after.scale}))
        assert.equal(after.scale,3)
        assert.ok(after.changes-before.changes<=1,JSON.stringify({before,after}))
        if(reset==="switch" || reset==="suspend") await frame.evaluate(suspend=>{
          const c=window.__mnCardPreview
          if(suspend)c.suspend()
          document.querySelector("article").textContent="answer"
          c.refreshContent()
          if(!suspend)c.resetContent()
        },reset==="suspend")
        else await origin.evaluate(type=>{
          if(type==="visibilitychange")document.dispatchEvent(new Event(type))
          else window.dispatchEvent(type==="blur"?new Event(type):new KeyboardEvent(type,{key:"Control"}))
        },reset)
        const saved = await state()
        await frame.evaluate(()=>window.dispatchEvent(new WheelEvent("wheel",{cancelable:true,clientX:300,clientY:200,deltaY:100})))
        assert.equal((await state()).scale,saved.scale,reset)
      }
    }
    await frame.evaluate(()=>window.__mnCardPreview.destroy())
    console.log("PASS",height)
  }
}finally{await browser.close()}
