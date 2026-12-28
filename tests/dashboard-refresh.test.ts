import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"

const source = readFileSync("web/src/main.jsx", "utf8")
const createPageMerger = runInNewContext(`(${source.slice(source.indexOf("function createPageMerger"), source.indexOf("function waitForPaint"))})`)

function harness(autoPages = 0, elapsed = 0) {
  const fn = source.match(/async function performLoad\(quiet = false\) \{[\s\S]*?\n  \}/)?.[0]
  assert.ok(fn)
  const records = Array.from({ length: 100 }, (_, i) => ({ recordId: String(i) }))
  const state = {
    data: { mistakes: { records, recordsComplete: true } } as any,
    paints: 0, pages: 0, publishedSizes: [] as number[], error: "", streamLoading: false
  }
  const sidebar = { scrollTop: 4000, isConnected: true }
  let resolvePage!: (value: any) => void
  let rejectPage!: (error: Error) => void
  let pageStarted!: () => void
  const waitingForPage = new Promise<void>(resolve => { pageStarted = resolve })
  const page = new Promise((resolve, reject) => { resolvePage = resolve; rejectPage = reject })
  const load = runInNewContext(`(${fn})`, {
    loadSeqRef: { current: 0 }, selectedIdRef: { current: "" }, detailSeqRef: { current: 0 },
    document: { querySelector: (selector: string) => selector === ".mistakeSidebar" ? sidebar : null },
    requestAnimationFrame: (callback: () => void) => callback(),
    setData(value: any) {
      state.data = value
      state.publishedSizes.push(value.mistakes.records.length)
      // 模拟滚动容器因列表缩短而被浏览器钳制。
      sidebar.scrollTop = Math.min(sidebar.scrollTop, Math.max(0, value.mistakes.records.length * 72 - 600))
    },
    setError: (value: string) => { state.error = value },
    setBusy() {}, setSelectedId() {}, setDetail() {},
    setStreamLoading: (value: boolean) => { state.streamLoading = value },
    readLegacyFavoriteTitles: () => [], saveDashboardShellCache() {},
    waitForPaint: async () => { state.paints++ },
    Date: { now: () => state.pages * elapsed },
    createPageMerger, refreshContentSearch() {},
    MNBridge: { send: async (command: string) => {
      if (command === "dashboard") return { mistakes: {
        records: records.slice(0, 25), recordsComplete: false, nextOffset: 25, transferId: "refresh"
      } }
      assert.equal(command, "mistakesPage")
      state.pages++
      if (autoPages) return {
        transferId: "refresh", recordsComplete: state.pages === autoPages,
        records: [records[24 + state.pages]], nextOffset: 25 + state.pages
      }
      pageStarted()
      return page
    } }
  })
  return { state, sidebar, load, waitingForPage, finish: () => resolvePage({ transferId: "refresh", recordsComplete: true, records: records.slice(25) }), fail: rejectPage }
}

test("失效详情触发的后台刷新收齐分页后才更新列表，保留滚动位置", async () => {
  const h = harness()
  const loading = h.load(true)
  await h.waitingForPage
  assert.equal(h.state.data.mistakes.records.length, 100)
  assert.equal(h.sidebar.scrollTop, 4000)
  h.sidebar.scrollTop = 4200 // 等待期间用户继续滚动，不应被旧位置覆盖。
  h.finish()
  await loading
  assert.deepEqual(h.state.publishedSizes, [100])
  assert.equal(h.sidebar.scrollTop, 4200)
})

test("后台分页失败保留完整列表和位置，并撤下加载状态", async () => {
  const h = harness()
  const loading = h.load(true)
  await h.waitingForPage
  h.fail(new Error("分页失败"))
  await loading
  assert.equal(h.state.data.mistakes.records.length, 100)
  assert.equal(h.sidebar.scrollTop, 4000)
  assert.deepEqual(h.state.publishedSizes, [])
  assert.equal(h.state.streamLoading, false)
})

test("显式刷新仍逐页显示并恢复外层侧栏的滚动位置", async () => {
  const h = harness()
  const loading = h.load(false)
  await h.waitingForPage
  assert.equal(h.state.data.mistakes.records.length, 25)
  assert.ok(h.sidebar.scrollTop < 4000)
  h.finish()
  await loading
  assert.deepEqual(h.state.publishedSizes, [25, 100])
  assert.equal(h.sidebar.scrollTop, 4000)
})

test("精简分页保留首屏汇总、去重和快照隔离，完结时清除游标", () => {
  for (const quiet of [true, false]) {
    const first = { mistakes: { transferId: "a", records: [{ recordId: "1" }], nextOffset: 1, categories: ["数学"] } }
    const merge = createPageMerger(first, quiet)
    const second = merge(first, { transferId: "a", records: [{ recordId: "1" }, { recordId: "2" }], recordsComplete: false, nextOffset: 3 })
    const last = merge(second, { transferId: "a", records: [{ recordId: "3" }], recordsComplete: true })
    assert.equal(first.mistakes.records.length, 1)
    if (!quiet) assert.equal(second.mistakes.records.length, 2)
    assert.equal(last.mistakes.categories, first.mistakes.categories)
    assert.deepEqual(Array.from(last.mistakes.records, (r: any) => r.recordId), ["1", "2", "3"])
    assert.equal(last.mistakes.nextOffset, undefined)
  }
})

test("拒绝串页和无进展的续传，防止重复请求", () => {
  const first = { mistakes: { transferId: "a", records: [], nextOffset: 25 } }
  const merge = createPageMerger(first, true)
  const page = { transferId: "a", records: [{ recordId: "2" }], recordsComplete: false, nextOffset: 25 }
  assert.throws(() => merge(first, page), /分页响应异常/)
  assert.throws(() => merge(first, { ...page, transferId: "b", nextOffset: 50 }), /分页响应异常/)
})

test("后台快速分页定期让出绘制机会，慢页逐次让出，前台仍逐页更新", async () => {
  const fast = harness(9)
  await fast.load(true)
  assert.deepEqual(fast.state.publishedSizes, [34])
  assert.equal(fast.state.paints, 3)
  const slow = harness(9, 6)
  await slow.load(true)
  assert.deepEqual(slow.state.publishedSizes, [34])
  assert.equal(slow.state.paints, 9)
  const foreground = harness(9)
  await foreground.load(false)
  assert.deepEqual(foreground.state.publishedSizes, [25, 26, 27, 28, 29, 30, 31, 32, 33, 34])
  assert.equal(foreground.state.paints, 10)
})

test("批量增量按原生 ID 序和本地日界合并，旧详情不覆盖新评分", () => {
  const patch = runInNewContext(source.slice(source.indexOf("function recordsRevision"), source.indexOf("function createPageMerger")) +
    "\npatchReviewedMistake", { levelNames: [0, 1, 2] })
  const today = new Date()
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate()+1)
  const records = ["a","Z","_","中"].map(recordId => ({ recordId, updatedAt:"2", level:0,
    noteAvailable:true, nextReviewAt:tomorrow.toISOString() }))
  const before = { mistakes: { records } }
  const patches = [
    { recordId:"a", level:2, updatedAt:"3", nextReviewAt:new Date(+tomorrow-1).toISOString() },
    { recordId:"Z", level:1, updatedAt:"4", nextReviewAt:new Date(0).toISOString() },
    { recordId:"_", level:1, updatedAt:"1" }
  ]
  const next = patch(before, patches).mistakes
  assert.deepEqual([...next.levelCounts], [2,1,1])
  assert.equal(next.dueCount, 2)
  assert.equal(next.todayDueCount, 1)
  assert.equal(next.records[2], records[2])
  assert.equal(records[0].level, 0)
  let hash = 2166136261
  for (const id of records.map(row=>row.recordId).sort()) {
    const value = next.records.find((row:any)=>row.recordId===id)
    for (const c of id+"\u001f"+value.updatedAt+"\u001e") hash = Math.imul(hash ^ c.charCodeAt(0), 16777619)
  }
  assert.equal(next.revision, "4:"+(hash>>>0).toString(36))
})
