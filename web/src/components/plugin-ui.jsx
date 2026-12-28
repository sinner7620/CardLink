import React, { createContext, useContext, useId } from "react"

/**
 * 插件页面用的 shadcn/ui 组件（CSS 移植版）。
 *
 * 结构与 shadcn/ui v4 的组件解剖一致（data-slot、role 与键盘约定：Card / Badge /
 * Button / Progress / Tabs / Separator），样式落在 web/src/ui/overview.css 的
 * .sh-* 规则与插件语义令牌上。不引入 Tailwind、Radix 或 .harness-ui 作用域，
 * 所以正式版构建、离线 WebView 也能直接渲染。
 * 适用范围与正反例见 docs/design/overview-page.md。
 */

const cx = (...parts) => parts.filter(Boolean).join(" ")

export function Card({ className, ...props }) {
  return <div data-slot="card" className={cx("sh-card", className)} {...props} />
}

export function CardHeader({ className, ...props }) {
  return <div data-slot="card-header" className={cx("sh-card-header", className)} {...props} />
}

export function CardTitle({ className, as: Title = "h3", ...props }) {
  return <Title data-slot="card-title" className={cx("sh-card-title", className)} {...props} />
}

export function CardDescription({ className, ...props }) {
  return <p data-slot="card-description" className={cx("sh-card-description", className)} {...props} />
}

export function CardAction({ className, ...props }) {
  return <div data-slot="card-action" className={cx("sh-card-action", className)} {...props} />
}

export function CardContent({ className, ...props }) {
  return <div data-slot="card-content" className={cx("sh-card-content", className)} {...props} />
}

export function CardFooter({ className, ...props }) {
  return <div data-slot="card-footer" className={cx("sh-card-footer", className)} {...props} />
}

export function Badge({ variant = "default", className, ...props }) {
  return <span data-slot="badge" data-variant={variant} className={cx("sh-badge", className)} {...props} />
}

export function Button({ variant = "default", size = "default", type = "button", className, ...props }) {
  return <button type={type} data-slot="button" data-variant={variant} data-size={size} className={cx("sh-button", className)} {...props} />
}

export function Progress({ value = 0, variant = "default", className, indicatorClassName, indicatorStyle, ...props }) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(Number(value)) ? Number(value) : 0))
  return <div data-slot="progress" data-variant={variant} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clamped)} className={cx("sh-progress", className)} {...props}>
    <div data-slot="progress-indicator" className={cx("sh-progress-indicator", indicatorClassName)} style={{ transform: `translateX(-${100 - clamped}%)`, ...indicatorStyle }} />
  </div>
}

export function Separator({ orientation = "horizontal", className, ...props }) {
  return <div role="separator" aria-orientation={orientation} data-slot="separator" data-orientation={orientation} className={cx("sh-separator", className)} {...props} />
}

const TabsContext = createContext(null)

export function Tabs({ value, onValueChange, className, children }) {
  const baseId = useId()
  return <TabsContext.Provider value={{ value, onValueChange, baseId }}>
    <div data-slot="tabs" className={cx("sh-tabs", className)}>{children}</div>
  </TabsContext.Provider>
}

export function TabsList({ label, className, children, ...props }) {
  const tabs = useContext(TabsContext)
  function onKeyDown(event) {
    if (!tabs) return
    const triggers = Array.from(event.currentTarget.querySelectorAll('[role="tab"]'))
    const index = triggers.indexOf(document.activeElement)
    if (index < 0) return
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
    if (!step && event.key !== "Home" && event.key !== "End") return
    event.preventDefault()
    const next = event.key === "Home" ? 0 : event.key === "End" ? triggers.length - 1 : (index + step + triggers.length) % triggers.length
    triggers[next].focus()
    triggers[next].click()
  }
  return <div role="tablist" aria-label={label} data-slot="tabs-list" className={cx("sh-tabs-list", className)} onKeyDown={onKeyDown} {...props}>{children}</div>
}

export function TabsTrigger({ value, className, children, ...props }) {
  const tabs = useContext(TabsContext)
  const selected = tabs?.value === value
  return <button type="button" role="tab" id={tabs ? `${tabs.baseId}-tab-${value}` : undefined}
    aria-selected={selected} aria-controls={tabs ? `${tabs.baseId}-panel-${value}` : undefined}
    tabIndex={selected ? 0 : -1} data-value={value} data-state={selected ? "active" : "inactive"}
    className={cx("sh-tabs-trigger", className)} onClick={() => tabs?.onValueChange?.(value)} {...props}>{children}</button>
}

export function TabsContent({ value, className, children, ...props }) {
  const tabs = useContext(TabsContext)
  if (tabs && tabs.value !== value) return null
  return <div role="tabpanel" id={tabs ? `${tabs.baseId}-panel-${value}` : undefined}
    aria-labelledby={tabs ? `${tabs.baseId}-tab-${value}` : undefined}
    data-slot="tabs-content" className={cx("sh-tabs-content", className)} {...props}>{children}</div>
}
