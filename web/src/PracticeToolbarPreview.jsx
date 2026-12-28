import React, { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { reviewToolbarAction, reviewToolbarCount, reviewToolbarLayout } from "../../src/review-toolbar-layout"
import { REVIEW_CURVES, reviewResultHint } from "../../src/mistake-domain"
import { groupedReviewRows, reviewBreadcrumbs } from "../../src/review-queue"
import { UI_COLORS } from "../../src/ui-tokens"
import "./ui/practice-toolbar-preview.css"
import logoIcon from "../../assets/logo.png"
import answerIcon from "../../assets/review-toolbar/answer.png"
import categoryIcon from "../../assets/review-toolbar/category.png"
import collapseIcon from "../../assets/review-toolbar/collapse.png"
import exitIcon from "../../assets/review-toolbar/exit.png"
import forwardIcon from "../../assets/review-toolbar/forward.png"
import historyIcon from "../../assets/review-toolbar/history.png"
import markIcon from "../../assets/review-toolbar/mark.png"
import nextIcon from "../../assets/review-toolbar/next.png"
import previousIcon from "../../assets/review-toolbar/previous.png"

const TOOLBAR_ICONS = {
  plugin: logoIcon,
  answer: answerIcon,
  category: categoryIcon,
  collapse: collapseIcon,
  exit: exitIcon,
  forward: forwardIcon,
  history: historyIcon,
  mark: markIcon,
  next: nextIcon,
  previous: previousIcon,
}
const ICON_FILES = {
  plugin: "logo.png",
  answer: "answer.png",
  category: "category.png",
  collapse: "collapse.png",
  exit: "exit.png",
  forward: "forward.png",
  history: "history.png",
  mark: "mark.png",
  next: "next.png",
  previous: "previous.png",
}
const LEVEL_COLORS = [UI_COLORS.level0, UI_COLORS.level1, UI_COLORS.level2]
const LEVEL_OPTIONS = [
  { id: "0", label: "不会", days: "+1 天" },
  { id: "1", label: "不熟", days: "+3 天" },
  { id: "2", label: "掌握", days: "+7 天" },
]
// 与 src/error-reasons.ts DEFAULT_ERROR_REASONS 保持一致。
const ERROR_REASONS = [
  { key: "concept", label: "概念不清" },
  { key: "formula", label: "公式遗忘" },
  { key: "approach", label: "思路受阻" },
  { key: "calculation", label: "计算失误" },
  { key: "reading", label: "审题遗漏" },
  { key: "time", label: "时间不足" },
]
const PROGRESS_CIRCUMFERENCE = 26 * Math.PI
const TOTAL_QUESTIONS = 12
const MODE_OPTIONS = [
  { id: "practice-mindmap", label: "做题 · 脑图内书写", purpose: "practice", writingMode: "mindmap" },
  { id: "practice-annotation", label: "做题 · 批注窗口书写", purpose: "practice", writingMode: "annotation" },
  { id: "review-mindmap", label: "复习 · 脑图内书写", purpose: "review", writingMode: "mindmap" },
  { id: "review-annotation", label: "复习 · 批注窗口书写", purpose: "review", writingMode: "annotation" },
]
const ORIENTATION_OPTIONS = [{ id: "horizontal", label: "横向" }, { id: "vertical", label: "纵向" }]
const RECORD_OPTIONS = [
  { id: "none", label: "未记录" },
  ...LEVEL_OPTIONS.map(level => ({ id: level.id, label: level.label })),
]
const QUESTION_SOURCES = [
  ["基本概念题", "偏导与连续", "1994数一"],
  ["极值问题", "条件极值", "2002数一 · 条件极值"],
  ["多元微分", "方向导数", "26版660第239题 · 方向导数"],
  ["隐函数", "高阶偏导", "2010数一 · 隐函数二阶偏导"],
  ["重积分", "变量替换", "2018数一 · 二重积分换元"],
  ["曲线积分", "格林公式", "2006数一 · 格林公式（第441题）"],
  ["无穷级数", "幂级数收敛域", "2003数一 · 幂级数收敛域（第461题）"],
  ["线性代数", "矩阵的秩", "2023数一 · 矩阵的秩（第481题）"],
  ["概率统计", "数字特征", "2005数一 · 数字特征（第141题）"],
  ["微分方程", "一阶线性方程", "2012数一 · 一阶线性方程（第211题）"],
  ["多元微分", "全微分", "2015数一 · 全微分（第251题）"],
  ["极限与连续", "数列极限", "2019数一 · 数列极限（第291题）"],
]
const QUESTION_ITEMS = QUESTION_SOURCES.map(([section, topic, title], index) => ({
  sourceNoteId: `q${index + 1}`,
  sourceNotebookId: "questions",
  sourceNotebookTitle: "多元微分",
  sourceRootNodeId: "root",
  sourceRootTitle: "考研真题",
  sourceAncestors: [
    { id: `section-${section}`, title: section },
    { id: `topic-${section}-${topic}`, title: topic },
  ],
  sourceTitle: title,
}))

/** 与 src/review-mode.ts sourceLayout 相同的文字宽度和分段宽度。 */
function measureTextWidth(title, fontSize) {
  return Array.from(title).reduce((sum, char) => sum + (/[^\x00-\x7f]/.test(char) ? fontSize : fontSize * 0.56), 0)
}
function buildSourceLayout(crumbs) {
  let width = 0
  const entries = crumbs.map((crumb, index) => {
    const size = Math.max(26, measureTextWidth(crumb.title, 13) + 6)
    const x = width
    width += size + 10
    return { title: crumb.title, index, x, width: size }
  })
  return { entries, width: Math.max(0, width - 10) }
}

/** 展开底板与工具条连成一体：外缘 20 圆角，内侧交界只加很小的过渡圆角。 */
function splitBackdropPath(width, height, toolbarHeight, side, legEdge) {
  const r = 20
  const fillet = 6
  if (side === "right") {
    const left = legEdge
    return [
      `M ${r} 0`, `H ${width - r}`, `A ${r} ${r} 0 0 1 ${width} ${r}`,
      `V ${height - r}`, `A ${r} ${r} 0 0 1 ${width - r} ${height}`,
      `H ${left + r}`, `A ${r} ${r} 0 0 1 ${left} ${height - r}`,
      `V ${toolbarHeight + fillet}`, `Q ${left} ${toolbarHeight} ${left - fillet} ${toolbarHeight}`,
      `H ${r}`, `A ${r} ${r} 0 0 1 0 ${toolbarHeight - r}`, `V ${r}`, `A ${r} ${r} 0 0 1 ${r} 0`, "Z",
    ].join(" ")
  }
  const right = legEdge
  return [
    `M ${r} 0`, `H ${width - r}`, `A ${r} ${r} 0 0 1 ${width} ${r}`,
    `V ${toolbarHeight - r}`, `A ${r} ${r} 0 0 1 ${width - r} ${toolbarHeight}`,
    `H ${right + fillet}`, `Q ${right} ${toolbarHeight} ${right} ${toolbarHeight + fillet}`,
    `V ${height - r}`, `A ${r} ${r} 0 0 1 ${right - r} ${height}`,
    `H ${r}`, `A ${r} ${r} 0 0 1 0 ${height - r}`, `V ${r}`, `A ${r} ${r} 0 0 1 ${r} 0`, "Z",
  ].join(" ")
}

/** 按 src/review-mode.ts mountAnnotationControls 的控件顺序和元素构建。 */
function buildControls({ purpose, writingMode, index, total, recordLevel, categoryExpanded }) {
  const action = reviewToolbarAction({ purpose, writingMode })
  const hasMistake = purpose === "practice" && recordLevel !== "none"
  const controls = [
    { title: "打开 CardLink", icon: "plugin", enabled: true, role: "plugin" },
    { title: `第 ${index + 1} 题，共 ${total} 题`, icon: null, enabled: true, role: "index" },
    { title: "上一题", icon: "previous", enabled: index > 0, role: "previous" },
    { title: action.title, icon: action.icon, enabled: true, role: "next" },
    { title: "查找当前卡片答案", icon: "answer", enabled: true, role: "answer" },
    { title: categoryExpanded ? "收起分类" : "分类索引", icon: categoryExpanded ? "collapse" : "category", enabled: true, role: "expand" },
    { title: purpose === "practice" ? "结束做题" : "退出复习", icon: "exit", enabled: true, role: "exit" },
  ]
  if (writingMode === "annotation") {
    controls.splice(5, 0, { title: "历史作答", icon: "history", enabled: true, role: "history" })
  }
  if (purpose === "practice") {
    const feedback = {
      title: hasMistake ? "复习反馈" : "标记错题",
      icon: hasMistake ? "next" : "mark",
      enabled: true,
      role: "mark",
    }
    if (writingMode === "annotation") controls.splice(3, 1, feedback)
    else controls.splice(4, 0, feedback)
  }
  return controls
}

function IndexControl({ control, purpose, recordLevel, completed, total }) {
  const record = purpose === "practice" && recordLevel !== "none" ? Number(recordLevel) : undefined
  const colored = record !== undefined
  const diskFill = purpose === "practice" ? (colored ? LEVEL_COLORS[record] : "#ffffff") : "transparent"
  const progressColor = colored ? "#ffffff" : "#787880"
  const trackColor = colored ? "rgba(255,255,255,.35)" : "#e5e7eb"
  const progress = total > 0 ? Math.min(1, Math.max(0, completed / total)) : 0
  return (
    <span className="ptp-index" aria-hidden="true">
      <svg className="ptp-ring" viewBox="0 0 32 32">
        <circle cx="16" cy="16" r="16" fill={diskFill} />
        <circle cx="16" cy="16" r="13" fill="none" stroke={trackColor} strokeWidth="2.5" />
        <circle cx="16" cy="16" r="13" fill="none" stroke={progressColor} strokeWidth="2.5"
          strokeDasharray={String(PROGRESS_CIRCUMFERENCE)}
          strokeDashoffset={String(PROGRESS_CIRCUMFERENCE * (1 - progress))} />
      </svg>
      <b style={{ color: colored ? "#ffffff" : "#172033" }}>{control.number}</b>
    </span>
  )
}

export default function PracticeToolbarPreview({ onClose }) {
  const [modeId, setModeId] = useState("practice-mindmap")
  const [orientation, setOrientation] = useState("horizontal")
  const [current, setCurrent] = useState(2)
  const [completedQuestions, setCompletedQuestions] = useState(() => new Set([1, 2, 3]))
  const [questionRecords, setQuestionRecords] = useState({})
  const [sessionFeedback, setSessionFeedback] = useState({})
  const [resultsVisible, setResultsVisible] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [branch, setBranch] = useState(undefined)
  const [selectedReason, setSelectedReason] = useState(undefined)
  const [dialog, setDialog] = useState(null)
  const [resultPopup, setResultPopup] = useState(null)
  const [historyAttempt, setHistoryAttempt] = useState(0)
  const [hud, setHud] = useState(null)
  const stageRef = useRef(null)
  const startedAtRef = useRef(Date.now())
  const [stageSize, setStageSize] = useState({ width: 720, height: 420 })

  useEffect(() => {
    function onKeyDown(event) {
      if (event.key !== "Escape") return
      if (dialog) setDialog(null)
      else if (resultPopup) setResultPopup(null)
      else if (resultsVisible) setResultsVisible(false)
      else if (branch !== undefined) setBranch(undefined)
      else if (expanded) setExpanded(false)
      else onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onClose, dialog, resultPopup, resultsVisible, branch, expanded])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage || typeof ResizeObserver === "undefined") return
    function measure() {
      const rect = stage.getBoundingClientRect()
      setStageSize({ width: Math.round(rect.width), height: Math.round(rect.height) })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!hud) return
    const timer = setTimeout(() => setHud(value => value?.id === hud.id ? null : value), hud.durationMs)
    return () => clearTimeout(timer)
  }, [hud])

  const mode = MODE_OPTIONS.find(option => option.id === modeId) || MODE_OPTIONS[0]
  const purpose = mode.purpose
  const writingMode = mode.writingMode
  const horizontal = orientation === "horizontal"
  const item = QUESTION_ITEMS[current - 1]
  const crumbs = useMemo(() => reviewBreadcrumbs(item), [item])
  const sourceLayout = useMemo(() => buildSourceLayout(crumbs), [crumbs])
  const record = questionRecords[current]
  const recordLevel = record === undefined ? "none" : String(record.level)
  const index = current - 1
  const controls = useMemo(
    () => buildControls({ purpose, writingMode, index, total: TOTAL_QUESTIONS, recordLevel, categoryExpanded: expanded }),
    [purpose, writingMode, index, recordLevel, expanded],
  ).map((control, position) => control.role === "index" ? { ...control, number: index + 1, position } : { ...control, position })
  const count = reviewToolbarCount({ purpose, writingMode })
  const baseLimits = { width: Math.max(0, stageSize.width - 20), height: Math.max(0, stageSize.height - 20) }
  const collapsedLayout = reviewToolbarLayout(horizontal, false, 0, baseLimits, count)
  const collapsedShellWidth = collapsedLayout.width + 8
  const collapsedShellHeight = collapsedLayout.height + 8
  const baseStageHeight = window.matchMedia?.("(max-width: 600px)")?.matches ? 380 : 420
  const anchorLeft = Math.max(12, Math.round((stageSize.width - collapsedShellWidth) / 2))
  const anchorTop = Math.max(24, Math.round((baseStageHeight - collapsedShellHeight) / 2))
  const limits = {
    width: Math.max(0, stageSize.width - anchorLeft - 16),
    height: Math.max(0, stageSize.height - anchorTop - 16),
    coreWidth: collapsedLayout.mainWidth,
  }
  const layout = reviewToolbarLayout(horizontal, expanded, sourceLayout.width, limits, count)

  const dropdownActive = resultsVisible || branch !== undefined
  // 横向时：等级选择位置与宽度固定为未展开分类时的主工具条（插件图标到退出）；
  // 只有分类索引的分支下拉落在分类路径下方。
  const detailWidth = horizontal
    ? (resultsVisible ? (expanded ? Math.max(0, layout.sourceX - 4) : layout.width) : expanded ? Math.max(0, layout.width - layout.sourceX) : layout.width)
    : Math.min(252, Math.max(0, stageSize.width - anchorLeft - (layout.mainWidth + 8) - 24))
  const detailX = horizontal
    ? (resultsVisible ? 0 : expanded ? layout.sourceX : 0)
    : layout.mainWidth + 12
  const detailY = horizontal ? layout.height + 6 : 46

  const feedbackRows = resultsVisible
    ? [
        ...["不会", "不熟", "掌握"].map((name, level) => ({
          kind: "question", title: record ? `${name} ${reviewResultHint(record, level, REVIEW_CURVES)}` : name, index: level, depth: 0,
        })),
        ...(purpose === "review" ? [{ kind: "question", title: "跳过", index: -1, depth: 0 }] : []),
      ]
    : []
  const branchCrumb = branch !== undefined ? crumbs[branch] : undefined
  const branchRows = !resultsVisible && branchCrumb ? groupedReviewRows(QUESTION_ITEMS, item, branchCrumb) : []
  const rows = resultsVisible ? feedbackRows : branchRows
  const annotationFeedback = writingMode === "annotation" && resultsVisible
  const pendingFeedbackLevel = annotationFeedback ? sessionFeedback[current]?.level : undefined

  let rowY = 5
  const laidRows = rows.map(row => {
    const y = rowY
    rowY += row.kind === "heading" ? 24 : 34
    return { ...row, y }
  })
  const gradeWidth = resultsVisible && horizontal ? detailWidth - Math.min(164, detailWidth * 0.48) : detailWidth
  const reasonWidth = resultsVisible && horizontal ? Math.min(164, detailWidth * 0.48) : detailWidth
  const reasonHeight = resultsVisible ? 24 + ERROR_REASONS.length * 32 : 0
  const gradeHeight = rows.reduce((height, row) => height + (row.kind === "heading" ? 24 : 34), 10)
  const bodyHeight = horizontal ? Math.max(gradeHeight, reasonHeight) : gradeHeight + reasonHeight
  const detailHeight = dropdownActive ? Math.min(horizontal ? 260 : Math.max(0, layout.height - detailY), bodyHeight) : 0

  const sourceHeaderVisible = !horizontal && resultsVisible
  const verticalSourceStripVisible = !horizontal && expanded && !resultsVisible
  const horizontalSourceStripVisible = horizontal && expanded
  // 横向展开分类索引后，等级选择仍沿主工具条左侧固定宽度延伸，分支下拉在分类路径下方延伸。
  const splitBottomShell = horizontal && expanded && dropdownActive
  const splitSide = splitBottomShell ? (resultsVisible ? "left" : "right") : ""
  let contentWidth = layout.width
  let contentHeight = layout.height
  if (dropdownActive || sourceHeaderVisible || verticalSourceStripVisible) {
    contentWidth = Math.max(contentWidth, detailX + detailWidth)
  }
  if (dropdownActive) {
    contentHeight = Math.max(contentHeight, detailY + detailHeight)
  }
  const shellWidth = splitBottomShell ? layout.width + 8 : contentWidth + 8
  const shellHeight = splitBottomShell
    ? layout.height + 8 + detailHeight + 8
    : contentHeight + 8
  const splitPath = splitBottomShell
    ? splitBackdropPath(shellWidth, shellHeight, layout.height + 8, splitSide, splitSide === "left" ? detailWidth + 8 : detailX)
    : ""
  const exitTitle = purpose === "practice" ? "结束做题" : "退出复习"

  function showHud(message, seconds = 2) {
    setHud({ id: `${Date.now()}-${Math.random()}`, message, durationMs: Math.max(1200, seconds * 1000) })
  }
  function resetTransient() {
    setResultsVisible(false)
    setBranch(undefined)
    setSelectedReason(undefined)
  }
  function goToQuestion(number) {
    const target = Math.max(1, Math.min(TOTAL_QUESTIONS, number))
    const feedback = sessionFeedback[target]
    setCurrent(target)
    setResultsVisible(false)
    setBranch(undefined)
    setSelectedReason(feedback?.reason)
  }
  function finishSession(completedSet = completedQuestions, overridePurpose = purpose) {
    const elapsed = Math.max(1, Math.ceil((Date.now() - startedAtRef.current) / 60000))
    resetTransient()
    setDialog(null)
    if (overridePurpose === "practice") {
      setResultPopup({
        title: "本次做题结果",
        message: `队列 ${TOTAL_QUESTIONS} 道 · 已完成 ${completedSet.size} 道\n用时约 ${elapsed} 分钟`,
      })
      return
    }
    const levels = [0, 1, 2].map(level => Object.values(questionRecords).filter(value => value.level === level).length)
    const visited = Math.max(completedSet.size, current)
    setResultPopup({
      title: "本次复习结果",
      message: `队列 ${TOTAL_QUESTIONS} 道 · 已查看 ${visited} 道\n用时约 ${elapsed} 分钟\n不会 ${levels[0]} · 不熟 ${levels[1]} · 掌握 ${levels[2]}`,
    })
  }
  function acknowledgeResult() {
    setResultPopup(null)
    setCurrent(1)
    setCompletedQuestions(new Set())
    setSessionFeedback({})
    resetTransient()
    setExpanded(false)
    startedAtRef.current = Date.now()
  }
  function advance(nextCompleted = completedQuestions) {
    if (current >= TOTAL_QUESTIONS) {
      finishSession(nextCompleted)
      return
    }
    setCurrent(value => Math.min(TOTAL_QUESTIONS, value + 1))
    resetTransient()
  }
  function completeCurrent() {
    const nextCompleted = new Set(completedQuestions)
    nextCompleted.add(current)
    setCompletedQuestions(nextCompleted)
    return nextCompleted
  }
  function chooseGrade(level) {
    const nextCompleted = completeCurrent()
    if (level === -1) {
      advance(nextCompleted)
      return
    }
    const previous = questionRecords[current]
    const nextRecord = { level, reviewCount: previous?.level === level ? (previous.reviewCount || 0) + 1 : 0 }
    setQuestionRecords(values => ({ ...values, [current]: nextRecord }))
    setSessionFeedback(values => ({ ...values, [current]: { level, reason: selectedReason } }))
    if (purpose === "practice" && writingMode === "annotation") {
      resetTransient()
      showHud("已选择等级，请点批注窗口右上角“下一题”保存后继续", 5)
      return
    }
    advance(nextCompleted)
  }
  function handleNext() {
    if (purpose === "practice") {
      const nextCompleted = completeCurrent()
      advance(nextCompleted)
      return
    }
    if (completedQuestions.has(current)) {
      advance(completedQuestions)
      return
    }
    setBranch(undefined)
    if (resultsVisible) setResultsVisible(false)
    else {
      setResultsVisible(true)
      if (!horizontal) setExpanded(false)
    }
  }
  function toggleMark() {
    if (purpose !== "practice") return
    setBranch(undefined)
    setResultsVisible(value => !value)
    if (!horizontal) setExpanded(false)
  }
  function toggleExpand() {
    const next = !expanded
    setExpanded(next)
    setResultsVisible(false)
    setSelectedReason(undefined)
    setBranch(next && !horizontal ? 0 : undefined)
  }
  function clickCrumb(position) {
    setResultsVisible(false)
    setBranch(previous => previous === position ? undefined : position)
  }
  function clickDropdownRow(row) {
    if (row.kind === "heading") return
    if (resultsVisible) {
      chooseGrade(row.index)
      return
    }
    if (row.index === current - 1) {
      showHud("当前正在作答这道题", 2)
      return
    }
    goToQuestion(row.index + 1)
  }
  function clickIndexRow(entry) {
    setDialog(null)
    if (entry.edit) {
      setResultsVisible(true)
      setBranch(undefined)
      if (!horizontal) setExpanded(false)
      return
    }
    goToQuestion(entry.index + 1)
  }
  function handleControl(control) {
    switch (control.role) {
      case "plugin":
        onClose()
        break
      case "index":
        setDialog({ kind: "select" })
        break
      case "previous":
        if (current > 1) goToQuestion(current - 1)
        break
      case "next":
        handleNext()
        break
      case "mark":
        toggleMark()
        break
      case "answer":
        setDialog({ kind: "answer" })
        break
      case "history":
        setHistoryAttempt(0)
        setDialog({ kind: "history" })
        break
      case "expand":
        toggleExpand()
        break
      case "exit":
        finishSession()
        break
      default:
        break
    }
  }
  function changeMode(nextId) {
    setModeId(nextId)
    resetTransient()
    setExpanded(false)
    setDialog(null)
    setResultPopup(null)
    setHud(null)
    setSessionFeedback({})
    startedAtRef.current = Date.now()
  }
  function changeOrientation(next) {
    setOrientation(next)
    setResultsVisible(false)
    setSelectedReason(undefined)
    setBranch(expanded ? (next === "vertical" ? 0 : undefined) : undefined)
  }
  function setCurrentRecord(nextId) {
    setQuestionRecords(values => {
      const next = { ...values }
      if (nextId === "none") delete next[current]
      else {
        const level = Number(nextId)
        const previous = values[current]
        next[current] = { level, reviewCount: previous?.level === level ? previous.reviewCount : 0 }
      }
      return next
    })
    setSessionFeedback(values => {
      if (!(current in values)) return values
      const next = { ...values }
      delete next[current]
      return next
    })
  }
  function setCompletedCount(value) {
    setCompletedQuestions(new Set(Array.from({ length: value }, (_, position) => position + 1)))
  }

  const selectEntries = [
    ...QUESTION_ITEMS.map((question, position) => ({ index: position, label: `${position + 1}. ${question.sourceTitle}${completedQuestions.has(position + 1) ? " ✅" : ""}` })),
    ...(sessionFeedback[current] ? [{ index: TOTAL_QUESTIONS, edit: true, label: "查看／修改本题反馈" }] : []),
  ]

  const dropdownContent = <div className="ptp-dropdown-scroll">
    <div className="ptp-dropdown-content" style={{ height: `${bodyHeight}px` }}>
      {laidRows.map((row, position) => {
        const inset = 8 + Math.min(row.depth, 5) * 10
        if (row.kind === "heading") {
          return <span className="ptp-menu-heading" key={`heading-${position}`}
            style={{ left: `${inset}px`, top: `${row.y}px`, width: `${detailWidth - inset - 8}px`, height: "24px" }}>{row.title}</span>
        }
        const selected = !resultsVisible && row.index === index
        const completed = completedQuestions.has(row.index + 1)
        const title = !resultsVisible ? (selected ? `当前 · ${row.title}` : row.title) : row.title
        const highlighted = resultsVisible && pendingFeedbackLevel !== undefined && row.index === pendingFeedbackLevel
        const color = selected ? UI_COLORS.accent : "#172033"
        const background = resultsVisible
          ? (highlighted ? "rgba(14, 141, 253, .16)" : "transparent")
          : selected ? "rgba(14, 141, 253, .2)" : completed ? "rgba(48, 209, 88, .2)" : "transparent"
        return <button type="button" key={`row-${position}`} className="ptp-menu-row"
          style={{
            left: `${inset}px`, top: `${row.y}px`, width: `${Math.max(0, gradeWidth - inset - 8)}px`, height: "32px",
            color, background,
          }}
          onClick={() => clickDropdownRow(row)}>{title}</button>
      })}
      {resultsVisible && <div className="ptp-reason-area"
        style={{
          left: `${horizontal ? gradeWidth : 0}px`, top: `${horizontal ? 0 : gradeHeight}px`,
          width: `${reasonWidth}px`, height: `${reasonHeight}px`,
        }}>
        <span className="ptp-reason-label">错因（可选，选后点等级提交）</span>
        {ERROR_REASONS.map((reason, position) => {
          const selected = selectedReason?.key === reason.key
          return <button type="button" key={reason.key} className="ptp-reason-row"
            style={{
              left: "8px", top: `${24 + position * 32}px`, width: `${reasonWidth - 16}px`, height: "30px",
              background: selected ? "rgba(14, 141, 253, .16)" : "transparent",
            }}
            onClick={() => setSelectedReason(selected ? undefined : reason)}>
            {selected ? `✓ ${reason.label}` : reason.label}
          </button>
        })}
      </div>}
    </div>
  </div>

  return createPortal(
    <div className="ptp-overlay" onClick={onClose}>
      <section className="ptp-panel" role="dialog" aria-modal="true" aria-labelledby="ptp-title" onClick={event => event.stopPropagation()}>
        <header className="ptp-header">
          <div>
            <h2 id="ptp-title">做题模式工具条预览</h2>
            <p>按 <code>src/review-mode.ts</code>、<code>review-toolbar-layout.ts</code>、<code>quick-menu-surface.ts</code> 与 <code>review-queue.ts</code> 还原</p>
          </div>
          <button type="button" className="ptp-close" aria-label="关闭工具条预览" onClick={onClose}>×</button>
        </header>
        <div className="ptp-body">
          <div className="ptp-options">
            <div className="ptp-field">
              <span>模式与书写方式</span>
              <div className="ptp-choices">
                {MODE_OPTIONS.map(option => <button type="button" key={option.id}
                  className={`ptp-choice ${option.id === modeId ? "selected" : ""}`}
                  aria-pressed={option.id === modeId} onClick={() => changeMode(option.id)}>{option.label}</button>)}
              </div>
            </div>
            <div className="ptp-field">
              <span>方向（由最近窗口边缘决定）</span>
              <div className="ptp-choices">
                {ORIENTATION_OPTIONS.map(option => <button type="button" key={option.id}
                  className={`ptp-choice ${option.id === orientation ? "selected" : ""}`}
                  aria-pressed={option.id === orientation} onClick={() => changeOrientation(option.id)}>{option.label}</button>)}
              </div>
            </div>
            <div className="ptp-field">
              <span>本题错题记录（反馈提示与做题序号）</span>
              <div className="ptp-choices">
                {RECORD_OPTIONS.map(option => <button type="button" key={option.id}
                  className={`ptp-choice ${option.id === recordLevel ? "selected" : ""}`}
                  aria-pressed={option.id === recordLevel} onClick={() => setCurrentRecord(option.id)}>{option.label}</button>)}
              </div>
            </div>
            <div className="ptp-field">
              <div className="ptp-field-head"><span>当前题号</span><b>第 {current} / {TOTAL_QUESTIONS} 题</b></div>
              <div className="ptp-range-field">
                <input type="range" min="1" max={TOTAL_QUESTIONS} step="1" value={current} aria-label="当前题号"
                  onChange={event => goToQuestion(Number(event.target.value))} />
              </div>
            </div>
            <div className="ptp-field">
              <div className="ptp-field-head"><span>本轮已完成进度</span><b>{completedQuestions.size} / {TOTAL_QUESTIONS} 题</b></div>
              <div className="ptp-range-field">
                <input type="range" min="0" max={TOTAL_QUESTIONS} step="1" value={completedQuestions.size} aria-label="本轮已完成进度"
                  onChange={event => setCompletedCount(Number(event.target.value))} />
              </div>
            </div>
          </div>

          <div className="ptp-stage" ref={stageRef}
            style={{ minHeight: `${Math.max(baseStageHeight, anchorTop + shellHeight + 24)}px` }}>
            <div className="ptp-stage-meta">
              <span>模拟画布 · 按源码布局计算</span>
              <span>{count} 个控件 · {Math.round(shellWidth)} × {Math.round(shellHeight)} px</span>
            </div>
            <div className={`ptp-shell ${splitBottomShell ? `is-split is-split-${splitSide}` : ""}`} role="toolbar" aria-label="做题模式工具条（预览）"
              style={{ left: `${anchorLeft}px`, top: `${anchorTop}px`, width: `${shellWidth}px`, height: `${shellHeight}px` }}>
              <div className="ptp-backdrop" aria-hidden="true" />
              {splitBottomShell && <svg className="ptp-split-backdrop"
                viewBox={`0 0 ${shellWidth} ${shellHeight}`} preserveAspectRatio="none" aria-hidden="true">
                <path d={splitPath} fill="rgba(247, 248, 250, .78)" stroke="rgba(148, 163, 184, .65)" strokeWidth=".75"
                  vectorEffect="non-scaling-stroke" />
              </svg>}
              <div className="ptp-toolbar-surface" style={{ width: `${layout.width + 8}px`, height: `${layout.height + 8}px` }}>
                <div className="ptp-controls" style={{ width: `${layout.width}px`, height: `${layout.height}px` }}>
                  {controls.map((control, position) => {
                    const frame = layout.buttons[position]
                    const isIndex = control.role === "index"
                    const disabled = !control.enabled
                    const restingAlpha = control.position === 2 && index === 0 ? 0.28 : 1
                    const openActive = (control.role === "expand" && expanded) ||
                      (control.role === "mark" && resultsVisible) ||
                      (control.role === "next" && purpose !== "practice" && resultsVisible)
                    return <button type="button" key={`${control.role}-${position}`}
                      className={`ptp-control ${openActive ? "is-open" : ""}`}
                      style={{
                        left: `${frame.x}px`,
                        top: `${frame.y}px`,
                        width: `${frame.width}px`,
                        height: `${frame.height}px`,
                        opacity: restingAlpha,
                      }}
                      disabled={disabled}
                      aria-haspopup={control.role === "index" ? "dialog" : undefined}
                      aria-expanded={control.role === "expand" ? expanded : control.role === "mark" || control.role === "next" ? resultsVisible : undefined}
                      title={control.title}
                      aria-label={control.title}
                      onClick={() => handleControl(control)}>
                      {isIndex
                        ? <IndexControl control={control} recordLevel={recordLevel} purpose={purpose}
                            completed={completedQuestions.size} total={TOTAL_QUESTIONS} />
                        : <img className={control.icon === "plugin" ? "ptp-logo" : "ptp-icon"}
                            src={TOOLBAR_ICONS[control.icon]} alt="" draggable="false" />}
                    </button>
                  })}
                  {horizontalSourceStripVisible && <div className="ptp-source-strip" aria-label="分类路径"
                    style={{ left: `${layout.sourceX}px`, width: `${layout.sourceWidth}px`, height: `${layout.height}px` }}>
                    <div className="ptp-source-track" style={{ width: `${sourceLayout.width}px`, height: `${layout.height}px` }}>
                      {sourceLayout.entries.map(entry => <React.Fragment key={entry.index}>
                        <button type="button" className={`ptp-crumb ${branch === entry.index ? "selected" : ""}`}
                          style={{ left: `${entry.x}px`, top: `${(layout.height - 28) / 2}px`, width: `${entry.width}px`, height: "28px" }}
                          onClick={() => clickCrumb(entry.index)}>{entry.title}</button>
                        {entry.index < sourceLayout.entries.length - 1 && <span className="ptp-crumb-arrow" aria-hidden="true"
                          style={{ left: `${entry.x + entry.width}px`, top: `${(layout.height - 28) / 2}px` }}>›</span>}
                      </React.Fragment>)}
                    </div>
                  </div>}
                </div>
              </div>
              {verticalSourceStripVisible && <div className="ptp-source-strip ptp-source-strip-vertical" aria-label="分类路径"
                style={{ left: `${4 + detailX}px`, top: "4px", width: `${detailWidth}px`, height: "44px" }}>
                <div className="ptp-source-track" style={{ width: `${sourceLayout.width}px`, height: "44px" }}>
                  {sourceLayout.entries.map(entry => <React.Fragment key={entry.index}>
                    <button type="button" className={`ptp-crumb ${branch === entry.index ? "selected" : ""}`}
                      style={{ left: `${entry.x}px`, top: "8px", width: `${entry.width}px`, height: "28px" }}
                      onClick={() => clickCrumb(entry.index)}>{entry.title}</button>
                    {entry.index < sourceLayout.entries.length - 1 && <span className="ptp-crumb-arrow" aria-hidden="true"
                      style={{ left: `${entry.x + entry.width}px`, top: "8px" }}>›</span>}
                  </React.Fragment>)}
                </div>
              </div>}
              {sourceHeaderVisible && <div className="ptp-source-header"
                style={{ left: `${4 + detailX}px`, top: "4px", width: `${detailWidth}px`, height: "44px" }}>
                <span>{item.sourceTitle || `第 ${current} 题`}</span>
              </div>}
              {dropdownActive && (splitBottomShell
                ? <div className="ptp-dropdown-surface" aria-hidden="true"
                    style={{ left: `${detailX}px`, top: `${layout.height + 8}px`, width: `${detailWidth + 8}px`, height: `${detailHeight + 8}px` }}>
                    <div className="ptp-dropdown" role="menu" aria-label={resultsVisible ? "选择反馈" : "题目列表"}
                      style={{ left: "4px", top: "4px", width: `${detailWidth}px`, height: `${detailHeight}px` }}>
                      {dropdownContent}
                    </div>
                  </div>
                : <div className="ptp-dropdown" role="menu" aria-label={resultsVisible ? "选择反馈" : "题目列表"}
                    style={{ left: `${4 + detailX}px`, top: `${4 + detailY}px`, width: `${detailWidth}px`, height: `${detailHeight}px` }}>
                    {dropdownContent}
                  </div>)}
            </div>

            {hud && <div className="ptp-hud" role="status">{hud.message}</div>}

            {dialog?.kind === "select" && <div className="ptp-native-backdrop" onClick={() => setDialog(null)}>
              <div className="ptp-native-dialog" role="dialog" aria-label={purpose === "practice" ? "选择做题题目" : "选择复习题目"}
                onClick={event => event.stopPropagation()}>
                <strong>{purpose === "practice" ? "选择做题题目" : "选择复习题目"}</strong>
                <small>当前第 {current} 题，共 {TOTAL_QUESTIONS} 题</small>
                <div className="ptp-native-list">
                  {selectEntries.map(entry => <button type="button" key={entry.edit ? "edit-feedback" : entry.index}
                    className="ptp-native-row" onClick={() => clickIndexRow(entry)}>{entry.label}</button>)}
                </div>
                <button type="button" className="ptp-native-cancel" onClick={() => setDialog(null)}>取消</button>
              </div>
            </div>}

            {dialog?.kind === "answer" && <div className="ptp-native-backdrop" onClick={() => setDialog(null)}>
              <div className="ptp-answer-window" role="dialog" aria-label="实时答案" onClick={event => event.stopPropagation()}>
                <header>
                  <div><strong>{item.sourceTitle} · 标准答案</strong><small>答案脑图 › 标准答案</small></div>
                  <button type="button" aria-label="关闭答案窗口" onClick={() => setDialog(null)}>×</button>
                </header>
                <div className="ptp-answer-body">
                  <h3>实时答案</h3>
                  <p>两个偏导数存在，既不是函数在该点连续的充分条件，也不是必要条件。</p>
                  <div className="ptp-answer-note">实际插件会从原题脑图当前绑定的答案脑图读取完整答案卡片。</div>
                </div>
              </div>
            </div>}

            {dialog?.kind === "history" && <div className="ptp-native-backdrop" onClick={() => setDialog(null)}>
              <div className="ptp-history-window" role="dialog" aria-label="历史作答" onClick={event => event.stopPropagation()}>
                <header>
                  <strong>历史作答</strong>
                  <div>
                    <button type="button" disabled>从当前批注继续</button>
                    <button type="button" onClick={() => setDialog(null)}>关闭</button>
                  </div>
                </header>
                <main>
                  <aside>
                    {[
                      { title: "第 2 次", level: "不熟", date: "2026-12-20", reason: "计算失误", checked: "已查看答案" },
                      { title: "第 1 次", level: "不会", date: "2026-12-18", reason: "概念不清", checked: "未查看答案" },
                    ].map((attempt, position) => <button type="button" key={attempt.title}
                      className={`ptp-history-attempt ${position === historyAttempt ? "selected" : ""}`}
                      onClick={() => setHistoryAttempt(position)}>
                      <strong>{attempt.title} <em>{attempt.level}</em></strong>
                      <small>{attempt.date}</small>
                      <small>{attempt.reason}</small>
                      <small>{attempt.checked}</small>
                    </button>)}
                  </aside>
                  <section>
                    <h3>{historyAttempt === 0 ? "第 2 次" : "第 1 次"}作答</h3>
                    <p>{historyAttempt === 0 ? "批注内容：对条件极值建立拉格朗日函数，代入边界后得到本题结论。" : "批注内容：偏导数存在与连续性的反例分析。"}</p>
                  </section>
                </main>
              </div>
            </div>}

            {resultPopup && <div className="ptp-alert-backdrop">
              <div className="ptp-alert" role="alertdialog" aria-modal="true" aria-label={resultPopup.title}>
                <strong>{resultPopup.title}</strong>
                <p>{resultPopup.message}</p>
                <button type="button" onClick={acknowledgeResult}>完成</button>
              </div>
            </div>}
          </div>

          <div>
            <div className="ptp-specs" aria-label="当前控件顺序">
              {controls.map((control, position) => <span className="ptp-spec" key={`${control.role}-${position}`}>
                <b>{position + 1}</b>
                {control.title}
                {control.icon && <small>· {ICON_FILES[control.icon]}</small>}
                {!control.enabled && <em>禁用</em>}
              </span>)}
            </div>
          </div>
          <p className="ptp-notes">
            颜色与尺寸取自源码：控件 44、序号环 30（圆环半径 13、描边 2.5）、图标 20（插件图标 22）、外壳圆角 20、边距 4，
            底色 <code>#f7f8fa</code> 78% 并带 0.75 描边与 <code>0 4 10</code> 阴影。反馈/分类下拉按
            <code>mountReviewDropdown</code> 的面板、等级加间隔、错因与分支列表还原；分类展开、题号选择、结果弹窗与 HUD 对应源码行为。
            未包含真实批注保存、答案索引写入、拖动收球与真机手势。
          </p>
        </div>
      </section>
    </div>,
    document.body,
  )
}
