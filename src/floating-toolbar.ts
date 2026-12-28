import { bindSideDrag, closeCardMistakePanel, stopToolbarObservation } from './card-mistake-panel'
import { MN } from "marginnote"
import { clSideCreateNative, clSideTitle } from './card-side-native'
import { loadMatcherSettings } from "./settings"

const BUTTON_WIDTH = 106
const TOOLBAR_HEIGHT = 84

export function createAnswerToolbar(): UIView {
  destroyAnswerToolbar()
  const {root: toolbar, answer: answerButton, mark: mistakeButton} = clSideCreateNative(self)
  const answerLongPress = new UILongPressGestureRecognizer(self, "onAnswerToolbarLongPress:")
  answerLongPress.minimumPressDuration = 0.55
  answerLongPress.cancelsTouchesInView = false
  answerButton.addGestureRecognizer(answerLongPress)
  self.answerToolbarButton = answerButton
  self.answerToolbarLongPressGesture = answerLongPress
  self.mistakeToolbarButton = mistakeButton
  bindSideDrag(self, mistakeButton, 'onMistakeToolbarPress:')
  toolbar.hidden = true
  return toolbar
}

function parseWinRect(winRect: string): {
  x: number
  y: number
  width: number
  height: number
} | undefined {
  try {
    const values = JSON.parse(`[${winRect.replace(/[{}]/g, "")}]`) as number[]
    if (values.length !== 4 || values.some(value => !Number.isFinite(value))) return
    return { x: values[0], y: values[1], width: values[2], height: values[3] }
  } catch {
    return
  }
}

export function showAnswerToolbar(winRect: string): void {
  if (!loadMatcherSettings().cardToolbarEnabled) return
  const rect = parseWinRect(winRect)
  if (!rect || !self.answerToolbar) return

  const studyFrame = MN.studyController.view.frame
  const cardX = rect.x - studyFrame.x
  const cardY = rect.y - studyFrame.y
  const gap = 8
  const rightX = cardX + rect.width + gap
  const leftX = cardX - BUTTON_WIDTH - gap
  let x =
    rightX + BUTTON_WIDTH <= studyFrame.width - gap
      ? rightX
      : Math.max(gap, Math.min(leftX, studyFrame.width - gap - BUTTON_WIDTH))
  // Leave a continuous path from the flag to both columns on split screens.
  const room = Math.min(268, studyFrame.width - BUTTON_WIDTH - gap)
  if (Math.max(x, studyFrame.width - x - BUTTON_WIDTH) < Math.min(room, 236)) {
    x = x < (studyFrame.width - BUTTON_WIDTH) / 2 ? studyFrame.width - BUTTON_WIDTH - room : room
  }
  const maxY = Math.max(gap, studyFrame.height - TOOLBAR_HEIGHT - gap)
  const y = Math.max(
    gap,
    Math.min(maxY, cardY + (rect.height - TOOLBAR_HEIGHT) / 2)
  )

  stopToolbarObservation(self)
  self.answerToolbar.frame = { x, y, width: BUTTON_WIDTH, height: TOOLBAR_HEIGHT }
  if (self.cardMistakePanel?.side) closeCardMistakePanel()
  self.answerToolbar.hidden = false
  if (!self.answerToolbar.superview) {
    MN.studyController.view.addSubview(self.answerToolbar)
  }
  self.answerToolbarShownAt = Date.now()
}

export function cardMistakeAnchor(owner: any, noteID: string, host: any): { x: number; y: number; width: number; height: number } | undefined {
  // A cold scene page can finish loading after ClosePopupMenuOnNote.
  const cached = owner.answerToolbarNoteId === noteID ? owner.answerToolbarTargetRect
    : owner.cardLinkMenuAnchor?.id === noteID ? owner.cardLinkMenuAnchor.rect : undefined
  if (cached) return host === owner.window ? { ...cached } : { ...cached, x: cached.x - host.frame.x, y: cached.y - host.frame.y }
  const study = Application.sharedInstance().studyController(owner.window)
  const map = study?.notebookController?.mindmapView
  const entry = (Array.from(map?.selViewLst ?? []) as any[]).find(item => String(item?.note?.note?.noteId ?? item?.note?.noteId ?? '') === noteID)
  const view = entry?.view ?? entry
  if (!view?.superview || !view.bounds || typeof view.convertRectToView !== 'function') return
  try {
    const rect = view.convertRectToView(view.bounds, host)
    if ([rect?.x, rect?.y, rect?.width, rect?.height].every(Number.isFinite) && rect.width > 0 && rect.height > 0) return rect
  } catch {}
}

export function updateMistakeToolbarTitle(isExistingMistake: boolean): void {
  if (self.mistakeToolbarButton) clSideTitle(self.mistakeToolbarButton, isExistingMistake ? "复习结果" : "标记错题")
}

export function hideAnswerToolbar(owner: any = self): void {
  stopToolbarObservation(owner)
  owner.cardLinkMarkRelease = undefined
  if (owner.answerToolbar) owner.answerToolbar.hidden = true
  if (owner.cardMistakePanel?.side) closeCardMistakePanel(owner)
}

export function destroyAnswerToolbar(): void {
  stopToolbarObservation(self)
  self.cardLinkMarkRelease = undefined
  const toolbar = self.answerToolbar
  if (toolbar?.superview) toolbar.removeFromSuperview()
  self.answerToolbar = undefined
  self.answerToolbarButton = undefined
  self.answerToolbarLongPressGesture = undefined
  self.mistakeToolbarButton = undefined
  if (self.cardMistakePanel?.side) closeCardMistakePanel()
}
