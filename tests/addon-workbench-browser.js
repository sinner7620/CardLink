// Load before the packaged app.js in a local test document. No native calls.
const records = Array.from({ length: 436 }, (_, index) => ({
  recordId: String(index), sourceTitle: "题目 " + index, sourceNotebookTitle: "测试",
  nextReviewAt: new Date(Date.now() + (index + 2) * 86400000).toISOString(),
  noteAvailable: true, level: index % 3, reviewCount: 0, history: []
}))
const dashboard = {
  version: "test", reviewAlgorithm: window.internal ? "fixed" : "fsrs", manualTodayIds: [],
  matching: { mistakeListDisplay: "autoHide", debugModeEnabled: true, debugAiAnalysisEnabled: !window.internal },
  mistakes: { records, recordsComplete: true, totalCount: records.length, categories: [], customCategories: [] }
}
const calls = [], sizesSent = []
const append = document.body.appendChild.bind(document.body)
document.body.appendChild = node => {
  const prefix = "mnaddon://bridge?payload="
  if (!node.src?.startsWith(prefix)) return append(node)
  const { command, requestId, payload: args } = JSON.parse(decodeURIComponent(node.src.slice(prefix.length)))
  calls.push(command)
  if (command === "resetPanelFrame") sizesSent.push(args?.size)
  const payload = command === "dashboard" ? dashboard :
    command === "mistakeDetail" ? { record: records[0], questionHtml: "<p>预览正文</p><script>window.__mnMountCardPreview=()=>null</script>", answerStatus: "deferred", answers: [] } :
    command === "setDebugMode" ? { enabled: false } : null
  queueMicrotask(() => window.__MN_WEB_BRIDGE_RECEIVE_FN__(JSON.stringify({ requestId, payload })))
  return node
}

const one = selector => document.querySelector(selector)
const button = label => [...document.querySelectorAll("button")].find(b => b.textContent.trim().startsWith(label))
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function until(fn, label) {
  for (let i = 0; i < 200; i++) {
    if (fn()) return
    await wait(20)
  }
  throw Error(label)
}
async function testWorkbench() {
  await until(() => one(".mistakeDrawerEdge"), "错题本")
  const edge = one(".mistakeDrawerEdge")
  const detail = one(".mistakeDetailStage")
  const sidebar = one(".mistakeSidebar")
  const width = detail.offsetWidth
  const start = edge.getBoundingClientRect().left
  // Synthetic events have no platform pointer capture.
  edge.setPointerCapture = () => {}
  const pointer = (type, x) => edge.dispatchEvent(new PointerEvent(type, {
    bubbles: true, pointerId: 1, isPrimary: true, clientX: x, button: 0
  }))
  pointer("pointerdown", start)
  const sizes = new Set()
  const distance = Math.min(200,start - 4)
  for (const delta of [1,2,3,4,5,6].map(i => Math.round(distance*i/6))) {
    pointer("pointermove", start - delta)
    await wait(50)
    sizes.add(detail.offsetWidth)
    if (Math.abs(sidebar.getBoundingClientRect().right - edge.getBoundingClientRect().left - 12) > 2) throw Error("手柄偏移")
    if (Math.abs(edge.getBoundingClientRect().left - start + delta) > 2) throw Error("拖动偏移 " + [delta,start,edge.getBoundingClientRect().left,edge.parentElement.className,edge.parentElement.style.cssText])
  }
  pointer("pointerup", start - distance)
  await until(() => edge.ariaExpanded === "false" && detail.offsetWidth > width, "收起")
  await wait(400)
  pointer("pointerdown", 4)
  pointer("pointerup", 4)
  edge.click()
  await until(() => edge.ariaExpanded === "true" && detail.offsetWidth === width, "展开")
  if (sizes.size !== 1) throw Error("拖动时反复排版 " + sizes.size)
  const flat = el => {
    const style = getComputedStyle(el)
    if (style.filter !== "none" || style.textShadow !== "none" || style.boxShadow !== "none") throw Error("发光 " + el.className + [style.filter,style.textShadow,style.boxShadow])
  }
  flat(one(".mistakeItem .level"))
  const clicked = performance.now()
  one(".mistakeItem").click()
  await until(() => one(".mistakeDetailSurface iframe")?.contentDocument?.body?.innerText.includes("预览正文"), "预览正文")
  const previewMs = performance.now() - clicked
  if (calls.filter(c => c === "mistakeDetail").length !== 1) throw Error("重复预览")
  window.dispatchEvent(new CustomEvent("cardlink:scene-ready",{detail:false}))
  await wait(30)
  one('button[aria-label="手写作答"]').click()
  await until(() => calls.includes("openMistakeHandwriting"), "详情手写未连接")
  button("待复习").click()
  await until(() => button("已逾期"), "固定复习")
  button("已逾期").click()
  await until(() => button("已逾期").ariaPressed === "true", "空队列")
  button("未到期").click()
  await until(() => one(".dueReviewItem"), "首批")
  const rows = document.querySelectorAll(".dueReviewItem").length
  if (rows > 32 || !button("未到期").textContent.includes("436")) throw Error("队列不完整")
  one(".reviewHandwriteAction").click()
  await until(() => calls.filter(c=>c==="openMistakeHandwriting").length===2,"队列手写未连接")
  flat(one(".dueReviewSummary .level"))
  for (const el of document.querySelectorAll(".dueReviewItem:first-child .reviewResults button")) {
    if (getComputedStyle(el).textShadow !== "none") throw Error("复习文字发光")
  }
  one(".reviewFilterToggle").click()
  await until(() => one(".reviewLevelSegments button"), "等级筛选")
  one(".reviewLevelSegments button").click()
  await until(() => one(".reviewFilterCount")?.textContent === "146", "过滤到146")
  one(".reviewLevelSegments button").click()
  await until(() => !one(".reviewFilterCount") && one(".level1"), "清空等级")
  const capsule = () => {
    const style = getComputedStyle(one(".settingsCapsule"))
    return [style.position,style.backgroundColor,style.borderRadius,style.top,style.height].join("/")
  }
  const reviewStyle = capsule()
  button("设置").click()
  await until(() => one(".settingsGroup"), "设置")
  if (capsule() !== reviewStyle) throw Error("导航差异 " + capsule() + " " + reviewStyle)
  button("关于插件").click()
  await until(() => button("退出调试模式") && button("导出运行日志"), "日志入口")
  if (Boolean(button("开发测试")) !== window.internal) throw Error("开发项")
  if (window.internal) {
    button("开发测试").click()
    await until(() => button("启用 AI 分析") && button("FSRS 智能复习"), "内部能力")
  } else if (/AI 分析|FSRS/.test(document.body.innerText) || calls.some(c => /^(fsrs|harness)/i.test(c))) throw Error("调试功能泄漏")
  // WebPanelController.openSizePresets forwards the native corner tap.
  window.dispatchEvent(new Event("cardlink:window-size"))
  await until(() => button("预设1"), "窗口预设")
  button("预设1").click()
  await until(() => sizesSent.some(s => s?.width === 480 && s.height === 540), "应用紧凑预设")
  document.querySelector(".sceneSizeFooter button:last-child")?.click()
  button("退出调试模式").click()
  await until(() => !button("退出调试模式"), "退出调试")
  button("总览").click()
  await until(() => one(".overviewPage"), "概览")
  await wait(120)
  const page = one(".overviewPage")
  const rect = page.getBoundingClientRect()
  const overflow = [...page.children].filter(c => c.getBoundingClientRect().right > rect.right + 1 || c.scrollWidth > c.clientWidth + 1)
  if (page.scrollWidth > page.clientWidth + 1 || overflow.length || Math.abs(rect.width - page.parentElement.clientWidth)>2) throw Error("概览宽度 " + [rect.width,page.clientWidth,page.scrollWidth,page.parentElement.clientWidth,...overflow.map(e=>e.className)])
  return { rows, dragWidths: [...sizes], width, previewMs, overview: rect.width, internal:window.internal }
}
testWorkbench().then(data => window.result = "PASS " + JSON.stringify(data),
  error => window.result = "FAIL " + error + " " + document.body.innerText.slice(0, 140))
