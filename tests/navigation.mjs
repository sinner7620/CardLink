import { checkNavigationState } from "./navigation-state.mjs"
import { webkit } from "@playwright/test"
import { build } from "vite"
import { resolve } from "node:path"
import { mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { pathToFileURL } from "node:url"
const outDir = await mkdtemp(resolve(tmpdir(), "cl-nav-"))
await build({ configFile:"web/vite.config.js", logLevel:"error",
  build:{ outDir, lib:{ entry:resolve("tests/navigation-browser.js") } } })
const file = resolve(outDir, "index.html")
await writeFile(file, '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="app.css"><div id="root"></div><script>window.__MN_FULL_UI_PREVIEW__=true</script><script src="app.js"></script>')
console.error(file)
const browser = await webkit.launch()
try {
for (const size of [1,428,438,3000,-428]) {
  const page = await browser.newPage({viewport:{width:1080,height:800}})
  page.on("pageerror", error=>console.error(error.message))
  if (size < 0) await page.addInitScript(()=>{document.startViewTransition=undefined})
  await page.goto(pathToFileURL(file).href+"#"+Math.abs(size))
  await page.waitForSelector("[data-tab=mistakes]",{timeout:5000})
  const result = await page.evaluate(async size=>{
    const one = selector=>document.querySelector(selector)
    const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms))
    const frame = ()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(performance.now())))
    const click = key=>one('[data-tab="'+key+'"]').click()
    click("mistakes")
    await wait(550)
    const results = []
    for(let round=0;round<5;round++) for(const key of ["review","mistakes"]) {
      const selector = key==="review"?".reviewPage":".mistakeWorkspace"
      const start = performance.now()
      click(key)
      const sync = performance.now()-start
      let last=start,feedback,visible,stable
      const gaps=[]
      do {
        const t=await frame()
        gaps.push(t-last)
        last=t
        if(one("[data-tab].active")?.dataset.tab===key) feedback ??= t-start
        const node=one(selector)
        if(!node) continue
        const animations = document.getAnimations().filter(a=>a.effect?.target===node || a.animationName==="cl-in")
        const enter=animations.find(a=>a.animationName==="cl-in")
        if(document.documentElement.dataset.motionPage && (!enter || enter.currentTime<68)) continue
        if(+getComputedStyle(node).opacity>0) visible ??= t-start
        if(visible && !animations.some(a=>a.playState==="running") && !document.documentElement.dataset.motionPage) stable=t-start
      } while(!stable && last-start<3000)
      const rows=document.querySelectorAll("[data-review-id]").length
      if(!stable || (key==="review" && (size===1 ? rows!==1 : rows<1 || rows>32))) throw Error(JSON.stringify({key,rows,feedback,visible,stable,text:document.body.innerText.slice(0,130)}))
      results.push({key,round,rows,sync,feedback,visible,stable,gaps})
      await wait(85)
    }
    for(let i=0;i<12;i++){click(i%2?"mistakes":"review");await wait(20)}
    await wait(550)
    if(!one(".mistakeWorkspace")) throw Error("rapid")
    return results
  },size)
  console.log(JSON.stringify({size,result}))
  if (size === -428) await checkNavigationState(page)
  await page.close()
}
} finally { await browser.close() }
