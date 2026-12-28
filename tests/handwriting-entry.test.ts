import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"

function entry(available: boolean | undefined, queue = false) {
  const calls: any[] = [], notices: string[] = [], busy: boolean[] = []
  const pending = { current: false }
  const source = readFileSync("web/src/main.jsx", "utf8")
  const handler = source.match(queue ? /async function openQueueHandwriting\(recordId\) \{[\s\S]*?\n  \}/ : /async function openHandwriting\(\) \{[\s\S]*?\n  \}/)?.[0]
  assert.ok(handler)
  const open = runInNewContext(`(${handler})`, {
    detail: { handwritingAvailable: available, record: { recordId: "topic:question" } },
    handwritingAvailable: available,
    showLocateHint: (message: string) => notices.push(message), handwritingPending: pending,
    setHandwritingBusy: (value: boolean) => busy.push(value),
    action: async (...args: any[]) => { calls.push(args) }
  })
  return { open, calls, notices, busy, pending }
}

test("场景状态过期或未返回时，两处手写都向原生核对，连续点击不重复打开", async () => {
  for (const available of [false, undefined]) for (const queue of [false,true]) {
    const e = entry(available, queue)
    await Promise.all([e.open("queue:question"), e.open("queue:question")])
    assert.equal(e.calls.length,1)
    assert.equal(e.calls[0][0],"openMistakeHandwriting")
    assert.equal(e.calls[0][1].recordId,queue ? "queue:question" : "topic:question")
    assert.equal(e.calls[0][2],false)
    assert.deepEqual(e.busy,[true,false])
    assert.equal(e.notices.length,0)
    assert.equal(e.pending.current,false)
  }
})

test("原生按点击时模式与授权决定是否启动，未通过时不打开原题",async()=>{
  const calls:string[]=[]
  let available=false,ready=false
  const scope:any={__MNAM_SCENE_WORKBENCH_GLOBAL__:{
    available:()=>available,
    ensureReady:async()=>{calls.push("connect");return ready},
    openHandwriting:async(_:any,p:any)=>{calls.push(p.recordId);return {editorOpened:true}}
  }}
  runInNewContext(readFileSync("rails-native/WebBridgeCommands.js","utf8"),scope)
  const open=()=>scope.__MNAM_WEB_BRIDGE_GLOBAL__.dispatch({webView:{},addon:{}},"openMistakeHandwriting",{recordId:"q"})
  await assert.rejects(open(),/场景模式/)
  assert.equal(calls.length,0)
  available=true
  await assert.rejects(open(),/授权/)
  ready=true
  assert.equal((await open()).editorOpened,true)
  assert.deepEqual(calls,["connect","connect","q"])
})

test("可用的手写入口发送详情题目身份，结束后解除按钮忙碌状态", async () => {
  const e = entry(true)
  await e.open()
  assert.equal(e.calls[0][0], "openMistakeHandwriting")
  assert.equal(e.calls[0][1].recordId, "topic:question")
  assert.equal(e.calls[0][2], false)
  assert.deepEqual(e.busy, [true, false])
  assert.equal(e.pending.current, false)
  assert.equal(e.notices.length, 0)
})
