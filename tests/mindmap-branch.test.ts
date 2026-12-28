import { before, mock, test } from "node:test"
import assert from "node:assert/strict"

const cards = new Map<string, any>()
let scans = 0
let fullNotes: any[] = []
const snapshots = new Map<string, any[]>()
let onYield: (() => void) | undefined
let onVisit: (() => void) | undefined

class Node {
  constructor(public note: any) { onVisit?.(); if (note.group) this.note = note.group }
  get nodeId() { return this.note.noteId }
  get title() { return this.note.noteTitle || "" }
  get titles() { return [this.title] }
  get childNodes(): Node[] { return Array.from(this.note.childNotes ?? [], (child: any) => new Node(child)) }
  get ancestorNodes(): Node[] {
    const result: Node[] = [], seen = new Set<string>()
    let parent = this.note.parentNote
    while (parent && !seen.has(parent.noteId)) { seen.add(parent.noteId); result.push(new Node(parent)); parent = parent.parentNote }
    return result
  }
}

mock.module("marginnote", { namedExports: {
  NodeNote: Node, delay: async () => { onYield?.() },
  MN: { db: {
    getNoteById: (id: string) => cards.get(id),
    getNotebookById: () => ({ topicId: "nb", get notes() { scans++; return fullNotes } })
  } }
} })
mock.module("../src/note-navigation", { namedExports: { captureDiagnosticError() {}, recordRuntimeState() {} } })
mock.module("../src/index-store", { namedExports: {
  loadStoredIndex: () => undefined, storedIndexUpdatedAt: () => "",
  saveStoredIndex: (key: string, value: any[]) => snapshots.set(key, value)
} })
mock.module("../src/bound-handwriting", { namedExports: { appendBoundMindMapHandwriting: (html: string) => html, readBoundMindMapHandwriting: () => ({ assets: [] }) } })
mock.module("../src/settings", { namedExports: { loadMatcherSettings: () => ({}) } })

let readMindMapBranch: typeof import("../src/mindmap-scope").readMindMapBranch
let collectPairingGroupsForScope: typeof import("../src/ordered-pairing").collectPairingGroupsForScope
let refreshIndex: typeof import("../src/matcher").refreshIndex
let MAIN_MINDMAP_SCOPE_ID: string
before(async () => {
  ;({ readMindMapBranch } = await import("../src/mindmap-scope"))
  ;({ collectPairingGroupsForScope } = await import("../src/ordered-pairing"))
  ;({ refreshIndex } = await import("../src/matcher"))
  ;({ MAIN_MINDMAP_SCOPE_ID } = await import("../src/mindmap-candidate"))
})

function seed() {
  cards.clear(); snapshots.clear(); scans = 0
  const root: any = { noteId: "root", notebookId: "nb", noteTitle: "第一章", childNotes: [] }
  const a: any = { noteId: "a", notebookId: "nb", noteTitle: "题一", childMindMap: root, parentNote: root, childNotes: [] }
  const b: any = { noteId: "b", notebookId: "nb", noteTitle: "题二", childMindMap: root, parentNote: root, childNotes: [] }
  const unrelated: any = { noteId: "other", notebookId: "nb", noteTitle: "无关", childNotes: [] }
  root.childNotes = [a, b]
  fullNotes = [root, a, b, unrelated]
  for (const card of fullNotes) cards.set(card.noteId, card)
  return { root, a, b, unrelated }
}

test("具体脑图只读取目标分支；保持父节点下题目顺序，索引排除其他脑图", async () => {
  seed()
  assert.deepEqual(readMindMapBranch("nb", "root")?.map(note => note.noteId), ["root", "a", "b"])
  const groups = collectPairingGroupsForScope("nb", "root")
  assert.deepEqual(groups.map(group => group.children.map(child => child.noteId)), [["a", "b"]])
  const result = await refreshIndex({ notebookId: "nb", rootNodeId: "root" })
  assert.equal(result.indexedCards, 3)
  assert.equal(result.skippedCards, 0)
  assert.deepEqual([...snapshots.values()][0].map(note => note.noteId), ["root", "a", "b"])
  assert.equal(scans, 0)
})

test("别名根不使用局部快照，回退扫描保持索引和顺序配对结果", async () => {
  const { root, a } = seed()
  const directGroups = collectPairingGroupsForScope("nb", "root")
  await refreshIndex({ notebookId: "nb", rootNodeId: "root" })
  const directIndex = [...snapshots.values()][0]
  cards.set("root", { ...root, group: { noteId: "alias" } })
  assert.equal(readMindMapBranch("nb", "root"), undefined)
  assert.deepEqual(collectPairingGroupsForScope("nb", "root"), directGroups)
  await refreshIndex({ notebookId: "nb", rootNodeId: "root" })
  assert.deepEqual([...snapshots.values()][0], directIndex)
  assert.ok(scans > 0)
  assert.equal(a.parentNote, root)
})

test("主脑图保留完整发现；缺失或跨学习集的根不使用局部分支", () => {
  const { root } = seed()
  assert.equal(readMindMapBranch("nb", MAIN_MINDMAP_SCOPE_ID), undefined)
  assert.equal(readMindMapBranch("nb", "missing"), undefined)
  assert.equal(readMindMapBranch("other-nb", "root"), undefined)
  assert.deepEqual(collectPairingGroupsForScope("nb", MAIN_MINDMAP_SCOPE_ID), [])
  assert.ok(scans > 0)
  delete root.childNotes
  assert.equal(readMindMapBranch("nb", "root"), undefined)
})

test("循环和重复引用不会重复索引；子树读取异常不会返回半份快照", () => {
  const { root, a, b } = seed()
  a.childNotes = [root, b]
  assert.deepEqual(readMindMapBranch("nb", "root")?.map(note => note.noteId), ["root", "a", "b"])
  Object.defineProperty(b, "childNotes", { get() { throw new Error("原生读取失败") } })
  assert.equal(readMindMapBranch("nb", "root"), undefined)
})

test("跳过检查点的跨学习集卡片仍然分片，顺序、断链和主脑图范围保持一致", async t => {
  const { unrelated } = seed()
  const matcher = await import("../src/matcher")
  let visits = 0
  t.mock.method(Date, "now", () => Math.floor(visits / 10))
  const scope = { notebookId: "nb", rootNodeId: MAIN_MINDMAP_SCOPE_ID }
  await refreshIndex(scope)
  assert.deepEqual([...matcher.answerReferenceIds(scope)], [unrelated.noteId])
  fullNotes = Array.from({ length: 121 }, (_, i) => ({
    noteId: "n" + i, notebookId: i % 40 === 39 ? "outside" : "nb", noteTitle: "题" + i,
    comments: i === 0 ? [{ type: "TextNote", text: "marginnote4app://note/gone" }] : []
  }))
  const expected = fullNotes.filter(n => n.notebookId === "nb").map(n => n.noteId)
  let pauses = 0
  onVisit = () => { visits++ }
  onYield = () => { pauses++ }
  try {
    assert.deepEqual(await refreshIndex("nb"), { indexedCards: 118, skippedCards: 0, brokenLinks: 1 })
    assert.equal(pauses, 3)
    assert.deepEqual(snapshots.get("nb")?.map(n => n.noteId), expected)
    assert.deepEqual([...matcher.answerReferenceIds("nb")], expected)
    assert.equal(matcher.findAnswers("nb", "题40")[0]?.noteId, "n40")
    assert.equal(matcher.findAnswerByReference("nb", "n39"), undefined)
  } finally { onVisit = onYield = undefined }
})

test("慢卡先按时间让出，清除范围后未完成的扫描不能重新写回", async t => {
  seed()
  fullNotes = Array.from({ length: 5 }, (_, i) => ({ noteId: "slow" + i, notebookId: "nb" }))
  const matcher = await import("../src/matcher")
  let clock = 0, visits = 0
  t.mock.method(Date, "now", () => clock)
  onVisit = () => { clock += 4; visits++ }
  onYield = () => matcher.clearIndex("nb")
  try {
    await assert.rejects(refreshIndex("nb"), /取消/)
    assert.equal(visits, 2)
    assert.equal(snapshots.has("nb"), false)
    assert.throws(() => matcher.answerReferenceIds("nb"), { code: "indexNotReady" })
  } finally { onVisit = onYield = undefined }
})

test("同一范围新刷新优先，旧请求不能晚到覆盖新索引", async t => {
  seed()
  const matcher = await import("../src/matcher")
  fullNotes = Array.from({ length: 85 }, (_, i) => ({ noteId: "old" + i, notebookId: "nb" }))
  let newer: ReturnType<typeof refreshIndex> | undefined
  let clock = 0
  t.mock.method(Date, "now", () => clock)
  onVisit = () => { clock++ }
  onYield = () => {
    onYield = undefined
    fullNotes = [{ noteId: "new", notebookId: "nb", noteTitle: "新题" }]
    newer = refreshIndex("nb")
  }
  try {
    await assert.rejects(refreshIndex("nb"), /取消/)
    await newer
    assert.deepEqual([...matcher.answerReferenceIds("nb")], ["new"])
    assert.deepEqual(snapshots.get("nb")?.map(n => n.noteId), ["new"])
  } finally { onVisit = onYield = undefined }
})

test("快速批次没有达到时间预算时无需为计数等待定时器", async t => {
  seed()
  fullNotes = Array.from({ length: 100 }, (_, i) => ({ noteId: "fast" + i, notebookId: "nb" }))
  t.mock.method(Date, "now", () => 0)
  let pauses = 0
  onYield = () => { pauses++ }
  try {
    assert.equal((await refreshIndex("nb")).indexedCards, 100)
    assert.equal(pauses, 0)
  } finally { onYield = undefined }
})
