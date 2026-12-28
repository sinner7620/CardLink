import React, { useMemo, useState, useRef, useEffect } from "react"
import { Card, CardHeader, CardTitle, CardAction, Tabs, TabsList, TabsTrigger, TabsContent } from "./components/plugin-ui"

function studyDays(records, today) {
  const days = new Map()
  for (let offset = 29; offset >= 0; offset--) {
    const date = new Date(today)
    date.setDate(date.getDate() - offset)
    const key = date.toDateString()
    const label = [date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("-")
    days.set(key, { key, label, added: 0, review: 0 })
  }
  for (const record of records) {
    const created = days.get(new Date(record.createdAt).toDateString())
    if (created) created.added++
    // newMistake stores the initial level in history before any review.
    record.history?.forEach(({ at }, index) => {
      if (!index && at === record.createdAt) return
      const day = days.get(new Date(at).toDateString())
      if (day) day.review++
    })
  }
  return [...days.values()]
}

export function StudyHistoryChart({ records }) {
  const [range, setRange] = useState(7)
  const [picked, setPicked] = useState(null)
  const [scrub, setScrub] = useState(null)
  const gesture = useRef(null)
  function scrubAt(event) {
    const g = gesture.current
    if (!g || g.id !== event.pointerId) return
    let index = 0
    for (let i = 1; i < g.centers.length; i++) {
      if (Math.abs(g.centers[i] - event.clientX) < Math.abs(g.centers[index] - event.clientX)) index = i
    }
    const key = g.keys[index]
    if (g.last !== key) { g.last = key; setPicked(key); setScrub(key) }
  }
  function stopScrub(event) {
    if (gesture.current?.id !== event.pointerId) return
    gesture.current = null
    setScrub(null)
  }
  const today = new Date().setHours(0, 0, 0, 0)
  const days = useMemo(() => studyDays(records, today), [records, today])
  const buckets = days.slice(-range)
  const active = buckets.find(day => day.key === picked) || days[29]
  const step = Math.ceil(Math.max(1, ...buckets.flatMap(day => [day.added, day.review])) / 3)
  return <Card>
    <Tabs value={String(range)} onValueChange={value => { setRange(Number(value)); setPicked(null); setScrub(null); gesture.current = null }}>
      <CardHeader>
        <CardTitle>学习趋势</CardTitle>
        <CardAction><TabsList className="ov-range" label="学习趋势时间范围" data-range={range}>
          {[7, 30].map(n => <TabsTrigger key={n} value={String(n)}>近 {n} 天</TabsTrigger>)}
        </TabsList></CardAction>
      </CardHeader>
      <TabsContent value={String(range)} className="sh-card-content ov-trend">
        <div className="ov-key"><span><i className="ov-dot ov-added" />新增</span><span><i className="ov-dot ov-review" />复习</span></div>
        <div className="ov-histogram">
          <div className="ov-axis" aria-hidden="true">{[3,2,1,0].map(n => <span key={n}>{n * step}</span>)}</div>
          <div className="ov-plot" data-range={range} role="group" aria-label={`近 ${range} 天学习趋势`}
            onPointerDown={event => {
              if (!event.isPrimary || event.button !== 0) return
              const bars = [...event.currentTarget.querySelectorAll("button")]
              gesture.current = { id: event.pointerId, keys: buckets.map(day => day.key),
                centers: bars.map(bar => { const rect = bar.getBoundingClientRect(); return rect.left + rect.width / 2 }), last: null }
              event.currentTarget.setPointerCapture(event.pointerId)
              scrubAt(event)
            }}
            onPointerMove={scrubAt} onPointerUp={stopScrub}
            onPointerCancel={stopScrub} onLostPointerCapture={stopScrub}>
            {buckets.map((day, index) => {
              const label = `${day.label} 新增 ${day.added} · 复习 ${day.review}`
              return <button type="button" key={day.key} aria-label={label} aria-pressed={day === active} data-scrub={scrub === day.key ? "true" : undefined}
                onClick={() => setPicked(day.key)}>
                <i className="ov-added" style={{ height: day.added / (3 * step) * 100 + "%" }} />
                <i className="ov-review" style={{ height: day.review / (3 * step) * 100 + "%" }} />
                <em style={{ left: index < range / 3 ? 0 : undefined, right: index >= range * 2 / 3 ? 0 : undefined }}>{label}</em>
                {(range === 7 || index % 6 === 0 || index === range - 1) && <span>{day.label.slice(3)}</span>}
              </button>
            })}
          </div>
        </div>
        <div className="ov-day"><span>{active === days[29] && "今日 · "}{active.label}</span>
          <span>新增 <strong>{active.added}</strong> 题</span><span>复习 <strong>{active.review}</strong> 题</span>
        </div>
      </TabsContent>
    </Tabs>
  </Card>
}

const palette = ["var(--mn-accent)", "var(--mn-level-2)", "var(--mn-level-1)", "#af52de", "#32ade6", "var(--mn-level-0)", "#5856d6"]
const point = (r, angle) => `${100 + r * Math.cos(angle)} ${100 + r * Math.sin(angle)}`

function sector(start, end) {
  const large = end - start > Math.PI ? 1 : 0
  return `M ${point(82,start)} A82 82 0 ${large} 1 ${point(82,end)} L ${point(56,end)} A56 56 0 ${large} 0 ${point(56,start)} Z`
}

export function SourceDonut({ sources, onSource }) {
  const [selected, select] = useState(null)
  const [locked, lock] = useState(null)
  const [railPosition, setRailPosition] = useState(null)
  const container = useRef(null)
  const railPointer = useRef(null)
  function clearFocus() { lock(null); select(null); setRailPosition(null) }
  useEffect(() => {
    if (locked === null) return
    const clear = event => { if (!container.current?.contains(event.target)) clearFocus() }
    document.addEventListener("pointerdown", clear, true)
    return () => document.removeEventListener("pointerdown", clear, true)
  }, [locked !== null])
  const total = sources.reduce((sum, item) => sum + item.count, 0)
  const shown = sources.slice(0, 7).map(item => ({ ...item, color: palette[item.colorIndex % palette.length], keys: [item.key] }))
  if (sources.length > 7) {
    const rest = sources.slice(7)
    shown.push({ key: "other", keys: rest.map(item => item.key), name: "其他脑图", notebook: `${rest.length} 棵脑图`,
      color: "#8e8e93", count: rest.reduce((sum, item) => sum + item.count, 0) })
  }
  const active = shown.find(item => item.key === (locked ?? selected))
  const lockedIndex = shown.findIndex(item => item.key === locked)
  const railVisible = lockedIndex >= 0
  let accumulated = 0
  const spans = shown.map(item => {
    const lo = accumulated / total
    accumulated += item.count
    return { lo, hi: accumulated / total }
  })
  useEffect(() => {
    if (locked !== null && !railVisible) clearFocus()
  }, [locked, railVisible])
  function focusItem(index, position = null) {
    if (!shown[index]) return
    lock(shown[index].key); select(null); setRailPosition(position)
  }
  function toggleItem(item, index) {
    if (locked === item.key) clearFocus()
    else focusItem(index)
  }
  function railAt(event) {
    const rect = event.currentTarget.getBoundingClientRect()
    if (!rect.height) return
    const position = Math.max(0, Math.min(.999999, (event.clientY - rect.top) / rect.height))
    const index = spans.findIndex(span => position < span.hi)
    focusItem(index < 0 ? spans.length - 1 : index, position)
  }
  const railMid = railVisible ? (spans[lockedIndex].lo + spans[lockedIndex].hi) / 2 : .5
  const name = active ? Array.from(active.name) : []
  function interactions(item) {
    return {
      "data-highlight": active ? item === active ? "active" : "dim" : undefined,
      onPointerEnter: event => { if (locked === null && event.pointerType === "mouse") select(item.key) },
      onPointerLeave: event => { if (locked === null && event.pointerType === "mouse") select(null) },
      onFocus: () => { if (locked === null) select(item.key) }, onBlur: () => { if (locked === null) select(null) }
    }
  }
  let cursor = -Math.PI / 2
  return <div className="ov-sources" onKeyDown={event => { if (event.key === "Escape") clearFocus() }}>
    <div ref={container} className="ov-ring-stage"><div className="ov-ring">
      <svg viewBox="0 0 200 200" role="group" aria-label="错题来源分布">
        {shown.map((item, index) => {
          const start = cursor
          const angle = item.count / total * Math.PI * 2
          cursor += angle
          const mid = start + angle / 2
          // Trim both sides equally, capping gaps so even tiny slices remain visible.
          const gap = Math.min(0.015, angle * .05)
          const single = shown.length === 1
          return <path key={item.key} {...interactions(item)} role="button" tabIndex={0}
            aria-label={`${item.name} ${item.count} 道`} aria-pressed={item === active}
            fill={item.color} fillRule="evenodd"
            d={single ? "M100 18a82 82 0 1 1 0 164a82 82 0 1 1 0 -164Z M100 44a56 56 0 1 1 0 112a56 56 0 1 1 0 -112Z" : sector(start + gap, cursor - gap)}
            style={{ "--dx": 4 * Math.cos(mid) + "px", "--dy": 4 * Math.sin(mid) + "px" }}
            onClick={() => toggleItem(item, index)} onKeyDown={event => {
              if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggleItem(item, index) }
            }} />
        })}
        <circle className="ov-ring-center-hit" cx="100" cy="100" r="53" fill="transparent" role="button" tabIndex={0}
          aria-label="清除聚焦" onClick={clearFocus} onKeyDown={event => {
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); clearFocus() }
          }} />
        <text x="100" y={active ? 92 : 99} fontSize={String(active?.count ?? total).length > 6 ? 17 : 25}>{active?.count ?? total}</text>
        <text className="ov-ring-label" x="100" y={active ? 109 : 115}>{active ? name.length > 9 ? name.slice(0,8).join("") + "…" : active.name : "道错题"}</text>
        {active && <text className="ov-ring-label" x="100" y="129">{(active.count / total * 100).toFixed(1)}%</text>}
      </svg>
    </div>
    <div className="ov-focus-rail" data-visible={railVisible} role="slider" tabIndex={railVisible ? 0 : -1}
      aria-hidden={!railVisible} aria-label="滑动聚焦分类" aria-orientation="vertical"
      aria-valuemin={1} aria-valuemax={shown.length} aria-valuenow={railVisible ? lockedIndex + 1 : 1}
      aria-valuetext={railVisible ? `${active.name} ${active.count} 道` : undefined}
      onPointerDown={event => { if (!railVisible || !event.isPrimary || event.button !== 0) return
        event.preventDefault(); railPointer.current = event.pointerId
        event.currentTarget.setPointerCapture(event.pointerId); railAt(event) }}
      onPointerMove={event => { if (railPointer.current === event.pointerId) railAt(event) }}
      onPointerUp={() => { railPointer.current = null }} onPointerCancel={() => { railPointer.current = null }}
      onLostPointerCapture={() => { railPointer.current = null }}
      onKeyDown={event => {
        let index = lockedIndex
        if (event.key === "ArrowUp" || event.key === "ArrowLeft") index = Math.max(0,index - 1)
        else if (event.key === "ArrowDown" || event.key === "ArrowRight") index = Math.min(shown.length - 1,index + 1)
        else if (event.key === "Home") index = 0
        else if (event.key === "End") index = shown.length - 1
        else return
        event.preventDefault(); focusItem(index)
      }}>
      <div className="ov-rail-track">{shown.map(item => <i key={item.key} style={{ flexGrow: item.count, background: item.color }} />)}</div>
      <i className="ov-rail-indicator" style={{ top: `${Math.max(.03, Math.min(.97,railPosition ?? railMid))*100}%`, background: active?.color }} />
    </div></div>
    <div>{shown.map(item => <button type="button" key={item.key} className="ov-source-row" {...interactions(item)}
      title={item.notebook} onClick={() => onSource(item.keys)}>
      <i className="ov-dot" style={{ background: item.color }} /><strong>{item.name}</strong><b>{item.count}</b>
    </button>)}</div>
  </div>
}
