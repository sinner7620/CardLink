import { MN, NodeNote } from "marginnote"
import { createScanBudget } from "./scan-budget"
import type { MbBookNote } from "marginnote"
import { captureDiagnosticError, recordRuntimeState } from "./note-navigation"
import { CardLinkError } from "./errors"
import {
  AnswerLike,
  buildIndex,
  extractAnswer,
  normalizeTitle,
  pathMatchScore,
  rankAnswers
} from "./domain"
import { readSafeNote } from "./safe-note"
import { renderCardHtml, type CardContentOptions } from "./card-html"
import { loadStoredIndex, saveStoredIndex, storedIndexUpdatedAt, StoredAnswerIndexItem } from "./index-store"
import { isInMindMap, nodeIdentifier, readMindMapBranch } from "./mindmap-scope"
import { childMindMapNoteId, MAIN_MINDMAP_SCOPE_ID } from "./mindmap-candidate"
import { clearNotebookShapeCache, notebookNotes } from "./note-tree"
import { IndexScope as MindMapScope, scopeKey } from "./scope-key"
import type { RegexMatchingRules } from "./binding"
import { createRegexKeyExtractor } from "./regex-matching"
import { appendBoundMindMapHandwriting, readBoundMindMapHandwriting } from "./bound-handwriting"
import { loadMatcherSettings } from "./settings"

export interface IndexedAnswer extends AnswerLike {
  noteId: string
  notebookId: string
  pathTitles: string[]
}

const indexes = new Map<string, Map<string, IndexedAnswer[]>>()
const answersByReference = new Map<string, Map<string, IndexedAnswer>>()
const answersByScope = new Map<string, IndexedAnswer[]>()
const regexIndexes = new Map<string, Map<string, IndexedAnswer[]>>()
const indexUpdatedTimes = new Map<string, string>()
const activeRefreshes = new Map<string, object>()

export interface RefreshResult {
  indexedCards: number
  skippedCards: number
  brokenLinks: number
}

function pathTitles(node: NodeNote): string[] {
  try {
    return [...node.ancestorNodes].reverse().map(ancestor => ancestor.title?.trim()).filter(Boolean) as string[]
  } catch {
    return []
  }
}

export function toIndexedAnswer(
  note: MbBookNote,
  notebookId: string
): { answer?: IndexedAnswer; brokenLinks: number } {
  return indexNode(new NodeNote(note, notebookId), notebookId)
}

function indexNode(node: NodeNote, notebookId: string): { answer?: IndexedAnswer; brokenLinks: number } {
  const resolvedNotebookId = String(node.note?.notebookId ?? "").trim()
  if (resolvedNotebookId && resolvedNotebookId !== notebookId) {
    return { brokenLinks: 0 }
  }
  const safe = readSafeNote(node.note, noteId => MN.db.getNoteById(noteId))
  return {
    answer: {
      id: nodeIdentifier(node),
      noteId: String(node.note.noteId),
      notebookId,
      pathTitles: pathTitles(node),
      titles: safe.titles,
      tags: safe.tags,
      comments: safe.comments,
      excerpts: safe.excerpts,
      children: safe.children
    },
    brokenLinks: safe.brokenLinks
  }
}

export async function refreshIndex(scope: string | MindMapScope): Promise<RefreshResult> {
  const normalized = typeof scope === "string" ? { notebookId: scope } : scope
  const key = scopeKey(normalized)
  const token = {}
  activeRefreshes.set(key, token)
  try {
    return await rebuildIndex(normalized, key, token)
  } finally {
    if (activeRefreshes.get(key) === token) activeRefreshes.delete(key)
  }
}

async function rebuildIndex({ notebookId, rootNodeId }: MindMapScope, key: string, token: object): Promise<RefreshResult> {
  const refreshStartedAt = Date.now()
  const budget = createScanBudget()
  function checkCurrent() {
    if (activeRefreshes.get(key) !== token) throw new Error("刷新已取消")
  }
  // 形态探测缓存可能在学习集未同步完整时写入错误结果且永不自纠（note-tree.ts），
  // 重建索引是整体纠正的唯一时机，必须先失效再重新探测。
  clearNotebookShapeCache()
  const notebook = MN.db.getNotebookById(notebookId)
  if (!notebook) throw new CardLinkError("bindingNotebookMissing")

  const byId = new Map<string, IndexedAnswer>()
  let skippedCards = 0
  let brokenLinks = 0
  // notebookNotes normalizes the root-only/flat semantics divergence between
  // the official docs and older builds (see note-tree.ts).
  const notes = readMindMapBranch(notebookId, rootNodeId) ?? notebookNotes(notebook)
  // 只有主脑图需要排除所有子脑图根。具体分支及整个学习集不需要这个预扫描。
  const childMapIds = new Set<string>()
  if (rootNodeId === MAIN_MINDMAP_SCOPE_ID) {
    for (const note of notes) {
      const pause = budget()
      if (pause) { await pause; checkCurrent() }
      const id = childMindMapNoteId(note)
      if (id) childMapIds.add(id)
    }
  }
  for (let index = 0; index < notes.length; index++) {
    const pause = budget()
    if (pause) { await pause; checkCurrent() }
    const note = notes[index]
    if (!note) {
      skippedCards++
      continue
    }
    try {
      const node = new NodeNote(note, notebookId)
      if (!isInMindMap(node, rootNodeId, childMapIds)) continue
      const result = indexNode(node, notebookId)
      brokenLinks += result.brokenLinks
      if (!result.answer) continue
      if (!byId.has(result.answer.id)) byId.set(result.answer.id, result.answer)
    } catch (error) {
      skippedCards++
      captureDiagnosticError(error, "答案匹配")
    }
  }
  const pause = budget()
  if (pause) await pause
  checkCurrent()
  const answers = [...byId.values()]
  rememberAnswers(key, answers)
  saveStoredIndex(key, answers.map(toStoredAnswer))
  indexUpdatedTimes.set(key, new Date().toISOString())
  recordRuntimeState("答案匹配", "refreshIndex 完成", `durationMs=${Date.now() - refreshStartedAt} indexedCards=${answers.length} skippedCards=${skippedCards} brokenLinks=${brokenLinks}`)
  return { indexedCards: answers.length, skippedCards, brokenLinks }
}

function shortened(value: string): string {
  return value.slice(0, 240)
}

function toStoredAnswer(answer: IndexedAnswer): StoredAnswerIndexItem {
  return {
    id: answer.id,
    noteId: answer.noteId,
    notebookId: answer.notebookId,
    pathTitles: answer.pathTitles,
    titles: answer.titles,
    tags: answer.tags,
    comments: answer.comments.slice(0, 1).map(shortened),
    excerpts: answer.excerpts.slice(0, 1).map(shortened),
    children: answer.children.slice(0, 1).map(child => ({
      title: shortened(child.title),
      text: shortened(child.text)
    }))
  }
}

function restoreIndex(key: string): boolean {
  const stored = loadStoredIndex(key)
  // 空数组同样是“已建立”的索引：表示该范围 0 张卡，而非尚未建立。
  if (!stored) return false
  rememberAnswers(key, stored as IndexedAnswer[])
  const updatedAt = storedIndexUpdatedAt(key)
  if (updatedAt) indexUpdatedTimes.set(key, updatedAt)
  return true
}

export function answerIndexUpdatedAt(scope: string | MindMapScope): string | undefined {
  const key = scopeKey(scope)
  return indexUpdatedTimes.get(key) ?? storedIndexUpdatedAt(key)
}

function rememberAnswers(key: string, answers: IndexedAnswer[]): void {
  indexes.set(key, buildIndex(answers))
  answersByScope.set(key, answers)
  for (const cacheKey of [...regexIndexes.keys()]) {
    if (cacheKey.startsWith(`${key}\u0000`)) regexIndexes.delete(cacheKey)
  }
  const references = new Map<string, IndexedAnswer>()
  for (const answer of answers) {
    if (answer.id) references.set(answer.id, answer)
    if (answer.noteId) references.set(answer.noteId, answer)
  }
  answersByReference.set(key, references)
}

export function clearIndex(scope?: string | MindMapScope): void {
  if (scope) {
    const key = scopeKey(scope)
    activeRefreshes.delete(key)
    indexes.delete(key)
    answersByReference.delete(key)
    answersByScope.delete(key)
    indexUpdatedTimes.delete(key)
    for (const cacheKey of [...regexIndexes.keys()]) {
      if (cacheKey.startsWith(`${key}\u0000`)) regexIndexes.delete(cacheKey)
    }
  } else {
    activeRefreshes.clear()
    indexes.clear()
    answersByReference.clear()
    answersByScope.clear()
    indexUpdatedTimes.clear()
    regexIndexes.clear()
  }
}

export function findAnswerByReference(
  scope: string | MindMapScope,
  ...references: Array<string | undefined>
): IndexedAnswer | undefined {
  const key = scopeKey(scope)
  if (!answersByReference.has(key) && !restoreIndex(key)) {
    throw new CardLinkError("indexNotReady")
  }
  const lookup = answersByReference.get(key)
  for (const reference of references) {
    if (reference && lookup?.has(reference)) return lookup.get(reference)
  }
  return undefined
}

/** Only identities of the answer cards themselves. LinkNote targets are not
 * answer identities: in real answer sets they commonly point back to questions.
 */
export function answerReferenceIds(scope: string | MindMapScope): Set<string> {
  const key = scopeKey(scope)
  if (!answersByScope.has(key) && !restoreIndex(key)) {
    throw new CardLinkError("indexNotReady")
  }
  const references = new Set<string>()
  for (const answer of answersByScope.get(key) ?? []) {
    if (answer.id) references.add(answer.id)
    if (answer.noteId) references.add(answer.noteId)
  }
  return references
}

export function findAnswers(
  scope: string | MindMapScope,
  questionTitles: string | string[],
  questionPath: string[] = []
): IndexedAnswer[] {
  const key = scopeKey(scope)
  if (!indexes.has(key) && !restoreIndex(key)) {
    throw new CardLinkError("indexNotReady")
  }
  const index = indexes.get(key)
  const matchesById = new Map<string, IndexedAnswer>()
  const titles = Array.isArray(questionTitles) ? questionTitles : [questionTitles]
  for (const title of titles) {
    for (const answer of index?.get(normalizeTitle(title)) ?? []) {
      matchesById.set(answer.id, answer)
    }
  }
  const matches = [...matchesById.values()]
  return rankAnswers(matches).sort(
    (a, b) =>
      pathMatchScore(questionPath, b.pathTitles) - pathMatchScore(questionPath, a.pathTitles)
  )
}

export function findAnswersByRegex(
  scope: string | MindMapScope,
  questionTitles: string | string[],
  rules: RegexMatchingRules
): IndexedAnswer[] {
  const key = scopeKey(scope)
  if (!answersByScope.has(key) && !restoreIndex(key)) {
    throw new CardLinkError("indexNotReady")
  }
  const questionExtractor = createRegexKeyExtractor(rules.questionPattern, "题目规则")
  const answerExtractor = createRegexKeyExtractor(rules.answerPattern, "答案规则")
  const regexCacheKey = `${key}\u0000${rules.answerPattern}`
  let answerIndex = regexIndexes.get(regexCacheKey)
  if (!answerIndex) {
    answerIndex = new Map<string, IndexedAnswer[]>()
    for (const answer of answersByScope.get(key) ?? []) {
      const keys = new Set(answer.titles.map(answerExtractor).filter(Boolean) as string[])
      for (const answerKey of keys) {
        answerIndex.set(answerKey, [...(answerIndex.get(answerKey) ?? []), answer])
      }
    }
    regexIndexes.set(regexCacheKey, answerIndex)
  }
  const titles = Array.isArray(questionTitles) ? questionTitles : [questionTitles]
  const questionKeys = new Set(titles.map(questionExtractor).filter(Boolean) as string[])
  const matches = new Map<string, IndexedAnswer>()
  for (const questionKey of questionKeys) {
    for (const answer of answerIndex.get(questionKey) ?? []) matches.set(answer.id, answer)
  }
  return rankAnswers([...matches.values()])
}

export function answerText(answer: IndexedAnswer): string {
  return extractAnswer(answer)
}

export function answerCardHtml(
  answer: IndexedAnswer,
  questionTitle: string,
  resolveNote: (noteId: string) => MbBookNote | undefined = noteId => MN.db.getNoteById(noteId),
  includeBoundHandwriting = false,
  includeRuntime = true,
  contentOptions: CardContentOptions = {}
): string {
  const note = resolveNote(answer.noteId)
  if (!note) throw new CardLinkError("answerNoteMissing")
  const html = renderCardHtml(
    note,
    questionTitle,
    resolveNote,
    hash => {
      try {
        const base64 = MN.db.getMediaByHash(hash)?.base64Encoding()
        return base64 ? String(base64) : undefined
      } catch {
        return undefined
      }
    },
    hash => {
      try {
        // Keep the original NSKeyedArchive intact. iPad's add-on bridge does not
        // reliably expose NSKeyedUnarchiver, so the answer WebView unwraps it itself.
        const base64 = MN.db.getMediaByHash(hash)?.base64Encoding()
        return base64 ? String(base64) : undefined
      } catch {
        return undefined
      }
    },
    includeRuntime && loadMatcherSettings().autoCollapseComments,
    true,
    includeRuntime,
    contentOptions
  )
  return includeBoundHandwriting && contentOptions.handwriting !== false
    ? appendBoundMindMapHandwriting(
      html,
      readBoundMindMapHandwriting(answer.notebookId, answer.noteId),
      includeRuntime
    )
    : html
}
