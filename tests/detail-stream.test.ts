import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"
import assert from "node:assert/strict"
import test from "node:test"
import { registerDetail, readDetailPart } from "../src/detail-stream"

function fixture() {
  const host = {}
  const open = (id: string, size = 10) => registerDetail(host, id, { previewPlan: {
    identity:id, question:true, version:() => "v1",
    first: () => "<article>excerpt</article>",
    async complete() { return "<article>" + "a".repeat(size) + "</article>" }
  } }).previewId
  const read = (previewId: string, phase = "full") => readDetailPart(host, { previewId, phase })
  return {open, read}
}

test("取消旧任务不会发布迟到的预览，预览标识仅当前宿主可用", async () => {
  const {open, read} = fixture()
  const id = open("one")
  const pending = read(id)
  await read(id, "cancel")
  assert.deepEqual(await pending, {cancelled:true})
  await assert.rejects(fixture().read(id), /过期/)
  assert.notEqual(open("one"), id)
})

test("切题淘汰未完成首段时立即释放媒体，即使取消消息晚到", async () => {
  const host = {}
  let releases = 0
  const open = (identity:string) => registerDetail(host, identity, { previewPlan: {
    identity, question:true, first:() => "<article>first</article>", release:() => releases++
  } }).previewId
  const previewId = open("A")
  await readDetailPart(host,{previewId,phase:"first"})
  open("B")
  assert.equal(releases,1)
  await assert.rejects(readDetailPart(host,{previewId,phase:"cancel"}),/过期/)
  assert.equal(releases,1)
})

test("近期文档同时按数量及字节淘汰，当前大图仍可读取", async () => {
  const {open,read} = fixture()
  const oldest = open("first")
  await read(oldest)
  for (let i=0;i<6;i++) await read(open(String(i)))
  await assert.rejects(read(oldest), /过期/)
  const large = open("large", 9 * 1024 * 1024)
  await read(large)
  assert.equal(open("large"),large)
  open("next")
  await assert.rejects(read(large), /过期/)
})

test("完成文档替换首段后只按留存内容计费，超出单题上限仍释放", async () => {
  const host = {}
  const open = (id: string, size: number) => registerDetail(host, id, { previewPlan: {
    identity:id, question:true, version:() => "unchanged",
    first: () => "<article>" + "首".repeat(640 * 1024) + "</article>",
    async complete() { return "<article>" + "全".repeat(size) + "</article>" }
  } }).previewId
  for (const size of [1024 * 1024, 1600 * 1024]) {
    const key = String(size), previewId = open(key, size)
    for (const phase of ["first", "full", "cancel"]) await readDetailPart(host, {previewId, phase})
    assert.equal(open(key, size) === previewId, size === 1024 * 1024)
  }
})

test("经典桥单独传输 1 MiB 原图只需六块，普通大响应仍按原协议分块", async () => {
  const source = readFileSync("rails-native/WebPanelController.js", "utf8")
  const script = source.slice(source.indexOf("var RESPONSE_CHUNK_LIMIT"),source.indexOf("function handleRequestPart"))
  const respond = runInNewContext(script + "\nsendResponse")
  let result: any
  const view = { evaluateJavaScript(code: string) {
    runInNewContext(code, { window: { __MN_WEB_BRIDGE_RECEIVE_FN__: (text:string) => { result = JSON.parse(text) } } })
  } }
  const image = "data:image/png;base64," + Buffer.alloc(1024 * 1024).toString("base64")
  const html = '<article><img src="' + image + '"></article>'
  respond({}, view, "old", { questionHtml: html }, null)
  assert.equal(result.chunked.total,44)
  const host = {}
  const { previewId } = registerDetail(host,"r",{ previewPlan: {
    question:true, identity:"r", first: () => html
  } })
  await readDetailPart(host,{previewId,phase:"first"})
  let received = "", requests = 0
  while (received.length < image.length) {
    const asset = await readDetailPart(host,{previewId,phase:"asset",index:0,offset:received.length})
    respond({},view,"asset",asset,null,true)
    assert.ok(!result.chunked && result.payload.chunk)
    received += result.payload.chunk
    requests++
  }
  assert.equal(requests,6)
  assert.equal(received,image)
  const published = await readDetailPart(host,{previewId,phase:"asset",index:0},{
    dataUri(value:string) { assert.equal(value,image); return {key:"img",url:"/media/img"} }
  })
  assert.deepEqual(published,{key:"img",url:"/media/img"})
})

test("退出详情清除大图和未完成资源，保留返回时可重新加载的计划", async () => {
  const host = {}
  const image = "data:image/png;base64," + "A".repeat(2 * 1024 * 1024)
  const html = '<article><img src="' + image + '"></article>'
  const { previewId } = registerDetail(host,"r",{previewPlan:{
    identity:"large", question:true, first:()=>html, version:()=>"v1", complete:async()=>html
  }})
  const read = (phase:string) => readDetailPart(host,{previewId,phase,index:0})
  for (const phase of ["first","full"]) {
    await read(phase)
    assert.ok((await read("asset") as any).chunk)
    await read("cancel")
    await assert.rejects(read("asset"), /过期/)
  }
  assert.deepEqual((await read("first") as any).assets,[0])
})

test("按哈希分块只读一次，末块或取消后不再持有原图", async () => {
  let reads = 0
  const host = {}
  const {previewId} = registerDetail(host, "image", { previewPlan: {
    identity: "image", question:true, version:()=>"one",
    media() { reads++; return "A".repeat(300000) },
    first(index: (hash:string,image:boolean)=>number) {
      return `<article><img data-preview-image="${index("photo",true)}"></article>`
    }
  }})
  const read = (phase:string, offset=0):Promise<any> => readDetailPart(host,{previewId,phase,index:0,offset})
  await read("first")
  assert.equal(reads,0)
  const first = await read("asset")
  assert.ok((await read("asset", first.chunk.length)).done)
  assert.equal(reads,1)
  await read("asset")
  assert.equal(reads,2)
  await read("cancel")
  await read("first")
  await read("asset")
  assert.equal(reads,3)
})

test("内存回收只丢弃已离开的题，保留在读题和未完成任务", async () => {
  const {open, read} = fixture()
  const old = open("a")
  await read(old)
  await read(old, "cancel")
  const current = open("b")
  await read(current, "first")
  await read(current, "trim")
  await assert.rejects(read(old), /过期/)
  assert.ok((await read(current)).markup.includes("article"))
})

test("内容版本变化拒绝复用旧文档", async () => {
  const host = {}
  let version = "1"
  const plan = { identity:"same", question:true, version:()=>version,
    complete: async () => "<article>" + version + "</article>" }
  const open = () => registerDetail(host, "a", {previewPlan:plan}).previewId
  const previewId = open()
  await readDetailPart(host,{previewId,phase:"full"})
  assert.equal(open(),previewId)
  version = "2"
  assert.notEqual(open(),previewId)
})

test("进行中的分段任务响应交互暂停、恢复及切题取消", async () => {
  const host = {}
  let paused!: () => boolean, finish!: (s:string) => void
  const {previewId} = registerDetail(host,"q",{previewPlan:{
    identity:"q", question:true, version:()=>"v",
    complete(_active:unknown, _fallback:unknown, _index:unknown, hold:()=>boolean) {
      paused = hold
      return new Promise<string>(resolve => {finish = resolve})
    }
  }})
  const read = (phase:string, value=false) => readDetailPart(host,{previewId,phase,paused:value})
  const pending = read("full")
  await read("hold",true)
  assert.ok(paused())
  await read("hold")
  assert.ok(!paused())
  await read("hold",true)
  await read("cancel")
  assert.ok(!paused())
  finish("<article>late</article>")
  assert.deepEqual(await pending,{cancelled:true})
})
