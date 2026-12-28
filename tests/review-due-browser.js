// Vite library test entry. Run with #baseline to measure the unbounded version.
import bridge from "../web/src/lib/mnBridge"
import { previewSend } from "../web/src/lib/previewBridge"
import "../web/src/main.jsx"

const calls = []
const records = Array.from({ length: 436 }, (_, i) => ({
  recordId: String(i), sourceTitle: "原题 " + i, noteAvailable: true,
  level: i % 3, reviewCount: 0, history: [], sourceNotebookTitle: "测试",
  nextReviewAt: new Date(Date.now() + (i + 2) * 86400000).toISOString()
}))
bridge.send = async (command, payload) => {
  calls.push([command, payload])
  if (command === "dashboard") {
    const data = await previewSend(command)
    data.reviewAlgorithm = "fixed"
    Object.assign(data.mistakes, { records, recordsComplete: true, totalCount: records.length })
    return data
  }
  if (command === "mistakeDetail" || command === "mistakeQuestion") return { questionHtml: "<p>题目</p><script>window.__mnMountCardPreview=()=>null</script>", record: records[payload.recordId] }
  return null
}

const one = selector => document.querySelector(selector)
const rows = () => document.querySelectorAll("[data-review-id]")
const button = label => [...document.querySelectorAll("button")].find(b => b.textContent.trim().startsWith(label))
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function until(fn, label) {
  for (let i = 0; i < 150; i++) {
    if (fn()) return fn()
    await wait(20)
  }
  throw Error(label)
}
async function run() {
  ;(await until(() => button("待复习"), "入口")).click()
  ;(await until(() => button("已逾期"), "状态")).click()
  await until(() => button("已逾期").ariaPressed === "true" && !rows().length, "0")
  const start = performance.now()
  button("未到期").click()
  await until(() => rows().length, "首屏")
  const page = one(".reviewPage")
  const height = page.scrollHeight
  const metrics = { ms: performance.now() - start, rows: rows().length, nodes: page.querySelectorAll("*").length, height }
  if (location.hash === "#baseline") return metrics
  if (metrics.rows > 32 || !button("未到期").textContent.includes("436")) throw Error(JSON.stringify(metrics))
  const first = rows()[0]
  first.querySelector(".reviewHistoryAction").click()
  await until(() => first.querySelector(".reviewHistory"), "历史")
  first.querySelector(".reviewLocateAction").click()
  await until(() => calls.some(([cmd,p]) => cmd === "openSource" && p.recordId === "0"), "定位")
  first.querySelector(".questionFoldButton").click()
  await until(() => first.querySelector(".reviewQuestion"), "单题")
  const second = rows()[1]
  const preview = row => row.querySelector(".reviewQuestion iframe")
  const reads = id => calls.filter(([cmd,p]) => cmd === "mistakeQuestion" && p.recordId === id).length
  second.querySelector(".questionFoldButton").click()
  await until(() => preview(first) && preview(second), "两题预览")
  const firstFrame = preview(first), secondFrame = preview(second)
  const previousReads = [reads("0"), reads("1")]
  window.dispatchEvent(new CustomEvent("cardlink:annotation-saved", {detail:{ recordId:"0" }}))
  await until(() => reads("0") > previousReads[0] && preview(first) && preview(first) !== firstFrame, "批注更新")
  if (preview(second) !== secondFrame) throw Error("无关预览被重载")
  second.querySelector(".questionFoldButton").click()
  await until(() => !preview(second), "折叠第二题")
  second.querySelector(".questionFoldButton").click()
  await until(() => preview(second), "重开第二题")
  metrics.annotationReads = [reads("0") - previousReads[0], reads("1") - previousReads[1]]
  if (metrics.annotationReads.join() !== "1,0") throw Error("批注重读次数 " + metrics.annotationReads)
  one('[aria-label="展开全部题目"]').click()
  await until(() => one('[aria-label="收起全部题目"]'), "全部")
  one('[aria-label="收起全部题目"]').click()
  await until(() => !one(".reviewQuestion"), "收起")
  const edge = rows()[rows().length - 1]
  edge.style.minHeight = "1400px"
  edge.querySelector("button").focus()
  await until(() => rows().length > metrics.rows, "键盘跨批")
  edge.style.minHeight = ""
  const count = rows().length
  const tall = rows()[count - 2]
  tall.style.minHeight = "1800px"
  page.scrollTop = tall.offsetTop
  await wait(150)
  if (rows().length !== count) throw Error("提前加载")
  tall.style.minHeight = ""
  await until(() => rows().length > count, "高度缩短后继续加载")
  for (let i = 0; i < 100 && rows().length < 436; i++) {
    page.scrollTop = page.scrollHeight
    await wait(100)
  }
  page.scrollTop = page.scrollHeight
  const last = one('[data-review-id="435"]')
  if (!last || rows().length !== 436 || last.getBoundingClientRect().bottom > page.getBoundingClientRect().bottom + 1) throw Error("滚动 " + rows().length)
  one('[aria-label="展开全部题目"]').click()
  await until(() => one(".reviewQuestion iframe"), "展开可见原题")
  await wait(250)
  const mounted = document.querySelectorAll(".reviewQuestion iframe").length
  if (mounted > 12 || !mounted) throw Error("预览数量 " + mounted)
  one('[aria-label="收起全部题目"]').click()
  await until(() => !one(".reviewQuestion"), "全部释放")
  last.querySelector("[data-level]").click()
  await until(() => calls.some(([cmd,p]) => cmd === "reviewMistake" && p.recordId === "435"), "复习")
  const end = rows().length
  button("已逾期").click()
  await until(() => !rows().length, "返回空队列")
  button("未到期").click()
  await until(() => rows().length, "再次切换")
  if (rows().length > 32 || !one(".reviewHistory")) throw Error("重新进入时的挂载数或历史状态")
  return { ...metrics, end }
}
run().then(data => document.title = window.result = "PASS " + JSON.stringify(data),
  error => document.title = window.result = "FAIL " + error + " " + document.body.innerText.slice(0,200))
