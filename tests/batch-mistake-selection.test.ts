import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"
import { transpileModule } from "typescript"

function templatePicker(owner: object, prompt: () => void) {
  const scope: any = {
    exports: {}, self: owner,
    __MNAM_SCENE_WORKBENCH_GLOBAL__: {
      ensureReady: (target: object) => target === owner, enabled: () => true, sceneToken: () => 'current',
      openReviewAnnotation: () => ({ reasons: [{ key: 'custom', label: '漏项' }, { key: 'reading', label: '漏看条件' }] })
    },
    require: () => ({ select: async (rows: string[]) => {
      assert.deepEqual([...rows], ['漏项', '漏看条件', '跳过错因并保存'])
      prompt()
      return { index: 1 }
    } })
  }
  runInNewContext(transpileModule(readFileSync('src/error-reasons.ts', 'utf8'), { compilerOptions: { module: 1, target: 7 } }).outputText, scope)
  return scope.exports.chooseErrorReason
}

function markingHarness(cards: any[]) {
  const source = readFileSync("src/plugin.ts", "utf8")
  const start = source.indexOf("async function markSelectedQuestions(")
  const end = source.indexOf("export function onMistakeToolbarPress", start)
  let submit!: (feedback: any) => Promise<void>
  const writes: any[] = []
  let notified = false, reasonPrompts = 0
  const scope: any = {
    self: {answerToolbar:{},cardLinkSideBook:'book',answerToolbarNoteId:cards[0].id},
    MN:{db:{getNotebookById:()=>({}),getNoteById:(id:string)=>cards.find(c=>c.id===id)}},
    NodeNote:class { constructor(note:any){return note} }, notebookContainsNote:()=>true,
    loadMatcherSettings:()=>({}),sceneErrorReasons:async()=>[],
    showCardMistakePanel:async (...args:any[])=>{submit=args[5]},
    hideAnswerToolbar() {}, currentNotebookId: () => "book", selectedQuestions: () => cards,
    mistakeRecordForSourceQuestion: () => undefined,
    chooseMistakeLevel: async () => 1,
    chooseErrorReason: templatePicker({}, () => { reasonPrompts++ }),
    async markQuestionsAsMistakes(selected: any[], notebookId: string, level: number, reason: any, preserveReason = false) {
      writes.push({ selected, notebookId, level, reason, preserveReason })
      return { added: selected.length, updated: 0, failed: 0 }
    },
    async markQuestionAsMistake(question: any, notebookId: string, level: number, reason: any, preserveReason = false) {
      writes.push({ selected: [question], notebookId, level, reason, preserveReason })
      return { id: "record" }
    },
    notifyWorkbenchDataChanged() { notified = true }, showHUD() {},
    captureDiagnosticError(error: unknown) { throw error }
  }
  runInNewContext(transpileModule(source.slice(start, end), {compilerOptions:{target:7}}).outputText, scope)
  return { async mark(level?:number) {
    if(level===undefined) return scope.markSelectedQuestions()
    scope.openSideFeedback()
    await submit({level})
  }, writes, get notified() { return notified }, get reasonPrompts() { return reasonPrompts } }
}

const cards = [
  { id: "question", note: {noteId:"question"}, root: "questions", color: 1 },
  { id: "child-answer", note: {noteId:"child-answer"}, root: "questions", parent: "question", color: 2 },
  { id: "indexed-answer", note: {noteId:"indexed-answer"}, root: "answers", color: 3 }
]

test("侧边批量等级快捷反馈保留所有选卡，只保存等级且不弹错因", async () => {
  const h = markingHarness(cards)
  await h.mark(1)
  assert.deepEqual([...h.writes[0].selected], cards)
  assert.equal(h.writes[0].notebookId, "book")
  assert.equal(h.writes[0].level, 1)
  assert.equal(h.writes[0].reason, undefined)
  assert.equal(h.writes[0].preserveReason, true)
  assert.equal(h.reasonPrompts, 0)
  assert.equal(h.notified, true)
})

test("侧边单卡三级快捷反馈不弹错因，保留已有错因", async () => {
  for (const level of [0, 1, 2]) {
    const h = markingHarness([cards[0]])
    await h.mark(level)
    assert.equal(h.writes[0].selected[0], cards[0])
    assert.equal(h.writes[0].level, level)
    assert.equal(h.writes[0].reason, undefined)
    assert.equal(h.writes[0].preserveReason, true)
    assert.equal(h.reasonPrompts, 0)
    assert.equal(h.notified, true)
  }
})

test("普通批量标记仍保留原错因选择，不按脑图、答案身份或颜色过滤", async () => {
  const h = markingHarness(cards)
  await h.mark()
  assert.equal(h.writes[0].selected, cards)
  assert.equal(h.writes[0].level, 1)
  assert.equal(h.writes[0].reason.key, "reading")
  assert.equal(h.writes[0].reason.label, "漏看条件")
  assert.equal(h.writes[0].preserveReason, false)
  assert.equal(h.reasonPrompts, 1)
  assert.equal(h.notified, true)
})

test("详情单项等级侧边反馈不弹错因，固定单题与批量复习保留原入口", async () => {
  const source = readFileSync("src/rails-core.ts", "utf8")
  const start = source.indexOf("  if (['reviewMistake', 'changeMistakeLevel', 'reviewMistakes', 'changeMistakeLevels'].includes(command))")
  const end = source.indexOf('  if (command === "resumeMistakeReview")', start)
  assert.ok(start > 0 && end > start)
  const calls: any[] = []
  const owner = {}
  const scope = {
    owner,
    chooseErrorReason: templatePicker(owner, () => calls.push("reason")),
    changeMistakeLevelById: async (...args: any[]) => { calls.push(["change", ...args]); return { id: args[0] } },
    reviewMistakeById: async (...args: any[]) => { calls.push(["review", ...args]); return { id: args[0] } },
    reviewMistakesByIds: async (...args: any[]) => { calls.push(["batch", ...args]); return { updated: 1 } }
  }
  const compiled = transpileModule(`const run = async (command: string, payload: any) => {${source.slice(start, end)}}`, { compilerOptions: { target: 7 } }).outputText
  const run = runInNewContext(`${compiled}\nrun`, scope)
  await run("changeMistakeLevel", { recordId: "r", level: 0 })
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], "change")
  assert.equal(calls[0][1], "r")
  assert.equal(calls[0][2], 0)
  assert.equal(calls[0][3], undefined)
  assert.equal(calls[0][4], true)
  calls.length = 0
  await run("reviewMistake", { recordId: "r", level: 1 })
  assert.equal(calls[0], "reason")
  assert.equal(calls[1][0], "review")
  assert.equal(calls[1][3].key, "reading")
  calls.length = 0
  await run("reviewMistakes", { recordIds: ["r"], level: 1 })
  assert.equal(calls[0], "reason")
  assert.equal(calls[1][0], "batch")
  assert.equal(calls[1][3].label, "漏看条件")
})
