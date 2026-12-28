import { reviewResultHint } from './mistake-domain'
import { collapseCardMistakePanel, closeCardMistakePanel, showCardMistakePanel, onCardMistakeDrag } from './card-mistake-panel'
export { onCardMistakePanelLevel, onCardMistakePanelReason, onCardMistakeExpand, onCardMistakeDrag, onCardMistakePanelOutsideTap } from './card-mistake-panel'
import { saveAttemptAnswerChecked } from './practice-attempts'
import { resetNotebookReasons, sceneErrorReasons, chooseErrorReason } from './error-reasons'
import {
  delay,
  defineEventHandlers,
  defineLifecycleHandlers,
  eventObserverController,
  genNSURL,
  HUDController,
  MN,
  NodeNote,
  popup,
  select,
  showHUD
} from "marginnote"
import { distinctAnswers, excludeAnswerNoteId } from "./domain"
import { notifyWorkbenchDataChanged } from "./workbench-notification"
import { filterMistakeAnswerCards } from "./mistake-selection"
import { preferredAnswer, rememberAnswer } from "./answer-preference"
import { onProcessNewExcerpt } from "./question-clipper"
import { findAnswersForQuestion } from "./answer-lookup"
import {
  cardMistakeAnchor,
  createAnswerToolbar,
  destroyAnswerToolbar,
  hideAnswerToolbar,
  showAnswerToolbar,
  updateMistakeToolbarTitle,
} from "./floating-toolbar"
import {
  answerCardHtml,
  answerIndexUpdatedAt,
  answerText,
  clearIndex,
  findAnswerByReference,
  IndexedAnswer,
  refreshIndex
} from "./matcher"
import {
  answerOnlyBindingScopes,
  bindingKey,
  BindingTarget,
  RegexMatchingRules,
  getBinding,
  getBindingForMode,
  loadBindings,
    normalizeBinding,
    removeBinding,
    removeBindingScope,
    saveBindings,
  setBinding,
  targetForMode
} from "./store"
import { subcardColorHint } from "./binding"
import { validateRegexMatchingRules } from "./regex-matching"
import { loadMatcherSettings, saveMatcherSettings } from "./settings"
import { isCardToolbarEnabled } from "./card-toolbar-state"
export { isCardToolbarEnabled, setCardToolbarEnabled } from "./card-toolbar-state"
import { isInMindMap, mindMapRoot, nodeIdentifier, MAIN_MINDMAP_SCOPE_ID } from "./mindmap-scope"
import { collectChildMindMapNoteIds, mindMapScopeIdForNote } from "./mindmap-candidate"
import { buildOrderedPairingForBinding } from "./ordered-pairing"
import { selectReusableAnswerParent } from "./answer-card-creation"
import {
  closeAnswerCard,
  syncAnswerCandidatesControl,
  onAnswerReviewOutsideTap,
  onAnswerCardPan,
  onAnswerCardResize,
  onAnswerControlPress,
  onAnswerControlRelease,
  refreshAnswerCard,
  showAnswerCard,
  syncAnswerCardWindowControlSide
} from "./answer-card-view"
import { checkForUpdates, installUpdateFromLink, showUpdateStatus, scheduleAutomaticUpdateCheck } from "./updater"
import { scheduleTelemetryReport } from "./telemetry"
import { isMindMapNotebook, notebookContainsNote, notebookNotes } from "./note-tree"
import { chooseNotebook, closeNotebookPicker, onNotebookPickerAction } from "./notebook-picker"
import { completePendingNoteNavigation, focusNoteInFloatMindMap, recordRuntimeState , captureDiagnosticError , maskText } from "./note-navigation"
import { describeError } from "./error-messages"
import { isAnswerIndexError, promptAnswerIndexRecovery, AnswerIndexRecoveryResult } from "./answer-index-recovery"
import { revealPracticeAnswer } from "./same-map-practice"
import { CardLinkError } from "./errors"
import {
  ensureMnutilsEntrance,
  onMnutilsEntranceClick,
  onMnutilsEntranceLongPress,
  onMnutilsEntrancePan,
  onMnutilsQuickMenuDismiss,
  onMnutilsQuickMenuWindowTap,
  onMnutilsQuickMenuOpenPanel,
  onMnutilsQuickMenuFilter,
  onMnutilsQuickMenuSelectAll,
  onMnutilsQuickMenuToggleQuestion,
  onMnutilsQuickMenuToggleBranch,
  onMnutilsQuickMenuStart,
  onMnutilsQuickMenuModePress,
  closeMnutilsQuickMenu,
  removeMnutilsEntrance
} from "./mnutils-entrance"
import {
  chooseMistakeLevel,
  closeMistakeLevelPicker,
  onMistakeLevelPickerAction
} from "./level-picker"
import {
  discardReviewMode,
  onReviewModeWrite,
  onReviewModeExit,
  onReviewModeIndex,
  onReviewModeNext,
  onReviewModePrevious,
  onReviewModeControlPress,
  onReviewModeControlRelease,
  onReviewModeControlHover,
  onReviewModeResult,
  onReviewModeHistory, onReviewModeMark, onReviewModeExpand, onReviewModeBranch, onReviewModeQueuePick, onReviewModeToolbarResult, onReviewModeReason,
  restoreReviewModeToolbar,
  suspendReviewModeToolbar,
  startReviewMode
} from "./review-mode"
import {
  bindMistakeNotebook,
  legacyMistakeTagMigrationCompleted,
  rememberLegacyMistakeTagMigration,
  markQuestionAsMistake,
  markQuestionsAsMistakes,
  mistakeReasonHistoryId,
  supplementMistakeReasonById,
  mistakeAnswerContext,
  mistakeRecordForSourceQuestion,
  openLinkedMistakeOrSource,
  openMistakeDirectory,
  openMistakeRecord,
  openMistakeReviewCenter,
  repairAndOrganizeMistakes,
  scheduleMistakeReviewReminder,
  startMistakeReminderTimer,
  stopMistakeReminderTimer
} from "./mistake-manager"

declare const PopupMenu: {
  currentMenu(): {
    visible?: boolean
    targetWinRect?: { x: number; y: number; width: number; height: number }
  } | undefined
}
import { runCardMenuCommand, type CardMenuCommandId, type CardMenuTarget } from "./card-menu"

const events = ["PopupMenuOnNote", "ClosePopupMenuOnNote", "ProcessNewExcerpt"] as const
export const eventObservers = eventObserverController([...events])
const FORMAL_BETA_CONFLICT_NOTICE_KEY = "marginnote.extension.mn4-answer-matcher.formal-beta-conflict-notice.v1"

async function remindFormalBetaConflict(): Promise<void> {
  // 渠道看构建配置而非版本号：正式项目内 2.3.3-beta.N 版本号也属于正式渠道，
  // 需要继续提醒关闭旧独立 Beta，避免两套插件同时处理同一数据。
  if (__MN_CHANNEL__ !== "stable") return
  try {
    const defaults = NSUserDefaults.standardUserDefaults()
    if (defaults.boolForKey(FORMAL_BETA_CONFLICT_NOTICE_KEY)) return
    await delay(0.6)
    await popup({
      title: "正式版不能与 Beta 版同时启用",
      message:
        "正式版与 Beta 版会访问同一套答案绑定和错题数据。请先在 MarginNote 插件管理中关闭或卸载“CardLink Beta”，然后只保留当前正式版。两版同时启用可能造成重复处理和界面冲突。",
      buttons: ["我已了解"],
      canCancel: false,
      multiLine: true
    })
    defaults.setObjectForKey(true, FORMAL_BETA_CONFLICT_NOTICE_KEY)
    defaults.synchronize()
  } catch (error) {
    captureDiagnosticError(error, "生命周期", "正式版/Beta 共存提醒失败")
  }
}

function currentNotebookId(): string | undefined {
  return MN.currnetNotebookId
}

function notebookTitle(notebookId: string): string {
  return MN.db.getNotebookById(notebookId)?.title?.trim() || "未命名脑图"
}

function selectedQuestions(): NodeNote[] {
  // 面板可能在脑图视图就绪前启动（如冷启动自动恢复后立即刷新桥接）：
  // 此时没有脑图选择，getSelectedNodes 会访问未就绪的 mindmapView.selViewLst
  // 并抛出 JS 异常导致整个 dashboard 失败——按语义返回空选择。
  const selected = MN.notebookController?.mindmapView ? NodeNote.getSelectedNodes() : []
  if (selected.length) return selected
  if (self.lastClickedNote) return [new NodeNote(self.lastClickedNote)]
  const focus = MN.notebookController?.focusNote
  return focus ? [new NodeNote(focus)] : []
}

function selectedQuestion(): NodeNote | undefined {
  return selectedQuestions()[0]
}

function parsePopupWinRect(value: unknown): { x: number; y: number; width: number; height: number } | undefined {
  if (typeof value !== "string") return
  try {
    const values = JSON.parse(`[${value.replace(/[{}]/g, "")}]`) as number[]
    if (values.length !== 4 || values.some(item => !Number.isFinite(item))) return
    return { x: values[0], y: values[1], width: values[2], height: values[3] }
  } catch {
    return
  }
}

function samePopupTarget(
  expected: { x: number; y: number; width: number; height: number } | undefined,
  actual: { x: number; y: number; width: number; height: number } | undefined
): boolean {
  if (!expected || !actual) return false
  const tolerance = 2
  return Math.abs(expected.x - actual.x) <= tolerance &&
    Math.abs(expected.y - actual.y) <= tolerance &&
    Math.abs(expected.width - actual.width) <= tolerance &&
    Math.abs(expected.height - actual.height) <= tolerance
}

function isCurrentNotePopupStillVisible(): boolean {
  try {
    const menu = PopupMenu.currentMenu()
    if (!menu?.visible) return false

    const expectedTarget = self.answerToolbarTargetRect as
      | { x: number; y: number; width: number; height: number }
      | undefined
    if (samePopupTarget(expectedTarget, menu.targetWinRect)) return true

    // targetWinRect should normally identify the current note popup. The
    // focus-note fallback covers MarginNote builds where that rect is briefly
    // unavailable while the new popup is being installed.
    const focus = MN.notebookController?.visibleFocusNote ?? MN.notebookController?.focusNote
    const focusNoteId = focus?.noteId
    return Boolean(focusNoteId && self.answerToolbarNoteId && focusNoteId === self.answerToolbarNoteId)
  } catch {
    return false
  }
}

interface MindMapCandidate extends BindingTarget {
  title: string
}

function mindMapTitle(node: NodeNote): string {
  return node.title?.trim() || "未命名脑图"
}

function childMapIdsForNotebook(notebookId: string): string[] {
  const notebook = MN.db.getNotebookById(notebookId)
  return notebook ? collectChildMindMapNoteIds(notebookNotes(notebook)) : []
}

function sourceMindMap(
  notebookId = currentNotebookId(),
  question = selectedQuestion()
): { notebookId: string; rootNodeId: string; title: string } | undefined {
  if (!notebookId || !question) return undefined
  const rootNodeId = mindMapScopeIdForNote(question.note, () => childMapIdsForNotebook(notebookId))
  if (rootNodeId === MAIN_MINDMAP_SCOPE_ID) return { notebookId, rootNodeId, title: "主脑图" }
  const rootNote = MN.db.getNoteById(rootNodeId)
  if (rootNote) {
    try {
      return { notebookId, rootNodeId, title: mindMapTitle(new NodeNote(rootNote, notebookId)) }
    } catch {
      // Fall through to the selected note title if the child-map root is damaged.
    }
  }
  return { notebookId, rootNodeId, title: question.title?.trim() || "未命名子脑图" }
}

function sourceMindMapId(notebookId: string, question: NodeNote): string {
  return sourceMindMap(notebookId, question)?.rootNodeId ?? nodeIdentifier(mindMapRoot(question))
}

async function mindMapCandidates(notebookId: string): Promise<MindMapCandidate[]> {
  await delay(0.01)
  const notebook = MN.db.getNotebookById(notebookId)
  if (!notebook) return []
  const notebookName = notebook.title?.trim() || "未命名学习集"
  const candidates: MindMapCandidate[] = [{
    notebookId,
    rootNodeId: MAIN_MINDMAP_SCOPE_ID,
    rootTitle: "主脑图",
    title: `${notebookName} › 主脑图`
  }]
  const childMapIds = collectChildMindMapNoteIds(notebookNotes(notebook))
  for (let index = 0; index < childMapIds.length; index++) {
    const rootNodeId = childMapIds[index]
    const rootNote = MN.db.getNoteById(rootNodeId)
    let rootTitle = "未命名子脑图"
    if (rootNote) {
      try {
        rootTitle = mindMapTitle(new NodeNote(rootNote, notebookId))
      } catch (error) {
        captureDiagnosticError(error, "生命周期")
      }
    }
    candidates.push({
      notebookId,
      rootNodeId,
      rootTitle,
      title: `${notebookName} › ${rootTitle}`
    })
    if (index % 80 === 79) await delay(0.01)
  }
  return candidates
}

function targetTitle(target: BindingTarget): string {
  if (!target.rootNodeId) return notebookTitle(target.notebookId)
  return `${notebookTitle(target.notebookId)} › ${target.rootTitle || "已绑定脑图"}`
}

function scopedBindingEnabled(): boolean {
  return loadMatcherSettings().allowSameStudySetMindMap
}

function bindingForSource(notebookId: string, rootNodeId?: string): BindingTarget | undefined {
  return getBindingForMode(loadBindings(), notebookId, rootNodeId, scopedBindingEnabled())
}

function effectiveAnswerTarget(target: BindingTarget): BindingTarget {
  return targetForMode(target, scopedBindingEnabled())
}

function matchingModeLabel(target?: BindingTarget): string {
  if (target?.selectionMode === "mixed") return "混合匹配（答案脑图＋直接子卡片）"
  if (target?.designatedAnswer === "subcard") return "直接子卡片匹配"
  if (target?.matchMode === "parent-order") {
    return `章节顺序配对（${target.orderedPairing?.pairs.length ?? 0} 张）`
  }
  if (target?.matchMode === "regex") return "正则规则匹配"
  return "完整标题匹配"
}

/**
 * Mac/iPad 共用有界、可搜索的纵向选择器，避免系统动作表横向溢出。
 * 三处绑定/候选选择此前各写一遍双分支样板，收敛到此。
 */
async function pickFromList<T>(items: T[], options: {
  title: (item: T, index: number) => string
  selectTitle: string
  selectMessage: string
}): Promise<T | undefined> {
  if (!items.length) return undefined
  const selected = await chooseNotebook(items.map((item, index) => ({
    id: String(index), title: options.title(item, index)
  })), options.selectTitle, options.selectMessage)
  return selected ? items[Number(selected.id)] : undefined
}

async function bindAnswerStudySet(questionNotebookId: string): Promise<void> {
  const notebooks = (MN.db.allNotebooks() ?? []).filter(
    item => item.topicId && item.topicId !== questionNotebookId && isMindMapNotebook(item)
  )
  if (!notebooks.length) return showHUD("没有可绑定的其他学习集")
  const selected = await pickFromList(notebooks, {
    title: item => item.title?.trim() || "未命名学习集",
    selectTitle: "绑定答案学习集",
    selectMessage: "将索引所选学习集内的全部卡片"
  })
  if (!selected) return
  const answerNotebookId = selected.topicId!
  const bindings = loadBindings()
  bindings[questionNotebookId] = answerNotebookId
  saveBindings(bindings)
  HUDController.show("正在建立答案索引，请稍候…")
  await delay(0.08)
  let refreshResult
  try {
    refreshResult = await refreshIndex(answerNotebookId)
  } finally {
    HUDController.hidden()
  }
  const warning = refreshResult.brokenLinks || refreshResult.skippedCards
    ? `；忽略 ${refreshResult.brokenLinks} 个失效引用、${refreshResult.skippedCards} 张异常卡片`
    : ""
  showHUD(`已绑定「${notebookTitle(answerNotebookId)}」，索引全部 ${refreshResult.indexedCards} 张卡片${warning}`, 4)
}

export async function bindAnswerNotebook(
  targetQuestionNotebookId?: string,
  targetQuestion?: NodeNote
): Promise<void> {
  const questionNotebookId = targetQuestionNotebookId ?? currentNotebookId()
  if (!questionNotebookId) return showHUD("请先打开题目脑图")
  if (!scopedBindingEnabled()) return bindAnswerStudySet(questionNotebookId)
  const source = sourceMindMap(questionNotebookId, targetQuestion ?? selectedQuestion())
  if (!source) return showHUD("请先选中当前题目脑图中的任一卡片")
  const notebooks = (MN.db.allNotebooks() ?? []).filter(
    item => item.topicId && isMindMapNotebook(item)
  )
  if (!notebooks.length) return showHUD("没有可绑定的学习集")

  // Mac/iPad 标注文案统一为「（当前）」
  const selected = await pickFromList(notebooks, {
    title: item => item.topicId === source.notebookId
      ? `${item.title?.trim() || "未命名学习集"}（当前）`
      : item.title?.trim() || "未命名学习集",
    selectTitle: "选择答案所在学习集",
    selectMessage: "答案脑图可以位于当前学习集"
  })
  if (!selected) return
  const targetNotebookId = selected.topicId!

  HUDController.show("正在读取该学习集的脑图，请稍候…")
  await delay(0.05)
  let scanned: MindMapCandidate[]
  try {
    scanned = await mindMapCandidates(targetNotebookId)
  } finally {
    HUDController.hidden()
  }
  const candidates = scanned.filter(
    item => item.notebookId !== source.notebookId || item.rootNodeId !== source.rootNodeId
  )
  if (!candidates.length) return showHUD("没有可绑定的其他脑图")

  const target = await pickFromList(candidates, {
    title: item => item.title,
    selectTitle: "绑定答案脑图",
    selectMessage: "请选择与当前题目脑图对应的答案脑图"
  })
  if (!target) return
  const bindings = loadBindings()
  const previous = normalizeBinding(bindings[bindingKey(source.notebookId, source.rootNodeId)])
  setBinding(bindings, source.notebookId, source.rootNodeId, {
    notebookId: target.notebookId,
    rootNodeId: target.rootNodeId,
    rootTitle: target.rootTitle,
    ...(previous?.selectionMode ? { selectionMode: previous.selectionMode } : {}),
    ...(previous?.questionColors ? { questionColors: previous.questionColors } : {}),
    designatedAnswer: "mindmap"
  })
  saveBindings(bindings)
  HUDController.show("正在建立答案索引，请稍候…")
  await delay(0.08)
  let refreshResult
  try {
    refreshResult = await refreshIndex(target)
  } finally {
    HUDController.hidden()
  }
  const warning = refreshResult.brokenLinks || refreshResult.skippedCards
    ? `；忽略 ${refreshResult.brokenLinks} 个失效引用、${refreshResult.skippedCards} 张异常卡片`
    : ""
  showHUD(`已绑定「${target.title}」，索引 ${refreshResult.indexedCards} 张卡片${warning}`, 4)
}

export async function bindCurrentSubcards(targetQuestionNotebookId?: string, targetQuestion?: NodeNote): Promise<void> {
  const notebookId = targetQuestionNotebookId ?? currentNotebookId()
  const source = sourceMindMap(notebookId, targetQuestion ?? selectedQuestion())
  if (!notebookId || !source) return showHUD("请先选中题目脑图中的卡片", 3)
  if (!scopedBindingEnabled()) setScopedBindingEnabled(true)
  const bindings = loadBindings()
  const key = bindingKey(notebookId, source.rootNodeId)
  const existing = normalizeBinding(bindings[key])
  bindings[key] = {
    ...(existing ?? { notebookId, rootNodeId: source.rootNodeId, rootTitle: source.title }),
    selectionMode: "designated", designatedAnswer: "subcard"
  }
  saveBindings(bindings)
  notifyBindingSettingsChanged()
  showHUD(existing?.questionColors?.length ? "已将当前脑图的直接子卡片设为答案" :
    "已绑定子卡片答案；请先在设置 → 答案配置 → 题目筛选中绑定题目卡片颜色", 5)
}

export async function chooseCurrentAnswerBinding(targetQuestionNotebookId?: string, targetQuestion?: NodeNote): Promise<void> {
  const choice = await select(["绑定答案脑图", "绑定子卡片"], "绑定答案", "选择答案来源", true)
  if (choice.index === 0) await bindAnswerNotebook(targetQuestionNotebookId, targetQuestion)
  else if (choice.index === 1) await bindCurrentSubcards(targetQuestionNotebookId, targetQuestion)
}

export async function chooseManagedAnswerMindMap(key: string, activateMixed = false): Promise<void> {
  const row = managedAnswerBindings().find(item => item.key === key)
  if (!row) throw new Error("绑定关系已不存在")
  const notebooks = (MN.db.allNotebooks() ?? []).filter(item => item.topicId && isMindMapNotebook(item))
  const notebook = await pickFromList(notebooks, {
    title: item => item.title?.trim() || "未命名学习集",
    selectTitle: "选择答案所在学习集", selectMessage: "请选择答案脑图所在的学习集"
  })
  if (!notebook?.topicId) return
  const candidates = (await mindMapCandidates(notebook.topicId)).filter(item =>
    item.notebookId !== row.notebookId || item.rootNodeId !== row.sourceRootNodeId)
  const selected = await pickFromList(candidates, {
    title: item => item.title, selectTitle: "选择答案脑图", selectMessage: "为该题目脑图指定答案脑图"
  })
  if (!selected) return
  const bindings = loadBindings()
  const previous = normalizeBinding(bindings[key])
  if (!previous) throw new Error("绑定关系已不存在")
  bindings[key] = {
    ...previous, notebookId: selected.notebookId, rootNodeId: selected.rootNodeId,
    rootTitle: selected.rootTitle, designatedAnswer: "mindmap",
    ...(activateMixed ? { selectionMode: "mixed" as const } : {})
  }
  saveBindings(bindings)
  await refreshIndex(bindings[key] as BindingTarget)
  notifyBindingSettingsChanged()
  showHUD("已更新答案脑图并刷新索引", 3)
}

function issuePreview(
  issues: ReturnType<typeof buildOrderedPairingForBinding>["issues"]
): string {
  if (!issues.length) return ""
  const lines = issues.slice(0, 8).map(issue => {
    if (issue.reason === "count") {
      return `• ${issue.title}：题目 ${issue.sourceCount} / 答案 ${issue.answerCount}`
    }
    if (issue.reason === "ambiguous") return `• ${issue.title}：存在重名父节点`
    return `• ${issue.title}：答案侧没有同名父节点`
  })
  const remaining = issues.length - lines.length
  return `\n\n未自动配对：\n${lines.join("\n")}${remaining > 0 ? `\n• 另有 ${remaining} 个父节点` : ""}`
}

function pairPreview(
  previews: ReturnType<typeof buildOrderedPairingForBinding>["previews"]
): string {
  const lines = previews.slice(0, 6).map(item =>
    `• ${item.parentTitle} 第 ${item.position + 1} 张：` +
    `${item.questionTitle || "未命名题目"} → ${item.answerTitle || "未命名答案"}`
  )
  const remaining = previews.length - lines.length
  return lines.length
    ? `\n\n配对预览：\n${lines.join("\n")}${remaining > 0 ? `\n• 另有 ${remaining} 组配对` : ""}`
    : ""
}

export interface AnswerMatchingSettingsData {
  mode: "title" | "parent-order" | "regex"
  label: string
  bound: boolean
  scopedBinding: boolean
  pairs: number
  matchedGroups: number
  regexRules: RegexMatchingRules
  debugModeEnabled: boolean
  debugAiAnalysisEnabled: boolean
  debugAnswerPreviewMode?: "custom" | "native"
  debugUpdateDownloadsEnabled: boolean
  sourceLocateMode: "locate" | "focus" | "float"
  subcardAnswerDisplay: "reveal" | "window"
  boundHandwritingDisplay: "always" | "doubleTap"
  answerInkEnabled: boolean
  mistakeListDisplay: "always" | "autoHide"
  entranceDefaultMode: "practice" | "clipper"
  answerMaskStyle: "dark" | "light"
  answerMaskColor: string
  maskImageConfigured: boolean
  globalQuestionColors: number[]
  autoCollapseComments: boolean
  reviewExpandedCommentCount: number
  reviewCompletionConfetti: boolean
}

export function answerMatchingSettingsData(): AnswerMatchingSettingsData {
  const settings = loadMatcherSettings()
  const notebookId = currentNotebookId()
  const bindings = loadBindings()
  const knownBoundRoots = notebookId ? Object.keys(bindings)
    .filter(key => key.startsWith(`${notebookId}::root::`))
    .map(key => key.slice(`${notebookId}::root::`.length)) : []
  const questionNote = notebookId ? selectedQuestion()?.note : undefined
  const sourceRootNodeId = questionNote ? mindMapScopeIdForNote(questionNote, knownBoundRoots) : undefined
  const target = notebookId ? getBindingForMode(bindings, notebookId, sourceRootNodeId, settings.allowSameStudySetMindMap) : undefined
  return {
    mode: target?.matchMode === "parent-order"
      ? "parent-order"
      : target?.matchMode === "regex"
        ? "regex"
        : "title",
    label: matchingModeLabel(target),
    bound: Boolean(target),
    scopedBinding: settings.allowSameStudySetMindMap,
    pairs: target?.orderedPairing?.pairs.length ?? 0,
    matchedGroups: target?.orderedPairing?.matchedGroups ?? 0,
    regexRules: target?.regexRules ?? {
      questionPattern: "",
      answerPattern: ""
    },
    debugModeEnabled: settings.debugModeEnabled,
    debugAiAnalysisEnabled: settings.debugAiAnalysisEnabled,
    debugAnswerPreviewMode: settings.debugAnswerPreviewMode ?? "custom",
    debugUpdateDownloadsEnabled: settings.debugUpdateDownloadsEnabled,
    sourceLocateMode: settings.sourceLocateMode,
    subcardAnswerDisplay: settings.subcardAnswerDisplay,
    boundHandwritingDisplay: settings.boundHandwritingDisplay,
    answerInkEnabled: settings.answerInkEnabled,
    mistakeListDisplay: settings.mistakeListDisplay,
    entranceDefaultMode: settings.entranceDefaultMode,
    answerMaskStyle: settings.answerMaskStyle,
    answerMaskColor: settings.answerMaskColor,
    maskImageConfigured: Boolean(settings.answerMaskImage),
    globalQuestionColors: settings.globalQuestionColors ?? [],
    autoCollapseComments: settings.autoCollapseComments,
    reviewExpandedCommentCount: settings.reviewExpandedCommentCount,
    reviewCompletionConfetti: settings.reviewCompletionConfetti
  }
}

export interface ManagedAnswerBinding {
  key: string
  notebookId: string
  notebookTitle: string
  sourceRootNodeId: string
  sourceTitle: string
  answerTitle: string
  hasAnswerMindMap: boolean
  selectionMode: "mixed" | "designated"
  designatedAnswer: "mindmap" | "subcard"
  questionColors: number[]
}

export function managedAnswerBindings(): ManagedAnswerBinding[] {
  return Object.entries(loadBindings()).sort(([left], [right]) => left.localeCompare(right)).flatMap(([key, value]) => {
    const target = normalizeBinding(value)
    if (!target) return []
    const scopedKey = key.includes("::root::")
    const [notebookId, sourceRootNodeId = MAIN_MINDMAP_SCOPE_ID] = key.split("::root::")
    const rootNote = sourceRootNodeId === MAIN_MINDMAP_SCOPE_ID ? undefined : MN.db.getNoteById(sourceRootNodeId)
    return [{
      key, notebookId, notebookTitle: notebookTitle(notebookId), sourceRootNodeId,
      sourceTitle: !scopedKey ? "整个学习集" : sourceRootNodeId === MAIN_MINDMAP_SCOPE_ID ? "主脑图" : String(rootNote?.noteTitle ?? "子脑图"),
      answerTitle: target.designatedAnswer === "subcard" && target.selectionMode !== "mixed" ? "—" : targetTitle(target),
      hasAnswerMindMap: target.notebookId !== notebookId || target.rootNodeId !== sourceRootNodeId,
      selectionMode: target.selectionMode ?? "designated",
      designatedAnswer: target.designatedAnswer ?? "mindmap",
      questionColors: target.questionColors ?? []
    }]
  })
}

export function addGlobalAnswerBindingColor(): { color: number } {
  const selected = MN.notebookController?.mindmapView ? NodeNote.getSelectedNodes() : []
  if (selected.length !== 1) throw new Error("请在当前脑图中只选中一张题目卡片")
  const color = selected[0].note?.colorIndex
  if (!Number.isInteger(color) || color < 0 || color > 15) throw new Error("所选卡片没有可用颜色")
  saveMatcherSettings({ globalQuestionColors: [...new Set([...(loadMatcherSettings().globalQuestionColors || []), color])] })
  return { color }
}

export function addManagedAnswerBindingColor(key: string): { color: number } | { mismatch: true } {
  const bindings = loadBindings()
  const target = normalizeBinding(bindings[key])
  if (!target) throw new Error("绑定关系已不存在")
  const [notebookId, sourceRootNodeId = MAIN_MINDMAP_SCOPE_ID] = key.split("::root::")
  if (currentNotebookId() !== notebookId) return { mismatch: true }
  const selected = MN.notebookController?.mindmapView ? NodeNote.getSelectedNodes() : []
  if (selected.length !== 1) throw new Error("请在当前脑图中只选中一张题目卡片")
  const note = selected[0].note
  const selectedId = String(note?.noteId ?? "")
  const selectedNode = (Array.from(MN.notebookController?.mindmapView?.mindmapNodes ?? []) as any[])
    .find(node => String(node?.note?.noteId ?? "") === selectedId)
  if (!selectedId || !selectedNode) return { mismatch: true }
  const knownRoots = Object.keys(bindings).filter(binding => binding.startsWith(`${notebookId}::root::`))
    .map(binding => binding.slice(`${notebookId}::root::`.length))
  let selectedScope = MAIN_MINDMAP_SCOPE_ID
  let ancestor = selectedNode
  const seen = new Set<any>()
  while (ancestor && !seen.has(ancestor)) {
    seen.add(ancestor)
    const scope = mindMapScopeIdForNote(ancestor.note, knownRoots)
    if (scope !== MAIN_MINDMAP_SCOPE_ID) { selectedScope = scope; break }
    ancestor = ancestor.parentNode
  }
  if (key.includes("::root::") && selectedScope !== sourceRootNodeId) {
    return { mismatch: true }
  }
  const color = selectedNode.note?.colorIndex
  if (!Number.isInteger(color) || color < 0 || color > 15) throw new Error("所选卡片没有可用颜色")
  updateManagedAnswerBinding(key, { questionColors: [...(target.questionColors ?? []), color] })
  return { color }
}

export function updateManagedAnswerBinding(key: string, changes: {
  selectionMode?: "mixed" | "designated"
  designatedAnswer?: "mindmap" | "subcard"
  questionColors?: number[]
}): { updated: true } {
  const bindings = loadBindings()
  const target = normalizeBinding(bindings[key])
  if (!target) throw new Error("绑定关系已不存在，请刷新设置")
  const row = managedAnswerBindings().find(item => item.key === key)
  if (!row) throw new Error("找不到该绑定关系")
  if ((changes.selectionMode === "mixed" || changes.designatedAnswer === "mindmap") && !row.hasAnswerMindMap) {
    throw new Error("请先为该绑定选择答案脑图")
  }
  const colors = changes.questionColors === undefined ? target.questionColors :
    [...new Set((Array.isArray(changes.questionColors) ? changes.questionColors : [])
      .filter(color => typeof color === "number" && Number.isInteger(color) && color >= 0))]
  bindings[key] = {
    ...target,
    ...(changes.selectionMode ? { selectionMode: changes.selectionMode } : {}),
    ...(changes.designatedAnswer ? { designatedAnswer: changes.designatedAnswer } : {}),
    ...(colors ? { questionColors: colors } : {})
  }
  saveBindings(bindings)
  notifyBindingSettingsChanged()
  return { updated: true }
}

export async function deleteManagedAnswerBinding(key: string): Promise<{ deleted: boolean }> {
  const bindings = loadBindings()
  const target = normalizeBinding(bindings[key])
  if (!target) return { deleted: false }
  delete bindings[key]
  saveBindings(bindings)
  clearIndex(target)
  notifyBindingSettingsChanged()
  return { deleted: true }
}

export async function refreshManagedAnswerBinding(key: string): Promise<void> {
  const target = normalizeBinding(loadBindings()[key])
  if (!target) throw new Error("绑定关系已不存在")
  if (target.designatedAnswer === "subcard" && target.selectionMode !== "mixed") {
    showHUD("子卡片答案直接读取当前脑图，无需刷新索引", 3)
    return
  }
  const result = await refreshIndex(target)
  showHUD(`答案索引已刷新：${result.indexedCards} 张卡片`, 3)
}

function saveMatchingTarget(
  bindings: ReturnType<typeof loadBindings>,
  questionNotebookId: string,
  sourceRootNodeId: string | undefined,
  target: BindingTarget
): void {
  if (scopedBindingEnabled()) {
    if (!sourceRootNodeId) throw new CardLinkError("questionNotSelected")
    setBinding(bindings, questionNotebookId, sourceRootNodeId, target)
  } else {
    bindings[questionNotebookId] = target
  }
  saveBindings(bindings)
}

export function saveRegexMatchingRules(
  questionPattern: string,
  answerPattern: string
): { saved: true; mode: "regex" } {
  const questionNotebookId = currentNotebookId()
  if (!questionNotebookId) throw new CardLinkError("notebookNotOpen")
  const source = sourceMindMap()
  if (scopedBindingEnabled() && !source) {
    throw new CardLinkError("questionNotSelected")
  }
  const bindings = loadBindings()
  const target = getBindingForMode(
    bindings,
    questionNotebookId,
    source?.rootNodeId,
    scopedBindingEnabled()
  )
  if (!target) throw new CardLinkError("bindingMissing")
  const regexRules = {
    questionPattern: String(questionPattern ?? "").trim(),
    answerPattern: String(answerPattern ?? "").trim()
  }
  const validation = validateRegexMatchingRules(regexRules)
  if (!validation.valid) throw new Error(validation.error || "正则规则无效")
  saveMatchingTarget(bindings, questionNotebookId, source?.rootNodeId, {
    ...target,
    matchMode: "regex",
    regexRules
  })
  showHUD("已保存并启用独立正则规则匹配", 4)
  notifyBindingSettingsChanged()
  return { saved: true, mode: "regex" }
}

export function setScopedBindingEnabled(enabled: boolean): void {
  saveMatcherSettings({ allowSameStudySetMindMap: enabled })
  showHUD(enabled ? "已开启多题目脑图独立绑定" : "已关闭多题目脑图独立绑定", 3)
  notifyBindingSettingsChanged()
}

export async function configureAnswerMatching(): Promise<void> {
  const questionNotebookId = currentNotebookId()
  if (!questionNotebookId) return showHUD("请先打开题目脑图")
  const source = sourceMindMap()
  if (scopedBindingEnabled() && !source) {
    return showHUD("请先选中当前题目脑图中的任一卡片")
  }
  const bindings = loadBindings()
  const currentTarget = getBindingForMode(
    bindings,
    questionNotebookId,
    source?.rootNodeId,
    scopedBindingEnabled()
  )
  if (!currentTarget) return showHUD("请先绑定答案脑图")
  const mode = await select(
    [
      "完整标题匹配（默认）",
      "父节点标题匹配＋子卡片顺序",
      "独立正则规则匹配"
    ],
    "设置答案匹配方式",
    `当前：${matchingModeLabel(currentTarget)}`,
    true
  )
  if (mode.index < 0) return
  if (mode.index === 0) {
    const { matchMode: _mode, orderedPairing: _pairing, ...base } = currentTarget
    saveMatchingTarget(bindings, questionNotebookId, source?.rootNodeId, {
      ...base,
      matchMode: "title"
    })
    showHUD("已切换为完整标题匹配")
    notifyBindingSettingsChanged()
    return
  }
  if (mode.index === 2) {
    saveMatchingTarget(bindings, questionNotebookId, source?.rootNodeId, {
      ...currentTarget,
      matchMode: "regex"
    })
    showHUD(
      currentTarget.regexRules
        ? "已切换为独立正则规则匹配"
        : "已选择正则规则匹配，请在工作台设置中填写题目规则和答案规则",
      4
    )
    notifyBindingSettingsChanged()
    return
  }
  if (!scopedBindingEnabled()) {
    const confirmation = await popup({
      title: "需要具体脑图绑定",
      message:
        "“父节点标题＋子卡片顺序”需要把题目脑图绑定到一棵具体的答案脑图。是否现在开启具体脑图绑定？",
      buttons: ["取消", "开启"],
      canCancel: true
    })
    if (confirmation.buttonIndex === 1) {
      setScopedBindingEnabled(true)
      showHUD("已开启具体脑图绑定，请先绑定或更换答案脑图", 4)
    }
    return
  }
  if (!source || !currentTarget.rootNodeId) return showHUD("请先绑定具体答案脑图")
  HUDController.show("正在分析两个脑图的父节点与子卡片顺序…")
  await delay(0.05)
  let result: ReturnType<typeof buildOrderedPairingForBinding>
  try {
    result = buildOrderedPairingForBinding(
      questionNotebookId,
      source.rootNodeId,
      currentTarget
    )
  } finally {
    HUDController.hidden()
  }
  if (!result.pairing.pairs.length) {
    return popup({
      title: "没有可安全配对的章节",
      message: `没有找到“父标题唯一且两侧子卡片数量相同”的章节。${issuePreview(result.issues)}`,
      buttons: ["知道了"],
      canCancel: true,
      multiLine: true
    }).then(() => undefined)
  }
  const confirmation = await popup({
    title: "确认启用章节顺序配对",
    message:
      `找到 ${result.pairing.matchedGroups} 个对应父节点，可固定配对 ${result.pairing.pairs.length} 张卡片。\n` +
      "父标题会忽略“第几部分/章/节”等前缀，并允许唯一的包含匹配；只有两侧直接子卡片数量相同的章节会参与，其他章节继续回退到完整标题匹配。" +
      pairPreview(result.previews) +
      issuePreview(result.issues),
    buttons: ["取消", "启用并固定配对"],
    canCancel: true,
    multiLine: true
  })
  if (confirmation.buttonIndex !== 1) return

  HUDController.show("正在刷新答案索引并保存固定配对…")
  await delay(0.05)
  try {
    await refreshIndex(currentTarget)
  } finally {
    HUDController.hidden()
  }
  setBinding(bindings, questionNotebookId, source.rootNodeId, {
    ...currentTarget,
    matchMode: "parent-order",
    orderedPairing: result.pairing
  })
  saveBindings(bindings)
  showHUD(
    `已启用章节顺序配对：${result.pairing.matchedGroups} 个父节点，${result.pairing.pairs.length} 张卡片`,
    4
  )
  notifyBindingSettingsChanged()
}

function debugObjectKeys(value: any): string {
  try {
    return value && typeof value === "object" ? Object.keys(value).slice(0, 40).join(",") : ""
  } catch (error) {
    return `读取失败:${String(error)}`
  }
}

function debugBridgeValue(value: any, key: string, method: "valueForKey" | "objectForKey"): unknown {
  try {
    return typeof value?.[method] === "function" ? value[method](key) : undefined
  } catch {
    return undefined
  }
}

function debugTextLength(value: unknown): number {
  return typeof value === "string" ? value.length : 0
}

function debugId(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function recordAnswerCardDiagnostics(questionTitle: string, answer: IndexedAnswer): void {
  // 诊断含逐条评论扫描与 DB 查询（最多 40 条 LinkNote × 2 次查询），仅在调试模式下执行，
  // 避免每次展示答案都付出与渲染无关的查询成本。
  if (!loadMatcherSettings().debugModeEnabled) return
  try {
    const note = MN.db.getNoteById(answer.noteId)
    recordRuntimeState(
      "答案匹配",
      "准备渲染答案卡片",
      `question=${maskText(questionTitle)} answerNoteId=${answer.noteId} answerNodeId=${answer.id} answerExists=${Boolean(note)}`
    )
    if (!note) return

    let comments: any[] = []
    try {
      comments = Array.from((note as any).comments ?? [])
    } catch (error) {
      recordRuntimeState("答案匹配", "读取 comments 失败", `answerNoteId=${answer.noteId} error=${String(error)}`)
      return
    }

    let childCount = -1
    try {
      childCount = Array.from((note as any).childNotes ?? []).length
    } catch {
      childCount = -1
    }
    recordRuntimeState(
      "答案匹配",
      "答案卡片结构",
      `answerNoteId=${answer.noteId} title=${maskText((note as any).noteTitle)} comments=${comments.length}` +
        ` childNotes=${childCount} excerptPic=${Boolean((note as any).excerptPic)}` +
        ` excerptTextLength=${debugTextLength((note as any).excerptText)}`
    )

    comments.slice(0, 40).forEach((comment, index) => {
      let type = ""
      try {
        type = String(comment?.type ?? "")
      } catch {
        type = "(读取失败)"
      }
      const noteid = debugId(comment?.noteid)
      recordRuntimeState(
        "答案匹配",
        `comment#${index + 1}`,
        `type=${type || "(空)"} noteid=${noteid || "(空)"} keys=${debugObjectKeys(comment) || "(无)"}`
      )
      if (type !== "LinkNote") return

      const directText = comment?.q_htext
      const kvcText = debugBridgeValue(comment, "q_htext", "valueForKey")
      const objectText = debugBridgeValue(comment, "q_htext", "objectForKey")
      const directPic = comment?.q_hpic
      const kvcPic = debugBridgeValue(comment, "q_hpic", "valueForKey")
      const objectPic = debugBridgeValue(comment, "q_hpic", "objectForKey")
      const pic = directPic ?? kvcPic ?? objectPic
      const directPaint = pic?.paint
      const kvcPaint = debugBridgeValue(pic, "paint", "valueForKey")
      const objectPaint = debugBridgeValue(pic, "paint", "objectForKey")
      const paint = debugId(directPaint) || debugId(kvcPaint) || debugId(objectPaint)
      let mediaExists = false
      if (paint) {
        try {
          mediaExists = Boolean(MN.db.getMediaByHash(paint))
        } catch {
          mediaExists = false
        }
      }
      let linkedExists = false
      if (noteid) {
        try {
          linkedExists = Boolean(MN.db.getNoteById(noteid))
        } catch {
          linkedExists = false
        }
      }
      recordRuntimeState(
        "答案匹配",
        `LinkNote#${index + 1}`,
        `commentKVC=${typeof comment?.valueForKey === "function"} commentObjectForKey=${typeof comment?.objectForKey === "function"}` +
          ` directTextLength=${debugTextLength(directText)}` +
          ` kvcTextLength=${debugTextLength(kvcText)} objectTextLength=${debugTextLength(objectText)}` +
          ` directPic=${Boolean(directPic)} kvcPic=${Boolean(kvcPic)} objectPic=${Boolean(objectPic)}` +
          ` picKVC=${typeof pic?.valueForKey === "function"} picObjectForKey=${typeof pic?.objectForKey === "function"}` +
          ` picKeys=${debugObjectKeys(pic) || "(无)"}` +
          ` directPaintExists=${Boolean(debugId(directPaint))}` +
          ` kvcPaintExists=${Boolean(debugId(kvcPaint))} objectPaintExists=${Boolean(debugId(objectPaint))}` +
          ` mediaExists=${mediaExists} linkedNoteExists=${linkedExists}`
      )
    })
  } catch (error) {
    recordRuntimeState("答案匹配", "答案卡片诊断失败", `answerNoteId=${answer.noteId} error=${String(error)}`)
  }
}

let answerQuestion: { notebookId: string; noteId: string } | undefined

async function showAnswer(questionTitle: string, answer: IndexedAnswer, candidates: IndexedAnswer[] = [], question?: { notebookId: string; noteId: string }, owner: any = self): Promise<void> {
  recordAnswerCardDiagnostics(questionTitle, answer)
  // 候选清单与题名存到 addon 上：点击长条后由 MarginNote 原生 select 弹窗选择。
  owner.answerCardCandidates = candidates
  owner.answerCardQuestionTitle = questionTitle
  owner.answerCardAnswerNoteId = answer.noteId
  owner.answerCardQuestionNoteId = question?.noteId
  owner.answerCardQuestionNotebookId = question?.notebookId
  const annotationKey = JSON.stringify([question?.notebookId, question?.noteId, answer.notebookId, answer.noteId])
  showAnswerCard(answerCardHtml(answer, questionTitle, undefined, true, true, {
    excludeAnswerInk: true, respectCommentDisplay: true
  }), owner, annotationKey)
  answerQuestion = question
  if (question && candidates.length > 1) rememberAnswer(question.notebookId, question.noteId, answer)
  syncAnswerCandidatesControl(
    candidates.map(candidate => ({
      id: candidate.id,
      title: candidate.titles[0] || "未命名卡片",
      standard: candidate.tags.some(tag => tag === "标准答案")
    })),
    candidates.findIndex(candidate => candidate.id === answer.id), owner
  )
}

async function openAnswerEditor(answerNoteId: string, answerNotebookId: string): Promise<void> {
  const noteId = String(answerNoteId || "").trim()
  if (!noteId) throw new Error("答案卡片没有有效 noteId，无法打开编辑器")
  try {
    if (typeof MNUtil !== "undefined" && typeof MNUtil.openNoteEditor === "function") {
      await Promise.resolve(MNUtil.openNoteEditor(noteId))
      return
    }
  } catch (error) {
    recordRuntimeState("答案编辑", "MNUtil.openNoteEditor 调用失败", String(error))
  }
  const config = { topicid: answerNotebookId, cardedit: 1, cardid: noteId }
  if (typeof MNUtil !== "undefined" && typeof MNUtil.setUIStatusByConfigAsync === "function") {
    await MNUtil.setUIStatusByConfigAsync(config)
    return
  }
  if (typeof MNUtil !== "undefined" && typeof MNUtil.setUIStatusByConfig === "function") {
    await Promise.resolve(MNUtil.setUIStatusByConfig(config))
    return
  }
  throw new Error("当前 MarginNote 环境不支持打开原生卡片编辑器")
}

/** 候选长条点击：复用 beta.61 的 MarginNote 原生多答案选择弹窗。 */
export async function onChooseAnswerCandidate(): Promise<void> {
  await runSafely(async () => {
    const candidates = distinctAnswers((self.answerCardCandidates || []) as IndexedAnswer[])
    const question = answerQuestion
    const questionTitle = self.answerCardQuestionTitle || ""
    if (candidates.length < 2) return
    const options = candidates.map((candidate, index) => {
      const standard = candidate.tags.some(tag => tag === "标准答案") ? " ★标准答案" : ""
      const path = [...candidate.pathTitles].reverse().join(" / ")
      const preview = answerText(candidate).replace(/\s+/g, " ").slice(0, 42)
      return `${index + 1}. ${path ? `${path} / ` : ""}${candidate.titles[0] || "未命名卡片"}${standard}${preview ? ` · ${preview}` : ""}`
    })
    const selected = await select(
      options,
      `找到 ${candidates.length} 个答案`,
      "请选择要展示的答案卡片",
      true
    )
    const answer = candidates[selected.index]
    if (answer && question === answerQuestion && self.answerCardView && !self.answerCardView.hidden) await showAnswer(questionTitle, answer, candidates, question)
  })
}

/** 插件使用说明网页入口。 */
export const PLUGIN_GUIDE_URL = "https://my.feishu.cn/wiki/VZgUw4yvSizKWFkMEvecctXvn2g"

export async function openPluginGuide(): Promise<{ opened: boolean }> {
  if (!PLUGIN_GUIDE_URL) {
    showHUD("插件说明链接尚未配置", 3)
    return { opened: false }
  }
  try {
    MN.app.openURL(genNSURL(PLUGIN_GUIDE_URL, true))
    return { opened: true }
  } catch (error) {
    recordRuntimeState("插件", "打开说明网页失败", String(error))
    showHUD(`打开说明网页失败：${describeError(error)}`, 3)
    return { opened: false }
  }
}

export function onCloseAnswerCard(): void {
  closeAnswerCard()
}

export function onRefreshAnswerCard(): void {
  refreshAnswerCard()
}

export async function onLocateAnswerCard(): Promise<void> {
  const noteId = String(self.answerCardAnswerNoteId || "").trim()
  if (!noteId) return showHUD("当前答案卡片无法定位", 3)
  const result = await focusNoteInFloatMindMap(noteId)
  if (result === "unavailable") showHUD("当前 MarginNote 版本不支持在浮窗中定位答案卡片", 4)
  else if (result === "failed") showHUD("答案卡片浮窗定位失败，请稍后重试", 4)
}

export function onPanelCloseButtonSideChanged(side: unknown): void {
  syncAnswerCardWindowControlSide(side)
}

export { onAnswerReviewOutsideTap, onAnswerCardPan, onAnswerCardResize, onAnswerControlPress, onAnswerControlRelease }
export { onNotebookPickerAction }
export { onMistakeLevelPickerAction }

interface AnswerLookupContext {
  questionNotebookId: string
  question: NodeNote
  lookupQuestion: NodeNote
  lookupQuestionNoteId: string
  mistakeContext: ReturnType<typeof mistakeAnswerContext> | undefined
  sourceNotebookId: string
  sourceRootNodeId: string
  answerTarget: BindingTarget | undefined
  questionTitle: string
  titles: string[]
  path: string[]
}

/**
 * 答案查找与工作台共用的上下文装配（评审 C 高危项）：
 * 错题上下文解析 → 存储目标解析（含错题记录回退）→ 标题/路径归一。
 * 此前两处各写一遍，规则漂移会导致"工具栏能查到、工作台查不到"。
 */
function resolveAnswerLookupContext(questionOverride?: NodeNote, sourceOverride?: { notebookId: string; rootNodeId?: string }): ({ error: string; context?: undefined } | { error?: undefined } & AnswerLookupContext) {
  const questionNotebookId = sourceOverride?.notebookId ?? currentNotebookId()
  if (!questionNotebookId) return { error: "请先打开题目脑图" }
  const question = questionOverride ?? selectedQuestion()
  if (!question) return { error: "请先选中一张题目卡片" }
  const mistakeContext = mistakeAnswerContext(question, questionNotebookId)
  const lookupQuestion = mistakeContext?.sourceQuestion ?? question
  const lookupQuestionNoteId = String(lookupQuestion.note?.noteId ?? "").trim()
  if (!lookupQuestionNoteId) return { error: "所选题目卡片没有有效的 noteId，请重新选择" }
  const sourceNotebookId = sourceOverride?.notebookId ?? mistakeContext?.record.sourceNotebookId ?? questionNotebookId
  const sourceRootNodeId = sourceOverride?.rootNodeId ?? sourceMindMapId(sourceNotebookId, lookupQuestion)
  const storedTarget = bindingForSource(sourceNotebookId, sourceRootNodeId) ??
    (mistakeContext?.record.answerNotebookId
      ? {
          notebookId: mistakeContext.record.answerNotebookId,
          rootNodeId: mistakeContext.record.answerRootNodeId
        }
      : undefined)
  const questionTitle = question.title?.trim() || "未命名题目"
  let titles = [questionTitle]
  let path: string[] = mistakeContext?.record.sourcePathTitles ?? []
  try {
    titles = Array.from(new Set([questionTitle, ...lookupQuestion.titles.map(title => title.trim())])).filter(Boolean)
    path = [...lookupQuestion.ancestorNodes].reverse().map(node => node.title?.trim()).filter(Boolean) as string[]
  } catch {
    // 已迁移错题卡使用存储里的来源元数据兜底
  }
  return {
    questionNotebookId,
    question,
    lookupQuestion,
    lookupQuestionNoteId,
    mistakeContext,
    sourceNotebookId,
    sourceRootNodeId,
    answerTarget: storedTarget && effectiveAnswerTarget(storedTarget),
    questionTitle,
    titles,
    path
  }
}

function answerNoteExists(answer: IndexedAnswer): boolean {
  // 桥接查询异常时按存在处理：瞬时错误不应误判为卡片失效。
  try {
    return Boolean(MN.db.getNoteById(answer.noteId))
  } catch {
    return true
  }
}

function noteCandidatesForAnswerTarget(answerTarget: BindingTarget): Array<{
  value: any
  id: string
  title: string
  pathTitles: string[]
}> {
  const notebook = MN.db.getNotebookById(answerTarget.notebookId)
  if (!notebook) return []
  const notes = notebookNotes(notebook)
  const childMapIds = collectChildMindMapNoteIds(notes)
  return notes.flatMap(note => {
    try {
      const node = new NodeNote(note, answerTarget.notebookId)
      if (!isInMindMap(node, answerTarget.rootNodeId, childMapIds)) return []
      return [{
        value: note,
        id: nodeIdentifier(node),
        title: node.title?.trim() || "",
        pathTitles: [...node.ancestorNodes].reverse().map(ancestor => ancestor.title?.trim()).filter(Boolean) as string[]
      }]
    } catch {
      return []
    }
  })
}

function noteIdOf(value: any): string {
  return String(value?.noteId ?? "").trim()
}

function answerTargetRoot(answerTarget: BindingTarget): any | undefined {
  const rootNodeId = String(answerTarget.rootNodeId ?? "").trim()
  if (!rootNodeId || rootNodeId === MAIN_MINDMAP_SCOPE_ID) return undefined
  const root = MN.db.getNoteById(rootNodeId)
  if (!root || String(root.notebookId ?? "") !== answerTarget.notebookId) {
    throw new CardLinkError("answerTargetInvalid")
  }
  return root
}

/**
 * MN Utils' MNNote.addAsChildNote is the preferred tree-mutation wrapper. Its
 * implementation normalizes both notes through realGroupNoteForTopicId before
 * calling MbBookNote.addChild, which is required for child-mind-map roots.
 * AddonLib is optional in CardLink, so the underlying host method remains a
 * capability-checked fallback. Every path is verified by re-reading parentNote.
 */
function attachAnswerChild(parent: any, child: any, notebookId: string): void {
  const parentId = noteIdOf(parent)
  const childId = noteIdOf(child)
  if (!parentId || !childId) {
    throw new CardLinkError("answerCardCreationFailed", { detail: "目标父节点或新卡片 ID 无效" })
  }
  const isAttached = (): boolean => {
    const liveChild = MN.db.getNoteById(childId)
    return String(liveChild?.parentNote?.noteId ?? "") === parentId
  }

  try {
    if (typeof MNNote !== "undefined" && typeof MNNote.new === "function") {
      const wrappedParent = MNNote.new(parentId, false)
      if (wrappedParent && typeof wrappedParent.addAsChildNote === "function") {
        wrappedParent.addAsChildNote(child, false)
        MN.db.savedb()
        if (isAttached()) return
      }
    }
  } catch (error) {
    recordRuntimeState("答案匹配", "MNNote 挂载未生效", String(error))
  }

  const liveParent = MN.db.getNoteById(parentId) as any
  const liveChild = MN.db.getNoteById(childId)
  if (!liveParent || String(liveParent.notebookId ?? "") !== notebookId || !liveChild) {
    throw new CardLinkError("answerCardCreationFailed", { detail: "答案父节点或新卡片不存在" })
  }
  if (typeof liveParent.addChild !== "function") {
    throw new CardLinkError("answerCardCreationFailed", { detail: "当前 MarginNote 版本不支持脑图节点挂载" })
  }
  liveParent.addChild(liveChild)
  MN.db.savedb()
  if (!isAttached()) {
    throw new CardLinkError("answerCardCreationFailed", { detail: "新卡片没有挂载到绑定的答案脑图" })
  }
}

function createTitledAnswerNote(title: string, notebookId: string): any {
  // The method is in the official JSBMbModelTool header/documentation but is
  // still missing from the published `marginnote` package's MbModelTool type.
  const db = MN.db as typeof MN.db & {
    createNoteWithTitleTopicid(noteTitle: string, topicId: string): any
  }
  const created = db.createNoteWithTitleTopicid(title, notebookId)
  if (!created || !noteIdOf(created)) {
    throw new CardLinkError("answerCardCreationFailed", { detail: "MarginNote 没有返回新卡片" })
  }
  created.noteTitle = title
  return created
}

function verifyAnswerPlacement(noteId: string, answerTarget: BindingTarget): any {
  const created = MN.db.getNoteById(noteId)
  if (!created || String(created.notebookId ?? "") !== answerTarget.notebookId) {
    throw new CardLinkError("answerCardCreationFailed", { detail: "新卡片未写入绑定的答案学习集" })
  }
  const node = new NodeNote(created, answerTarget.notebookId)
  if (!isInMindMap(node, answerTarget.rootNodeId, () => childMapIdsForNotebook(answerTarget.notebookId))) {
    throw new CardLinkError("answerCardCreationFailed", { detail: "新卡片未落入绑定的答案脑图" })
  }
  return created
}

async function createAnswerCardFromQuestion(
  resolved: AnswerLookupContext,
  _openEditorAfterCreation: boolean
): Promise<void> {
  const { answerTarget, lookupQuestionNoteId, questionTitle, path } = resolved
  if (!answerTarget) return
  const creationKey = `${answerTarget.notebookId}:${answerTarget.rootNodeId || "*"}:${lookupQuestionNoteId}`
  if (self.answerCardCreationKey === creationKey) return showHUD("正在生成答案卡片，请稍候")
  self.answerCardCreationKey = creationKey
  const createdNoteIds: string[] = []
  try {
    const targetNotebook = MN.db.getNotebookById(answerTarget.notebookId)
    if (!targetNotebook) throw new CardLinkError("bindingNotebookMissing")
    // 弹窗之后不再读取原题原生对象，也不克隆原题。官方创建 API 直接在答案
    // 学习集生成同名空卡，随后按绑定 rootNodeId 明确挂入答案脑图。
    const targetRoot = answerTargetRoot(answerTarget)
    const candidatesBeforeCreation = noteCandidatesForAnswerTarget(answerTarget)
    const reusableParent = selectReusableAnswerParent(path, candidatesBeforeCreation, answerTarget.rootNodeId)
    let answerParent = reusableParent ?? targetRoot
    let createdParent: any
    // ancestorNodes 以直接父节点开头。直属绑定根节点的题目不再额外复制根；
    // 其余题目在答案脑图没有唯一对应父节点时，仅创建同名直接父节点。
    if (!reusableParent && path.length > 1) {
      createdParent = createTitledAnswerNote(path[0] || "未命名父节点", answerTarget.notebookId)
      createdNoteIds.push(noteIdOf(createdParent))
      if (targetRoot) attachAnswerChild(targetRoot, createdParent, answerTarget.notebookId)
      answerParent = createdParent
    }
    const created = createTitledAnswerNote(questionTitle, answerTarget.notebookId)
    createdNoteIds.push(noteIdOf(created))
    if (answerParent) attachAnswerChild(answerParent, created, answerTarget.notebookId)
    MN.db.setNotebookSyncDirty(answerTarget.notebookId)
    MN.db.savedb()
    const verified = verifyAnswerPlacement(noteIdOf(created), answerTarget)
    MN.app.refreshAfterDBChanged(answerTarget.notebookId)
    recordRuntimeState(
      "答案匹配",
      "已生成答案卡片",
      `answerNoteId=${verified.noteId} targetNotebookId=${answerTarget.notebookId}` +
        ` targetRootNodeId=${answerTarget.rootNodeId || MAIN_MINDMAP_SCOPE_ID}` +
        ` reusedParent=${Boolean(reusableParent)} createdParent=${Boolean(createdParent)}`
    )
    showHUD(reusableParent ? "已加入现有父节点（未重复创建分支）" : createdParent ? "已在答案脑图创建父节点和答案卡片" : "已在答案脑图生成答案卡片", 4)
    // 新卡尚未进入索引，直接用真实 noteId 打开编辑器；既便来自单击查找，
    // 用户也能立即填写答案，同时严格不触发索引刷新。
    await openAnswerEditor(String(verified.noteId), answerTarget.notebookId)
  } catch (error) {
    // 创建链失败时只回滚本次生成的卡片，避免把半成品留在题目脑图或学习集根层。
    for (const noteId of createdNoteIds.reverse()) {
      try { if (noteId) MN.db.deleteBookNote(noteId) } catch { /* best-effort rollback */ }
    }
    try { MN.db.savedb() } catch { /* preserve original error */ }
    if (error instanceof CardLinkError) throw error
    const detail = String((error as { message?: unknown } | null | undefined)?.message ?? error).slice(0, 160)
    throw new CardLinkError("answerCardCreationFailed", { detail })
  } finally {
    if (self.answerCardCreationKey === creationKey) self.answerCardCreationKey = undefined
  }
}

/** 恢复操作始终锚定触发错误的原题，不随弹窗期间的当前选卡漂移。 */
export async function recoverAnswerIndexError(
  error: unknown,
  source?: { notebookId: string; question: NodeNote; target?: BindingTarget }
): Promise<AnswerIndexRecoveryResult | undefined> {
  if (!isAnswerIndexError(error)) return undefined
  if (!source) {
    const resolved = resolveAnswerLookupContext()
    if (resolved.error !== undefined) return undefined
    source = { notebookId: resolved.sourceNotebookId, question: resolved.lookupQuestion, target: resolved.answerTarget }
  }
  const { notebookId, question } = source
  const rootNodeId = sourceMindMapId(notebookId, question)
  const stored = bindingForSource(notebookId, rootNodeId)
  const target = stored ? effectiveAnswerTarget(stored) : source.target
  if (!target) return undefined
  const root = target.rootNodeId && target.rootNodeId !== MAIN_MINDMAP_SCOPE_ID
    ? MN.db.getNoteById(target.rootNodeId) : undefined
  const rootTitle = root ? new NodeNote(root, target.notebookId).title?.trim() : undefined
  const bindingName = target.rootNodeId
    ? `${notebookTitle(target.notebookId)} › ${target.rootNodeId === MAIN_MINDMAP_SCOPE_ID ? "主脑图" : rootTitle || target.rootTitle || "未命名子脑图"}`
    : notebookTitle(target.notebookId)
  return promptAnswerIndexRecovery({ bindingName, updatedAt: answerIndexUpdatedAt(target) }, {
    choose: popup,
    refresh: async () => {
      HUDController.show("正在刷新答案索引…")
      try { await refreshIndex(target) } finally { HUDController.hidden() }
      notifyWorkbenchDataChanged()
    },
    rebind: () => chooseCurrentAnswerBinding(notebookId, question)
  })
}

export async function findCurrentAnswer(
  allowIndexRetry = true,
  questionOverride?: NodeNote,
  openInEditor = false,
  owner: any = self,
  sourceOverride?: { notebookId: string; rootNodeId?: string }
): Promise<void> {
  const resolved = resolveAnswerLookupContext(questionOverride, sourceOverride)
  if (resolved.error !== undefined) return showHUD(resolved.error)
  const { questionNotebookId, lookupQuestion, mistakeContext } = resolved
  const bindingSourceNotebookId = resolved.sourceNotebookId
  const sourceRootNodeId = resolved.sourceRootNodeId
  const questionTitle = resolved.questionTitle
  recordRuntimeState(
    "答案匹配",
    "开始查找答案",
    `questionNoteId=${String(lookupQuestion.note?.noteId ?? "")} questionTitle=${lookupQuestion.title?.trim() || ""}` +
      ` sourceNotebookId=${bindingSourceNotebookId} sourceRootNodeId=${sourceRootNodeId}`
  )
  const answerTarget = resolved.answerTarget
  if (!answerTarget) {
    recordRuntimeState(
      "答案匹配",
      "未找到答案绑定",
      `sourceNotebookId=${bindingSourceNotebookId} sourceRootNodeId=${sourceRootNodeId}`
    )
    const shouldBind = await popup({
      title: "尚未绑定答案",
      message: mistakeContext
        ? `原题脑图「${mistakeContext.record.sourceNotebookTitle}」尚未绑定答案。`
        : "当前脑图尚未绑定答案。",
      buttons: ["立即绑定"],
      canCancel: true
    })
    if (shouldBind.buttonIndex === 0) await chooseCurrentAnswerBinding(bindingSourceNotebookId, lookupQuestion)
    return
  }

  let rawMatches: IndexedAnswer[]
  try {
    rawMatches = findAnswersForQuestion(answerTarget, lookupQuestion, resolved.titles, resolved.path)
  } catch (error) {
    const recovery = await recoverAnswerIndexError(error, {
      notebookId: bindingSourceNotebookId, question: lookupQuestion, target: answerTarget
    })
    if (recovery === undefined) throw error
    if (recovery === "refreshed") {
      if (!sourceOverride && currentNotebookId() !== resolved.questionNotebookId) return showHUD("索引已刷新，学习集已切换，请回到原题重新查找", 4)
      return findCurrentAnswer(false, resolved.question, openInEditor, owner, sourceOverride)
    }
    return
  }
  const questionNoteId = String(lookupQuestion.note?.noteId ?? "").trim()
  const matches = distinctAnswers(excludeAnswerNoteId(rawMatches, questionNoteId))
  recordRuntimeState(
    "答案匹配",
    "匹配结果",
    `targetNotebookId=${answerTarget.notebookId} targetRootNodeId=${answerTarget.rootNodeId || "(整个学习集)"}` +
      ` mode=${answerTarget.matchMode || "title"} rawMatchCount=${rawMatches.length} matchCount=${matches.length}` +
      ` filteredSelf=${rawMatches.length - matches.length}` +
      ` matches=${matches.slice(0, 12).map(item => `${item.noteId}:${item.titles[0] || "未命名"}`).join("|") || "(无)"}`
  )
  if (!matches.length) {
    const colorHint = subcardColorHint(answerTarget, lookupQuestion.note?.colorIndex)
    if (colorHint) return showHUD(colorHint, 5)
    if (answerTarget.designatedAnswer === "subcard" || answerTarget.selectionMode === "mixed") {
      return showHUD(`当前题目没有匹配到直接子卡片答案：${questionTitle}`, 4)
    }
    const notFoundMessage = answerTarget.matchMode === "parent-order"
      ? `当前卡片没有固定顺序配对，也未找到同标题答案：${questionTitle}`
      : answerTarget.matchMode === "regex"
        ? `题目规则未提取到可匹配键，或答案规则没有对应结果：${questionTitle}`
        : `未找到同标题答案：${questionTitle}`
    if (!allowIndexRetry) return showHUD(notFoundMessage, 4)
    const updatedAt = answerIndexUpdatedAt(answerTarget)
    const updatedText = updatedAt && !Number.isNaN(new Date(updatedAt).getTime())
      ? new Date(updatedAt).toLocaleString("zh-CN", { hour12: false })
      : "尚未记录"
    const retry = await popup({
      title: "没有匹配到答案",
      message: `${notFoundMessage}\n索引更新时间：${updatedText}`,
      buttons: ["刷新索引后重试", "生成答案卡片"],
      canCancel: true
    })
    if (retry.buttonIndex < 0) return
    if (retry.buttonIndex === 1) {
      await createAnswerCardFromQuestion(resolved, openInEditor)
      return
    }
    HUDController.show("正在刷新答案索引并重试…")
    try {
      await refreshIndex(answerTarget)
    } finally {
      HUDController.hidden()
    }
    return findCurrentAnswer(false, questionOverride, openInEditor, owner, sourceOverride)
  }
  // 只改变默认展示项，候选清单顺序及序号保持不变。
  const answer = preferredAnswer(bindingSourceNotebookId, questionNoteId, matches)
  if (answer) {
    recordRuntimeState("答案匹配", "最终选择答案", `answerNoteId=${answer.noteId} answerNodeId=${answer.id} candidates=${matches.length}`)
    if (openInEditor) await openAnswerEditor(answer.noteId, answer.notebookId)
      else if (owner?.cardLinkReviewMode?.writingMode !== "annotation" && owner?.cardLinkReviewMode?.writingMode !== "handwriting" &&
        (answerTarget.designatedAnswer === "subcard" || answerTarget.selectionMode === "mixed") &&
      Array.from(lookupQuestion.childNodes ?? []).some(child => String(child.note?.noteId ?? "") === answer.noteId) &&
      loadMatcherSettings().subcardAnswerDisplay === "reveal") {
      const revealed = await revealPracticeAnswer(questionNoteId)
      if (revealed) showHUD("已显示当前题目的子卡片答案", 3)
      else await showAnswer(questionTitle, answer, matches, { notebookId: bindingSourceNotebookId, noteId: questionNoteId }, owner)
    } else await showAnswer(questionTitle, answer, matches, { notebookId: bindingSourceNotebookId, noteId: questionNoteId }, owner)
    const review = owner?.cardLinkReviewMode, item = review?.items?.[review.index]
    if (item?.sourceNoteId === questionNoteId) {
      ;(review.answerChecked ||= {})[item.recordId] = true
      const paper = review.papers?.[item.recordId]
      if (paper) saveAttemptAnswerChecked(item.sourceNoteId, paper, true)
    }
  }
}

async function runSafely(action: () => Promise<void>): Promise<void> {
  try {
    await action()
  } catch (error) {
    captureDiagnosticError(error, "生命周期")
    try {
      if (await recoverAnswerIndexError(error) !== undefined) return
    } catch (recoveryError) { error = recoveryError }
    showHUD(`答案匹配失败：${describeError(error)}`, 4)
  }
}

export async function onAnswerToolbarClick(): Promise<void> {
  hideAnswerToolbar()
  await runSafely(findCurrentAnswer)
}

export function onReviewModeAnswer(): void {
  const owner = self
  const current = owner.cardLinkReviewMode
  const item = current?.items?.[current.index]
  if (!item || current.submitting || current.navigating) return
  const note = MN.db.getNoteById(item.sourceNoteId)
  if (!note) { showHUD("当前复习题卡已不存在", 3); return }
  void runSafely(() => findCurrentAnswer(true, new NodeNote(note, item.sourceNotebookId), false, owner, {
    notebookId: item.sourceNotebookId, rootNodeId: item.sourceRootNodeId
  }))
}

/** 单击立即查找并打开 CardLink 答案窗口，不再等待双击判定窗口。 */
export function onAnswerToolbarSingleTap(): void {
  self.answerToolbarTapStartedAt = Date.now()
  if (Date.now() - Number(self.answerToolbarSuppressTapUntil || 0) < 1200) return
  void onAnswerToolbarClick()
}

/** 长按“查找答案”按钮：匹配真实答案 noteId 后打开 MarginNote 原生编辑器。 */
export function onAnswerToolbarLongPress(sender: any): void {
  if (!sender || Number(sender.state) !== 1) return
  self.answerToolbarSuppressTapUntil = Date.now()
  hideAnswerToolbar()
  void runSafely(() => findCurrentAnswer(true, undefined, true))
}

async function markSelectedQuestions(): Promise<void> {
  hideAnswerToolbar()
  try {
    const notebookId = currentNotebookId()
    const questions = notebookId ? selectedQuestions() : []
    if (!notebookId || !questions.length) return showHUD("请先选中题目卡片")
    const previous = questions.length === 1
      ? mistakeRecordForSourceQuestion(questions[0], notebookId)
      : undefined
    const selectedLevel = await chooseMistakeLevel(previous?.level, questions.length)
    if (selectedLevel === undefined) return
    const selection = await chooseErrorReason(selectedLevel)
    if (selection.cancelled) return
    if (questions.length === 1) {
      const record = await markQuestionAsMistake(questions[0], notebookId, selectedLevel, selection.reason)
      if (!record) return
    } else {
      const result = await markQuestionsAsMistakes(questions, notebookId, selectedLevel, selection.reason)
      const summary = [`新增 ${result.added} 道`, `更新 ${result.updated} 道`]
      if (result.failed) summary.push(`失败 ${result.failed} 道`)
      showHUD(`批量标记完成：${summary.join("，")}`, 5)
    }
    notifyWorkbenchDataChanged()
  } catch (error) {
    captureDiagnosticError(error, "生命周期")
    try {
      if (await recoverAnswerIndexError(error) !== undefined) return
    } catch (recoveryError) { error = recoveryError }
    showHUD(`错题摘录失败：${describeError(error)}`, 5)
  }
}

function openSideFeedback() {
  const owner = self, toolbar = owner.answerToolbar
  if (!toolbar || toolbar.hidden || owner.cardMistakeSaving) return
  const book = currentNotebookId()
  if (!book || book !== owner.cardLinkSideBook) return showHUD('请重新选择题目卡片')
  const ids = selectedQuestions().map(q => String(q.note?.noteId || '')).filter(Boolean)
  const id = owner.answerToolbarNoteId
  if (!id) return
  const targets = ids.length > 1 && ids.includes(id) ? [...new Set(ids)] : [id]
  const source = MN.db.getNoteById(id)
  if (!source) return showHUD('目标卡片已不存在')
  const record = targets.length === 1 ? mistakeRecordForSourceQuestion(new NodeNote(source, book), book) : undefined
  const curves = loadMatcherSettings().mistakeReviewCurves
  void showCardMistakePanel(owner, toolbar.superview, toolbar.frame, targets.length > 1 ? `批量标记 ${targets.length} 道` : '标记错题',
    record?.level, async ({ level, reason }) => {
      if (currentNotebookId() !== book) throw Error('学习集已切换，请重新选择卡片')
      const notebook = MN.db.getNotebookById(book)
      const questions = targets.map(key => {
        const note = MN.db.getNoteById(key)
        if (!note || !notebookContainsNote(notebook, note)) throw Error('目标卡片已变更，请重新选择')
        return new NodeNote(note, book)
      })
      if (questions.length === 1) {
        const saved = await markQuestionAsMistake(questions[0], book, level, reason, true)
        if (!saved) throw Error('该卡片未能标记为错题')
        notifyWorkbenchDataChanged(owner, saved)
      } else {
        const result = await markQuestionsAsMistakes(questions, book, level, reason, true)
        showHUD(`批量标记完成，新增 ${result.added} 道，更新 ${result.updated} 道，失败 ${result.failed} 道`, 5)
        notifyWorkbenchDataChanged(owner)
      }
    }, level => reviewResultHint(record, level, curves), sceneErrorReasons(owner, book))
    .catch(error => showHUD(describeError(error), 4))
}

export function onMistakeToolbarPress(sender: any) {
  // A fresh touchDown starts an independent click even on the same button.
  if (sender === self.mistakeToolbarButton) {
    self.cardLinkMarkRelease = undefined
    return
  }
  if (sender.view !== self.mistakeToolbarButton) return
  const open = !!self.cardMistakePanel?.side
  if (Number(sender.state) === 1) {
    self.cardLinkMarkRelease = undefined
    self.answerToolbarTapStartedAt = Date.now()
    if (!open) openSideFeedback()
  }
  if (self.cardMistakePanel?.side) {
    if (Number(sender.state) >= 3 && self.cardMistakePanel.drag?.sender === sender) self.cardLinkMarkRelease = sender.view
    onCardMistakeDrag(sender, open)
  }
}

export async function onMistakeToolbarClick(sender?: UIButton): Promise<void> {
  // Some hosts dispatch touchUpInside after the recognizer has already finished.
  if (sender && sender === self.cardLinkMarkRelease) {
    self.cardLinkMarkRelease = undefined
    return
  }
  if (sender && (sender !== self.mistakeToolbarButton || self.answerToolbar?.hidden)) return
  if (self.answerToolbar && !self.answerToolbar.hidden) {
    if (!self.cardMistakePanel) openSideFeedback()
    else if (!self.cardMistakePanel.busy && !self.cardMistakePanel.drag) collapseCardMistakePanel(self,self.cardMistakePanel)
    return
  }
  await markSelectedQuestions()
}

export async function executeCardMenuCommand(command: CardMenuCommandId, noteID: string, owner: any = self): Promise<{ cancelled?: boolean }> {
  const studyView = Application.sharedInstance().studyController(owner.window)?.view
  const host = (studyView as any)?.window || studyView
  const anchor = command === 'markMistake' && host ? cardMistakeAnchor(owner, noteID, host) : undefined
  hideAnswerToolbar(owner)
  const resolveNode = (target: CardMenuTarget): NodeNote => {
    const note = MN.db.getNoteById(target.noteID)
    if (!note) throw new Error("目标卡片已不存在")
    return new NodeNote(note, target.notebookID)
  }
  return runCardMenuCommand(command, noteID, {
    notebookID: currentNotebookId,
    resolve(id) {
      const notebookID = currentNotebookId()
      if (!notebookID) throw new Error("请先打开卡片所在学习集")
      const notebook = MN.db.getNotebookById(notebookID)
      if (!notebookContainsNote(notebook, MN.db.getNoteById(id))) throw new Error("菜单卡片不属于当前学习集，请重新打开卡片菜单")
      const target = {noteID:id,notebookID}
      const question=resolveNode(target)
      if (command === "markMistake") {
        const rootID=sourceMindMapId(notebookID,question)
        const scopes=answerOnlyBindingScopes(loadBindings())
        if(scopes.has(notebookID)||scopes.has(bindingKey(notebookID,rootID)))throw new Error("答案脑图中的卡片不能标记为原题错题")
        const stored=bindingForSource(notebookID,rootID), answerTarget=stored&&effectiveAnswerTarget(stored)
        const allowed=filterMistakeAnswerCards([question],{
          target:answerTarget,notebookId:notebookID,rootNodeId:rootID,
          parentOf:node=>node.parentNode,colorOf:node=>node.note?.colorIndex,
          isIndexedAnswer:node=>Boolean(answerTarget&&findAnswerByReference(answerTarget,String(node.note?.noteId??"").trim(),nodeIdentifier(node)))
        })
        if(!allowed.length)throw new Error("该卡片被识别为答案卡，请在原题上标记错题")
      }
      return target
    },
    findAnswer: target => findCurrentAnswer(true, resolveNode(target), false, owner),
    currentLevel: target => mistakeRecordForSourceQuestion(resolveNode(target), target.notebookID)?.level,
    async showFeedback(target, level, submit) {
      if (!host || !anchor) throw new Error('无法取得目标卡片的位置，请重新点选该卡片后打开标错命令')
      const question = resolveNode(target)
      return showCardMistakePanel(owner, host, anchor, question.title?.trim() || '未命名卡片', level, submit,
        nextLevel => reviewResultHint(mistakeRecordForSourceQuestion(question, target.notebookID), nextLevel, loadMatcherSettings().mistakeReviewCurves), undefined, target.notebookID)
    },
    async mark(target, feedback) {
      const record = await markQuestionAsMistake(resolveNode(target), target.notebookID, feedback.level, feedback.reason, true)
      if (!record) throw new Error("该卡片未能标记为错题")
      const historyId = mistakeReasonHistoryId(record)
      if (!historyId) throw new Error("错题反馈记录缺失，请重新选择等级")
      notifyWorkbenchDataChanged(owner, record)
      return { recordId: record.recordId, historyId, level: feedback.level }
    },
    async supplementReason(_target, reason, receipt) {
      const updated = await supplementMistakeReasonById(receipt.recordId, reason, receipt.historyId)
      notifyWorkbenchDataChanged(owner, updated)
    }
  })
}

function notifyBindingSettingsChanged(): void {
  try {
    ;(globalThis as any).__MNAM_SCENE_WORKBENCH_GLOBAL__?.notify(self, "nativeBindingsChanged")
    self.webController?.webView?.evaluateJavaScript(
      "typeof window.__onNativeBindingsChanged==='function'&&window.__onNativeBindingsChanged()",
      () => undefined
    )
  } catch {
    // The settings page will fetch a fresh snapshot when it opens.
  }
}

export { notifyWorkbenchDataChanged }

export interface AnswerWorkbenchCandidate {
  id: string
  title: string
  path: string
  html: string
}

export interface AnswerWorkbenchData {
  questionTitle: string
  sourceNotebookTitle: string
  answerNotebookTitle?: string
  status: "ready" | "unbound" | "not-found"
  candidates: AnswerWorkbenchCandidate[]
}

export function answerWorkbenchData(questionOverride?: NodeNote): AnswerWorkbenchData {
  const resolved = resolveAnswerLookupContext(questionOverride)
  if (resolved.error !== undefined) throw new Error(resolved.error)
  const { question, lookupQuestion, mistakeContext, sourceNotebookId, answerTarget, questionTitle, titles, path } = resolved
  if (!answerTarget) {
    return {
      questionTitle,
      sourceNotebookTitle: notebookTitle(sourceNotebookId),
      status: "unbound",
      candidates: []
    }
  }
  // 工作台是同步桥接命令，不做整库重建；仅剔除已删除的答案卡，
  // 避免一张失效卡片让整个 candidates 组装（含卡片 HTML 渲染）中断。
  const matches = findAnswersForQuestion(answerTarget, lookupQuestion, titles, path)
    .filter(answerNoteExists)
  if (!matches.length) {
    const colorHint = subcardColorHint(answerTarget, lookupQuestion.note?.colorIndex)
    if (colorHint) throw new Error(colorHint)
  }
  return {
    questionTitle,
    sourceNotebookTitle: notebookTitle(sourceNotebookId),
    answerNotebookTitle: scopedBindingEnabled()
      ? targetTitle(answerTarget)
      : notebookTitle(answerTarget.notebookId),
    status: matches.length ? "ready" : "not-found",
    candidates: matches.map(answer => ({
      id: answer.noteId,
      title: answer.titles[0] || "答案卡片",
      path: answer.pathTitles.filter(Boolean).join(" › "),
      html: answerCardHtml(answer, questionTitle)
    }))
  }
}

export async function answerWorkbenchDataWithIndexRecovery(): Promise<AnswerWorkbenchData | { cancelled: true }> {
  const resolved = resolveAnswerLookupContext()
  if (resolved.error !== undefined) throw new Error(resolved.error)
  try {
    return answerWorkbenchData(resolved.question)
  } catch (error) {
    const recovery = await recoverAnswerIndexError(error, {
      notebookId: resolved.sourceNotebookId, question: resolved.lookupQuestion, target: resolved.answerTarget
    })
    if (recovery === undefined) throw error
    if (recovery === "refreshed" && currentNotebookId() === resolved.questionNotebookId) return answerWorkbenchData(resolved.question)
    return { cancelled: true }
  }
}

export async function onMistakeLinkToolbarClick(): Promise<void> {
  hideAnswerToolbar()
  try {
    const notebookId = currentNotebookId()
    const question = selectedQuestion()
    if (!notebookId || !question) return showHUD("请先选中一张题目或错题卡片")
    await openLinkedMistakeOrSource(question, notebookId)
  } catch (error) {
    captureDiagnosticError(error, "生命周期")
    showHUD(`卡片跳转失败：${describeError(error)}`, 5)
  }
}

export async function refreshCurrentIndex(): Promise<void> {
  const questionNotebookId = currentNotebookId()
  if (!questionNotebookId) return showHUD("请先打开题目脑图")
  const source = sourceMindMap()
  if (scopedBindingEnabled() && !source) return showHUD("请先选中当前脑图中的任一卡片")
  const storedTarget = bindingForSource(questionNotebookId, source?.rootNodeId)
  const answerTarget = storedTarget && effectiveAnswerTarget(storedTarget)
  if (!answerTarget) return showHUD("当前脑图尚未绑定答案脑图")
  if (answerTarget.designatedAnswer === "subcard" && answerTarget.selectionMode !== "mixed") {
    return showHUD("子卡片答案直接读取当前脑图，无需刷新索引", 3)
  }
  HUDController.show("正在重建答案索引，请稍候…")
  await delay(0.08)
  let result
  try {
    result = await refreshIndex(answerTarget)
  } finally {
    HUDController.hidden()
  }
  const warning = result.brokenLinks || result.skippedCards
    ? `；忽略 ${result.brokenLinks} 个失效引用、${result.skippedCards} 张异常卡片`
    : ""
  showHUD(`答案索引已刷新：${result.indexedCards} 张卡片${warning}`, 4)
}

export async function unbindCurrent(): Promise<void> {
  const questionNotebookId = currentNotebookId()
  if (!questionNotebookId) return showHUD("请先打开题目脑图")
  const source = sourceMindMap()
  if (scopedBindingEnabled() && !source) return showHUD("请先选中当前脑图中的任一卡片")
  const bindings = loadBindings()
  // 分辨绑定实际存放在哪个键上：scoped 键（当前脑图）还是笔记本级键（整个学习集）。
  const scopedTarget = source?.rootNodeId
    ? getBinding(bindings, questionNotebookId, source.rootNodeId)
    : undefined
  const exactScopedTarget = scopedTarget && source?.rootNodeId
    ? normalizeBinding(bindings[bindingKey(questionNotebookId, source.rootNodeId)])
    : undefined
  const notebookLevel = normalizeBinding(bindings[questionNotebookId])
  const storedTarget = scopedBindingEnabled()
    ? exactScopedTarget ?? notebookLevel
    : notebookLevel ?? exactScopedTarget ?? scopedTarget
  const answerTarget = storedTarget && effectiveAnswerTarget(storedTarget)
  if (!answerTarget) return showHUD("当前脑图没有绑定")
  const result = await popup({
    title: "解除绑定",
    message: scopedBindingEnabled()
      ? `题目脑图：${source?.title || "当前脑图"}\n答案脑图：${targetTitle(answerTarget)}`
      : `题目学习集：${notebookTitle(questionNotebookId)}\n答案学习集：${notebookTitle(answerTarget.notebookId)}`,
    buttons: ["取消", "解除绑定"],
    canCancel: true,
    multiLine: true
  })
  if (result.buttonIndex !== 1) return
  // 键删除与实际存储位置对称，避免残留键继续回退生效造成"假解除"（P3-8）：
  // - 未开启 scoped：解除整个学习集 = 笔记本级键 + 全部 scoped 键一并移除；
  // - 开启 scoped：删除 scoped 键后，笔记本级键仍会作为回退绑定当前脑图，
  //   必须一并移除——否则 HUD 报已解除、答案仍按回退匹配（假解除）。
  if (!scopedBindingEnabled()) {
    removeBindingScope(bindings, questionNotebookId)
  } else {
    if (exactScopedTarget && source?.rootNodeId) {
      removeBinding(bindings, questionNotebookId, source.rootNodeId)
    }
    if (notebookLevel) {
      removeBinding(bindings, questionNotebookId)
      showHUD("已解除当前脑图的答案绑定（笔记本级回退绑定一并移除）")
      saveBindings(bindings)
      clearIndex(answerTarget)
      return
    }
  }
  saveBindings(bindings)
  clearIndex(answerTarget)
  showHUD("已解除当前脑图的答案绑定")
}

export async function openMenu(): Promise<void> {
  const questionNotebookId = currentNotebookId()
  if (!questionNotebookId) return showHUD("请先打开一个脑图")
  const source = sourceMindMap()
  const answerTarget = bindingForSource(questionNotebookId, source?.rootNodeId)
  const scoped = scopedBindingEnabled()
  const binding = answerTarget
    ? scoped ? targetTitle(answerTarget) : notebookTitle(answerTarget.notebookId)
    : "未绑定"
  // 标签→动作映射表：增删菜单项不再依赖魔法索引
  const menuActions: Array<[string, () => void | Promise<void>]> = [
    ["查找当前卡片答案", () => runSafely(findCurrentAnswer)],
    ["标记错题级别", () => onMistakeToolbarClick()],
    ["错题统计与到期复习", () => openMistakeReviewCenter()],
    ["打开错题浏览窗口", () => { (self as any).toggleWebPanel?.() }],
    ["定位当前错题原题", async () => {
      const question = selectedQuestion()
      if (!question) showHUD("请先选中一张题目或错题卡片")
      else await openLinkedMistakeOrSource(question, questionNotebookId)
    }],
    ["刷新错题分类索引", () => repairAndOrganizeMistakes()],
    [scoped ? "绑定/更换具体答案脑图" : "绑定/更换答案学习集", () => runSafely(bindAnswerNotebook)],
    ["刷新答案索引", () => runSafely(refreshCurrentIndex)],
    [`设置匹配方式：${matchingModeLabel(answerTarget)}`, () => runSafely(configureAnswerMatching)],
    ["检查插件更新", () => checkForUpdates(true, self)],
    ["从链接安装更新", () => installUpdateFromLink()],
    ["查看更新状态", () => showUpdateStatus()],
    ["解除当前答案绑定", () => runSafely(unbindCurrent)]
  ]
  const result = await select(
    menuActions.map(([label]) => label),
    "答案匹配",
    `当前答案绑定：${binding}`,
    true
  )
  const action = menuActions[result.index]?.[1]
  if (action) await action()
}

/** 集中激活既有观察器和后台服务；卡片侧边按钮开关不影响这些服务。 */
function activatePluginRuntime(): void {
  eventObservers.remove()
  eventObservers.add()
  scheduleAutomaticUpdateCheck(self)
  scheduleTelemetryReport()
  scheduleMistakeReviewReminder()
  startMistakeReminderTimer()
}

function activatePluginAfterMigration(): void {
  if (self.mistakeMigrationReady) return
  self.mistakeMigrationReady = true
  activatePluginRuntime()
}

export const lifecycle = defineLifecycleHandlers({
  instanceMethods: {
    sceneWillConnect() {
      recordRuntimeState("生命周期", "sceneWillConnect 开始")
      self.addon = {
        key: __MN_CHANNEL__ === "beta" ? "cardlink-beta" : "cardlink",
        title: __MN_CHANNEL__ === "beta" ? "CardLink Beta" : "CardLink"
      }
      self.cardLinkClosingPopup = undefined
      self.lastClickedNote = undefined
      self.answerToolbar = createAnswerToolbar()
      self.answerToolbarShownAt = 0
      self.answerToolbarNoteId = undefined
      self.answerToolbarTargetRect = undefined
      self.mistakeMigrationReady = false
      eventObservers.remove()
      // Startup only restores the normal plugin services. Legacy-tag detection
      // is deliberately deferred until the user explicitly opens the web panel.
      activatePluginAfterMigration()
      void remindFormalBetaConflict()
      recordRuntimeState("生命周期", "sceneWillConnect 完成")
    },
    notebookWillOpen(notebookId: string) {
      if (self.cardMistakePanel) closeCardMistakePanel(self)
      hideAnswerToolbar()
      self.cardLinkSideBook = undefined
      self.cardLinkMarkRelease = undefined
      recordRuntimeState("生命周期", "notebookWillOpen 开始", `openedNotebookId=${notebookId}`)
      if (self.mistakeMigrationReady) {
        eventObservers.remove()
        eventObservers.add()
      }
      ensureMnutilsEntrance()
      void completePendingNoteNavigation(notebookId)
      const generation = self.cardLinkReviewNotebookGeneration = Number(self.cardLinkReviewNotebookGeneration || 0) + 1
      const owner = self
      resetNotebookReasons(owner, notebookId)
      void delay(0.15).then(() => {
        if (owner.cardLinkReviewNotebookGeneration !== generation) return
        void sceneErrorReasons(owner, notebookId)
        if (owner === self) restoreReviewModeToolbar()
      })
      recordRuntimeState("生命周期", "notebookWillOpen 调度完成", `openedNotebookId=${notebookId}`)
    },
    notebookWillClose() {
      recordRuntimeState("生命周期", "notebookWillClose 开始")
      self.cardLinkReviewNotebookGeneration = Number(self.cardLinkReviewNotebookGeneration || 0) + 1
      resetNotebookReasons(self)
      suspendReviewModeToolbar()
      closeMnutilsQuickMenu()
      removeMnutilsEntrance()
      eventObservers.remove()
      self.cardLinkClosingPopup = undefined
      self.lastClickedNote = undefined
      self.answerToolbarNoteId = undefined
      self.answerToolbarTargetRect = undefined
      hideAnswerToolbar()
      closeAnswerCard()
      closeNotebookPicker()
      closeMistakeLevelPicker()
      closeCardMistakePanel(self)
      recordRuntimeState("生命周期", "notebookWillClose 完成")
    },
    sceneDidDisconnect() {
      recordRuntimeState("生命周期", "sceneDidDisconnect 开始")
      self.cardLinkReviewNotebookGeneration = Number(self.cardLinkReviewNotebookGeneration || 0) + 1
      resetNotebookReasons(self)
      eventObservers.remove()
      removeMnutilsEntrance()
      destroyAnswerToolbar()
      clearIndex()
      closeAnswerCard()
      closeNotebookPicker()
      closeMistakeLevelPicker()
      closeCardMistakePanel(self)
      discardReviewMode()
      stopMistakeReminderTimer()
      recordRuntimeState("生命周期", "sceneDidDisconnect 完成")
    }
  },
  classMethods: {
    applicationWillEnterForeground() {
      if (!self.mistakeMigrationReady) return
      recordRuntimeState("生命周期", "applicationWillEnterForeground 开始")
      scheduleAutomaticUpdateCheck(self)
      scheduleTelemetryReport()
      scheduleMistakeReviewReminder()
      recordRuntimeState("生命周期", "applicationWillEnterForeground 完成")
    },
    addonWillDisconnect() {
      closeCardMistakePanel(self)
      removeMnutilsEntrance()
      destroyAnswerToolbar()
      clearIndex()
    }
  }
})

export {
  ensureMnutilsEntrance, onMnutilsEntranceClick, onMnutilsEntranceLongPress, onMnutilsEntrancePan,
  onMnutilsQuickMenuDismiss, onMnutilsQuickMenuWindowTap, onMnutilsQuickMenuOpenPanel, onMnutilsQuickMenuFilter,
  onMnutilsQuickMenuSelectAll, onMnutilsQuickMenuToggleQuestion, onMnutilsQuickMenuToggleBranch,
  onMnutilsQuickMenuStart,
  onMnutilsQuickMenuModePress
}
export {
  onReviewModeControlPress,
  onReviewModeWrite,
  onReviewModeControlRelease,
  onReviewModeControlHover,
  onReviewModeResult,
  onReviewModeHistory, onReviewModeMark, onReviewModeExpand, onReviewModeBranch, onReviewModeQueuePick, onReviewModeToolbarResult, onReviewModeReason,
  onReviewModeExit,
  onReviewModeIndex,
  onReviewModeNext,
  onReviewModePrevious,
  startReviewMode
}

export const handlers = defineEventHandlers<(typeof events)[number]>({
  onProcessNewExcerpt,
  onPopupMenuOnNote(sender) {
    if (self.window !== MN.currentWindow) return
    const note = sender.userInfo?.note
    const winRect = (sender.userInfo as any).winRect
    closeCardMistakePanel(self)
    self.cardLinkMarkRelease = undefined
    self.cardLinkPopupGeneration = (self.cardLinkPopupGeneration || 0) + 1
    self.cardLinkClosingPopup = undefined
    self.lastClickedNote = note
    self.answerToolbarNoteId = note?.noteId
    self.answerToolbarTargetRect = parsePopupWinRect(winRect)
    if (!isCardToolbarEnabled()) return
    const notebookId = currentNotebookId()
    const existingMistake = note && notebookId
      ? mistakeRecordForSourceQuestion(new NodeNote(note, notebookId), notebookId)
      : undefined
    self.cardLinkSideBook = notebookId
    updateMistakeToolbarTitle(Boolean(existingMistake))
    showAnswerToolbar(winRect)
  },
  async onClosePopupMenuOnNote() {
    if (self.window !== MN.currentWindow) return
    const shownAt = self.answerToolbarShownAt
    // Keep the visual anchor for one late selector only. The SDK event,
    // never this snapshot, identifies the target of the command.
    const generation = self.cardLinkPopupGeneration
    self.cardLinkClosingPopup = self.answerToolbarNoteId
      ? { id: self.answerToolbarNoteId, rect: self.answerToolbarTargetRect, until: Date.now() + 500 } : undefined
    await delay(0.15)
    if (self.cardLinkPopupGeneration !== generation) return
    if (shownAt !== self.answerToolbarShownAt) return
    if (self.cardMistakePanel) return
    // 第一次按钮轻点可能关闭宿主卡片菜单；给长按识别器保留完整按压窗口。
    if (Date.now() - Number(self.answerToolbarTapStartedAt || 0) < 500) return
    if (isCurrentNotePopupStillVisible()) return
    self.answerToolbarNoteId = undefined
    self.answerToolbarTargetRect = undefined
    hideAnswerToolbar()
  }
})

export function queryAddonCommandStatus() {
  return currentNotebookId()
    ? { image: "logo.png", object: self, selector: "openMenu:", checked: false }
    : null
}
