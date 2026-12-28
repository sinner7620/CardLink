import test from "node:test"
import assert from "node:assert/strict"
import { createReviewDetailCache } from "../web/src/lib/reviewDetailCache.js"

test("复习详情相同请求去重且缓存有界", async () => {
  let calls = 0
  const cache = createReviewDetailCache(async (recordId: string) => {
    calls++
    return { questionHtml: recordId, answers: [{ html: recordId }] }
  }, 2, 1000)
  const [a, duplicate] = await Promise.all([cache.get("a", "1"), cache.get("a", "1")])
  assert.equal(a, duplicate)
  assert.equal(calls, 1)
  await cache.get("b", "1"); await cache.get("c", "1")
  assert.equal(cache.size, 2)
  await cache.get("a", "1")
  assert.equal(calls, 4, "最早的 a 应已被 LRU 淘汰")
})

test("复习详情桥请求最多两个并发", async () => {
  let active = 0, peak = 0
  const releases: Array<() => void> = []
  const cache = createReviewDetailCache(() => new Promise(resolve => {
    active++; peak = Math.max(peak, active)
    releases.push(() => { active--; resolve({ questionHtml: "", answers: [] }) })
  }))
  const jobs = ["a", "b", "c", "d"].map(id => cache.get(id, "1"))
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(peak, 2)
  while (releases.length) { releases.shift()!(); await new Promise(resolve => setTimeout(resolve, 0)) }
  await Promise.all(jobs)
  assert.equal(peak, 2)
})

test("单条复习详情失败会释放并发槽位供后续请求继续", async () => {
  const started: string[] = []
  const cache = createReviewDetailCache(async (recordId: string) => {
    started.push(recordId)
    if (recordId === "a") throw new Error("读取失败")
    return { questionHtml: recordId, answers: [] }
  })
  const results = await Promise.allSettled([
    cache.get("a", "1"),
    cache.get("b", "1"),
    cache.get("c", "1")
  ])
  assert.deepEqual(results.map(result => result.status), ["rejected", "fulfilled", "fulfilled"])
  assert.deepEqual(started.sort(), ["a", "b", "c"])
})

test("取消索引处理留下的缺失状态不缓存，下次打开可重新弹窗和读取答案", async () => {
  let calls = 0
  const cache = createReviewDetailCache(async () => ({ questionHtml: "原题", answers: [], answerStatus: ++calls === 1 ? "index-missing" : "ready" }))
  assert.equal((await cache.get("a", "1")).answerStatus, "index-missing")
  assert.equal(cache.size, 0)
  assert.equal((await cache.get("a", "1")).answerStatus, "ready")
  assert.equal(cache.size, 1)
  await cache.get("a", "1")
  assert.equal(calls, 2)
})

test("离开待复习后跳过排队的旧任务，允许重新请求同题", async () => {
  const calls: string[] = []
  let release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  const cache = createReviewDetailCache(async (id: string) => {
    calls.push(id)
    await hold
    return { questionHtml: id }
  })
  const jobs = ["a", "b", "c", "d"].map(id => cache.get(id, "1"))
  await Promise.resolve()
  cache.clear({ cancelQueued: true })
  release()
  await Promise.all(jobs)
  assert.deepEqual(calls, ["a", "b"])
  assert.equal(cache.size, 0)
  assert.equal((await cache.get("c", "1")).questionHtml, "c")
})

test("批注仅淘汰原题各个版本和引用该卡的答案，保留其他题及字符预算", async () => {
  const reads: string[] = []
  const cache = createReviewDetailCache(async id => {
    reads.push(id)
    return { record: { sourceNoteId: id }, questionHtml: "123", answers: id === "b" ? [{ id: "a", html: "4" }] : [] }
  }, 6, 13)
  await cache.get("a", "old")
  await cache.get("a", "new")
  await cache.get("b", "1")
  const other = await cache.get("a:other", "1")
  assert.deepEqual(cache.invalidate(["a"], "a"), new Set(["a", "b"]))
  assert.equal(cache.size, 1)
  await cache.get("b", "1")
  await cache.get("a", "new")
  await cache.get("a", "old")
  assert.equal(await cache.get("a:other", "1"), other)
  assert.equal(reads.length, 7)
})

test("在途和排队失效不会回填旧批注，其他请求继续共享并发槽", async () => {
  const calls: string[] = []
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const cache = createReviewDetailCache(async id => {
    calls.push(id)
    const snapshot = calls.length
    if (snapshot <= 2) await gate
    return { questionHtml: String(snapshot) }
  })
  const old = cache.get("a", "1"), unaffected = cache.get("b", "1"), queued = cache.get("c", "1")
  await Promise.resolve()
  cache.invalidate(["a", "c"])
  const fresh = cache.get("a", "1")
  assert.equal(cache.get("b", "1"), unaffected)
  release()
  assert.equal(await old, null)
  assert.equal(await queued, null)
  assert.equal((await fresh).questionHtml, "3")
  assert.equal(await cache.get("a", "1"), await fresh)
  assert.deepEqual(calls, ["a", "b", "a"])
})

test("在途读取返回后才发现引用了刚修改的答案时不缓存旧内容", async () => {
  let reads = 0
  const cache = createReviewDetailCache(async () => ({
    answers: [{ id: "changed", html: String(++reads) }]
  }))
  const old = cache.get("other", "v1")
  await Promise.resolve()
  cache.invalidate(["edited"], "changed")
  assert.equal(await old, null)
  assert.equal(cache.size, 0)
  assert.equal((await cache.get("other", "v1")).answers[0].html, "2")
})
