// node tests/workbench-delta.mjs <b23.mnaddon> <candidate.mnaddon>
// Exercise packaged app.js with a local fake WebView. No host or notebook access.
import { webkit } from "@playwright/test"
import { execFileSync } from "node:child_process"
import { readFile, writeFile } from "node:fs/promises"
import { pathToFileURL } from "node:url"
import assert from "node:assert/strict"

const browser = await webkit.launch()
try {
  for (const archive of process.argv.slice(2)) {
    const dir = execFileSync(process.execPath, ["tests/build-addon-workbench.mjs", archive, "--internal"], {encoding:"utf8"}).trim()
    const fixture = dir + "/addon-workbench-browser.js"
    const setup = (await readFile(fixture, "utf8")).split("async function testWorkbench")[0]
    await writeFile(fixture, setup
      .replace('length: 436', 'length: Number(location.hash.slice(1))')
      .replace('recordId: String(index)', 'recordId: ["Z", "a", "_", "中"][index] || String(index)')
      .replace('const payload = command === "dashboard"', 'const payload = command === "mistakesRevision" ? { revision: window.revision } : command === "dashboard"') +
      '\nwindow.fixture = { records, calls }')
    for (const size of [100,438,3000]) {
      const page = await browser.newPage({viewport:{width:960,height:740}})
      await page.goto(pathToFileURL(dir+"/index.html").href+"#"+size)
      await page.waitForSelector(".mistakeItem")
      await page.waitForTimeout(500)
      const result = await page.evaluate(async () => {
        const {records,calls} = window.fixture
        const wait = ms => new Promise(resolve=>setTimeout(resolve,ms))
        const ids = records.map(r=>r.recordId).sort()
        const index = new Map(records.map(r=>[r.recordId,r]))
        const times = []
        calls.length = 0
        let bytes = 0
        for(let i=0;i<30;i++){
          const record = records[0]
          record.level = (i+1)%3
          record.updatedAt = new Date(Date.now()+i).toISOString()
          let hash = 2166136261
          for(const id of ids){
            const text = id+"\u001f"+(index.get(id).updatedAt || "")+"\u001e"
            for(let j=0;j<text.length;j++)hash=Math.imul(hash^text.charCodeAt(j),16777619)
          }
          window.revision = ids.length+":"+(hash>>>0).toString(36)
          const patch = JSON.stringify({record})
          bytes += new TextEncoder().encode(patch).length
          const start = performance.now()
          window.__onNativeDataChanged(JSON.parse(patch))
          const visible = () => document.querySelector('.mistakeItem[data-motion-id="Z"] .level'+record.level)
          while(!visible() && performance.now()-start<2000) await new Promise(requestAnimationFrame)
          if(!visible()) throw Error("Grade did not reach corresponding row")
          times.push(performance.now()-start)
        }
        await wait(350)
        const count = name => calls.filter(c=>c===name).length
        const dashboards = count("dashboard"), probes = count("mistakesRevision")
        window.revision = "mismatch"
        window.__onNativeDataChanged({ record:records[0] })
        await wait(500)
        return {dashboards,probes,bytes,p95:times.sort((a,b)=>a-b)[28],fallback:count("dashboard")-dashboards}
      })
      console.log(JSON.stringify({archive,size,...result}))
      if(!archive.includes("-b23.")){
        assert.equal(result.dashboards,0)
        assert.ok(result.probes>=1)
        assert.equal(result.fallback,1)
      }
      await page.close()
    }
  }
} finally { await browser.close() }
