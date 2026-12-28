// Windows, local files only. NODE_PATH must include Playwright with WebKit.
const fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict")
const { webkit } = require("playwright"), { unzipSync } = require("fflate")
const { spawn } = require("node:child_process")
const dir = path.resolve("output/detail-profile")
fs.mkdirSync(dir,{recursive:true})
const sleep = ms => new Promise(r=>setTimeout(r,ms))
const versions = process.argv.slice(2)
if (!versions.length) versions.push("15","16")
const fixture = require("esbuild").buildSync({
  stdin:{ contents:`
import { previewSend } from "./web/src/lib/previewBridge"
import { registerDetail,readDetailPart } from "./src/detail-stream"
const host={}
const card=(title,index,full)=>'<html><head><style>.card{padding:20px}img{width:100%}</style></head><body><article class="card"><h1>'+title+'</h1><img data-preview-image="'+index("photo",true)+'">'+(full?'<details open><summary>评论</summary>comment <a href="#more">link</a><math><mi>x</mi></math></details><details><summary>more</summary><img data-preview-image="'+index("extra",true)+'"></details>':'')+'</article></body></html>'
window.trace=[]
window.mockSend=async(cmd,p={})=>{
 if(cmd==="detailPart"){
   trace.push([p.phase,performance.now(),p.index])
   if(p.phase==="first"){
     const doc=document.querySelector('[title="错题原题"]')?.contentDocument
     const seen=e=>{
       if(e.target.dataset?.previewImage!=="0")return
       doc.removeEventListener("load",seen,true)
       trace.push(["load",performance.now()])
     }
     doc?.addEventListener("load",seen,true)
   }
   const part=await readDetailPart(host,p)
   if(p.phase==="asset" && !p.index && part.done)trace.push(["bytes",performance.now()])
   return part
 }
 if(cmd==="mistakeDetail")trace.push([p.content,performance.now()])
 const d=await previewSend(cmd,p)
 if(cmd!=="mistakeDetail" || p.content!=="question")return d
 const title=d.record.sourceTitle
 d.questionHtml=""
 d.previewPlan={identity:p.recordId,question:true,version:()=>"1",
   media:hash=>pictures[hash==="extra"?2:p.recordId==="questions:q1"?0:1],
   first:index=>card(title,index,false),
   complete:async(active,fallback,index)=>{await new Promise(r=>setTimeout(r,18));return card(title,index,true)}}
 const result=registerDetail(host,p.recordId,d)
 if(result.cached)trace.push(["cached",performance.now()])
 return result
}
`,resolveDir:process.cwd()},define:{"import.meta.env.DEV":"false"},write:false,bundle:true,platform:"browser",format:"iife"
}).outputFiles[0].text
fs.writeFileSync(path.join(dir,"fixture.js"),fixture)
function prepare(version) {
  const folder=path.join(dir,version)
  fs.mkdirSync(folder,{recursive:true})
  const pkg=unzipSync(fs.readFileSync("dist/CardLink-v2.4.9-b"+parseInt(version)+".mnaddon"))
  assert.equal(JSON.parse(Buffer.from(pkg["mnaddon.json"])).version,"2.4.9-b"+parseInt(version))
  for(const name of ["app.css","preview-runtime.js","app.js"]){
    let source=Buffer.from(pkg["web-dist/"+name]).toString()
    if(name==="app.js"){
      const send=/function \w+\(e,t=null\)\{(?=let n=\w+\(\);if\(n\)return n.send\(e,t\);if\(\w+\)return null\(e,t\))/
      assert.ok(send.test(source))
      source=source.replace(send,"$&return window.mockSend(e,t);")
      if(version==="16decode" || version==="16auto"){
        const decode="a.decode&&await a.decode().catch(()=>{}),"
        assert.ok(source.includes(decode))
        source=source.replace(decode,"")
        if(version==="16auto")source=source.replace('a.decoding=`async`,',"")
      }
      if(version==="16timer"){
        const timer="n?new Promise(e=>c.setTimeout(e,0)):void 0"
        assert.ok(source.includes(timer))
        source=source.replace(timer,"void 0")
      }
    }
    fs.writeFileSync(path.join(folder,name),source)
  }
  fs.writeFileSync(path.join(folder,"index.html"),'<meta charset=utf-8><link rel=stylesheet href=app.css><div id=root></div><script>window.__MN_FULL_UI_PREVIEW__=true</script><script src="../images.js"></script><script src="../fixture.js"></script><script src="app.js"></script>')
}
async function monitor(start){
  // Only include the newly launched WebKit family. Keep the PID set fixed.
  const script=`
  Add-Type -Name Meter -Namespace Preview -MemberDefinition '
    [System.Runtime.InteropServices.DllImport("kernel32.dll")]
    public static extern bool QueryProcessCycleTime(System.IntPtr handle, out ulong cycles);'
  $p=@(Get-Process -Name Playwright,WebKitWebProcess,WebKitGPUProcess,WebKitNetworkProcess -ErrorAction SilentlyContinue | Where-Object {([DateTimeOffset]$_.StartTime).ToUnixTimeMilliseconds() -ge ${start}})
  [Console]::WriteLine(($p.Id -join ','))
  while($p.Count -gt 0){
    $cpu=0;$mem=0;$cycles=0;[uint64]$value=0
    foreach($item in $p){
      $item.Refresh()
      if($item.HasExited){exit}
      $cpu+=$item.TotalProcessorTime.Ticks
      $mem+=$item.WorkingSet64
      if([Preview.Meter]::QueryProcessCycleTime($item.Handle,[ref]$value)){$cycles+=$value}
    }
    [Console]::WriteLine("$([DateTimeOffset]::Now.ToUnixTimeMilliseconds()),$cpu,$mem,$cycles")
    Start-Sleep -Milliseconds 15
  }`
  const proc=spawn("pwsh",["-NoProfile","-Command",script],{windowsHide:true})
  const samples=[]
  let pids
  proc.stderr.pipe(process.stderr)
  require("node:readline").createInterface({input:proc.stdout}).on("line",line=>{
    const a=line.split(",").map(Number)
    if(!pids)pids=a
    else samples.push([a[0],a[1]/10000,a[2]/1048576,a[3]/1e6])
  })
  for(let i=0;i<100&&samples.length<15;i++)await sleep(50)
  assert.ok(samples.length>=15 && pids.length>=2,"WebKit sampler unavailable")
  return {samples,pids,stop:()=>proc.kill()}
}
function analyze({begin,end,frames,...rest},samples){
  const s=samples.slice(samples.findLastIndex(([t])=>t<=begin), samples.findIndex(([t])=>t>=end)+1)
  assert.ok(s.length>6,"insufficient samples")
  const cpu=s.at(-1)[1]-s[0][1], elapsed=s.at(-1)[0]-s[0][0]
  let peak=0
  for(let i=0;i<s.length;i++){
    const j=s.findIndex(([t])=>t>=s[i][0]+100)
    if(j>=0)peak=Math.max(peak,100*(s[j][1]-s[i][1])/(s[j][0]-s[i][0]))
  }
  const ms=frames.slice().sort((a,b)=>a-b)
  return {...rest,elapsed,cpu,cycles:s.at(-1)[3]-s[0][3],avg:100*cpu/elapsed,peak,mem:Math.max(...s.map(a=>a[2])),
    p95:ms[Math.floor(ms.length*.95)],slow:100*ms.filter(x=>x>24).length/ms.length}
}
async function exercise({coldOnly,probe}){
  const raf=()=>new Promise(resolve=>requestAnimationFrame(resolve))
  const wait=async f=>{const start=performance.now();while(!f()){
    if(performance.now()-start>2400)throw Error(String(f)+JSON.stringify(trace))
    await raf()
  }}
  const until=async t=>{while(performance.now()<t)await raf()}
  const phases={}, q=()=>document.querySelector('[title="错题原题"]')?.contentDocument
  let frames, last
  function tick(t){if(frames&&last)frames.push(t-last);last=t;requestAnimationFrame(tick)}
  requestAnimationFrame(tick)
  async function phase(key,fn){
    await raf()
    const begin=Date.now()
    trace.length=0
    frames=[]
    const values=await fn()
    phases[key]={begin,end:Date.now(),frames,events:trace.slice(),...values}
    frames=null
    await until(performance.now()+180)
  }
  const rows=[...document.querySelectorAll(".mistakeItem")]
  const one=rows.find(r=>r.querySelector("strong").innerText==="1994数一")
  const two=rows.find(r=>r!==one)
  const wheel=(dx,dy)=>{
    const w=q().defaultView
    w.dispatchEvent(new w.WheelEvent("wheel",{deltaX:dx,deltaY:dy,cancelable:true}))
  }
  async function select(row,immediate=false){
    const name=row.querySelector("strong").innerText
    const start=performance.now(), at=trace.length
    row.click()
    await wait(()=>document.querySelector(".detail h2")?.innerText===name)
    const title=performance.now()-start
    await wait(()=>q()?.querySelector("h1")?.innerText===name && q().querySelector("img")?.naturalWidth)
    const image=performance.now()-start
    if(immediate)wheel(0,70)
    const moved=q().body.scrollTop
    await wait(()=>q()?.querySelector("details"))
    const full=performance.now()-start
    await until(start+470)
    const stamp=key=>trace.slice(at).find(a=>a[0]===key)?.[1]-start
    return {title,image,full,moved,load:stamp("load"),kept:q().body.scrollTop,first:stamp("first"),bytes:stamp("bytes"),request:stamp("question")}
  }
  await phase("idle",async()=>{await until(performance.now()+420)})
  await phase("cold",()=>select(one,true))
  if(coldOnly)return phases
  await phase("switch",async()=>({turns:[await select(two),await select(one),await select(two),await select(one)]}))
  // Let the last deferred answer match and OCR settle outside the gesture phases.
  await until(performance.now()+1650)
  const controller=q().defaultView.__mnCardPreview
  await phase("zoom",async()=>{
    for(let i=1;i<=30;i++){await raf();controller.setScale(1+i*.01)}
    await until(performance.now()+160)
    return {scale:controller.getScale()}
  })
  await phase("pan",async()=>{
    const card=q().querySelector("article"),before=card.getBoundingClientRect()
    let max=0
    for(let i=0;i<60;i++){
      await raf()
      const sign=i<30?1:-1
      wheel(3*sign,7*sign)
      if(i===29)max=before.top-card.getBoundingClientRect().top
    }
    await until(performance.now()+160)
    return {max}
  })
  if(probe){
    const card=q().querySelector("article"), surface=card.parentElement
    const activity=q().defaultView.__mnPreviewActivity
    for(let n=0;n<4;n++){
      const modes=probe==="layers"?["normal","cardLayer","imageLayer"]:["normal","fixed","noActivity","noScroll"]
      for(const mode of n%2?modes.reverse():modes){
        card.style.willChange=mode==="cardLayer"?"transform":"auto"
        card.querySelector("img").style.willChange=mode==="imageLayer"?"transform":"auto"
        surface.style.position=mode==="fixed"?"fixed":"sticky"
        q().defaultView.__mnPreviewActivity=mode==="noActivity"?undefined:activity
        q().body.style.overflow=mode==="noScroll"?"visible":"auto"
        controller.setScale(1)
        await until(performance.now()+150)
        controller.setScale(1.3)
        await until(performance.now()+220)
        await phase(mode+n,async()=>{
          const before=card.getBoundingClientRect()
          let delta
          for(let j=0;j<90;j++){
            await raf()
            const sign=j%30<15?1:-1
            wheel(4*sign,8*sign)
            if(j===14)delta=before.top-card.getBoundingClientRect().top
          }
          return {delta}
        })
      }
    }
  }
  return phases
}
async function run(version,round){
  const start=Date.now(), browser=await webkit.launch()
  let sampler
  try{
    const page=await browser.newPage({viewport:{width:1200,height:820}})
    const errors=[]
    page.on("pageerror",e=>errors.push(e.message))
    await page.goto(require("node:url").pathToFileURL(path.join(dir,version,"index.html")).href)
    await page.waitForSelector(".mistakeItem",{timeout:4000}).catch(async e=>{throw Error(errors+" "+(await page.locator("body").innerText()).slice(0,200)+e)})
    sampler=await monitor(start)
    await sleep(1450)
    const phases=await page.evaluate(exercise,{coldOnly:!!process.env.COLD_ONLY,probe:process.env.PROBE_PAN})
    await sleep(100)
    assert.deepEqual(errors,[])
    if(parseInt(version)>=16 && /^\d+$/.test(version)){
      assert.equal(phases.cold.kept,70)
      assert.ok(Number.isFinite(phases.cold.load))
      assert.ok(!phases.cold.events.some(([key,,index])=>key==="asset" && index===1))
    }
    if (phases.zoom) {
      assert.equal(phases.zoom.scale,1.3)
      assert.ok(phases.pan.max>0)
      assert.ok(!phases.zoom.events.length&&!phases.pan.events.length)
    }
    const summary=Object.fromEntries(Object.entries(phases).map(([k,v])=>[k,analyze(v,sampler.samples)]))
    const data={version,round,phases,summary,samples:sampler.samples,pids:sampler.pids}
    fs.writeFileSync(path.join(dir,(process.env.SERIES||"")+version+"-"+round+".json"),JSON.stringify(data))
    console.log(version,round,summary.cold.image,summary.cold.full,...Object.values(summary).map(x=>x.cpu.toFixed(0)))
  }finally{sampler?.stop();await browser.close()}
}
;(async()=>{
  const browser=await webkit.launch()
  try{
    const page=await browser.newPage()
    const images=await page.evaluate(()=>[1,2,3].map(i=>{
      const c=document.createElement("canvas");c.width=2048;c.height=3072
      const ctx=c.getContext("2d");ctx.fillStyle="white";ctx.fillRect(0,0,c.width,c.height)
      ctx.fillStyle="black";ctx.font="30px serif"
      for(let j=0;j<70;j++)ctx.fillText(i+" / "+j+"    ∫  x² dx   +   sin(x)   =   ?",50,j*42+40)
      return c.toDataURL().split(",")[1]
    }))
    fs.writeFileSync(path.join(dir,"images.js"),"window.pictures="+JSON.stringify(images))
  }finally{await browser.close()}
  versions.forEach(prepare)
  for(let i=1;i<=Number(process.env.ROUNDS||6);i++){
    const order = i%2?versions.slice():versions.slice().reverse()
    const offset=Math.floor((i-1)/2)%versions.length
    for(const v of order.slice(offset).concat(order.slice(0,offset)))await run(v,i)
  }
})().catch(e=>{console.error(e);process.exitCode=1})
