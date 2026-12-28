// Reserve no strip for the dock. Its native sibling receives only the small
// control rectangle. The original React controls remain the action owners.
export function readerBox(slot) {
  const stage = slot.closest(".detailStage")
  const dock = stage?.querySelector(".detailDock")
  const { innerWidth: width, innerHeight: height } = window
  if (!stage || !width || !height || slot.closest('[aria-hidden="true"],[inert]') ||
      getComputedStyle(slot).visibility !== "visible" ||
      document.querySelector('dialog[open], [aria-modal="true"]:not([hidden]), .detailCategoryMenu, .tagDeleteConfirmOverlay')) return null
  const bounds = slot.getBoundingClientRect()
  const left = Math.max(0, bounds.left), top = Math.max(0, bounds.top)
  const right = Math.min(width, bounds.right), bottom = Math.min(height, bounds.bottom)
  if (right <= left || bottom <= top) return null
  const hit = document.elementFromPoint((left+right)/2, (top+bottom)/2)
  if (!slot.contains(hit) && !dock?.contains(hit)) return null
  return { left:left/width, top:top/height, right:right/width, bottom:bottom/height }
}

function controls(dock) {
  return dock.classList.contains("isCollapsed") ? [dock.querySelector(".detailBarDot")] :
    Array.from(dock.querySelector(".detailActionBar").children)
}

export function dockModel(slot, dock) {
  if (!dock) return
  const area = slot.getBoundingClientRect()
  const rect = dock.getBoundingClientRect()
  if (!rect.width || !rect.height || !area.width || !area.height) return
  const vertical = dock.querySelector(".detailActionBar").classList.contains("vertical")
  const items = controls(dock).map(button => {
    const select = button.querySelector("select")
    const label = (select || button).getAttribute("aria-label")
    const text = button.querySelector(".barText:not([data-hidden=true])")?.textContent
    const path = button.querySelector("svg path")?.getAttribute("d")
    const classes = button.classList
    const state = classes.contains("favorited") ? "star" : classes.contains("confirming") ? "remove confirm" :
      classes.contains("detailRemoveMistake") ? "remove" : classes.contains("active") ? "active" : ""
    return { label, text, path, state, disabled:button.disabled, width:button.offsetWidth, height:button.offsetHeight,
      options:select && Array.from(select.options, option => option.text), selected:select?.selectedIndex }
  })
  return { vertical, left:(rect.left-area.left)/area.width, top:(rect.top-area.top)/area.height,
    width:rect.width/area.width, height:rect.height/area.height, items }
}

let serial = 0
export function trackReader(slot, key, send, unavailable) {
  const owner = String(++serial)
  const dock = slot.closest(".detailStage")?.querySelector(".detailDock")
  let pending = 0, previous, ended = false, lastModel
  let hidden = false
  function hide() { hidden = true; previous = undefined }
  function show() { hidden = false; previous = undefined; schedule() }
  window.addEventListener("cardlink-panel-hide", hide)
  window.addEventListener("cardlink-panel-show", show)
  function tool(event) {
    const action = event.detail
    if (ended || action?.owner !== owner || !dock || !lastModel || !readerBox(slot)) return
    if (action.drop) {
      previous = undefined
      dock.dispatchEvent(new CustomEvent("cardlink:dock-drop", {detail:action.drop}))
      schedule()
      return
    }
    const button = controls(dock)[action.index]
    if (!button) return
    const select = button.querySelector("select")
    if ((select || button).getAttribute("aria-label") !== lastModel.items[action.index]?.label) return
    if (select) {
      if (!select.options[action.selected]) return
      select.selectedIndex = action.selected
      select.dispatchEvent(new Event("change", {bubbles:true}))
    } else button.click()
  }
  function update() {
    pending = 0
    if (hidden) return
    const box = readerBox(slot)
    const model = box && dockModel(slot, dock)
    const next = JSON.stringify([box,model])
    if (previous === next || ended) return
    previous = next
    lastModel = model
    send({ key, owner, box, dock:model }).then(result => {
      if (!ended && !result?.available) unavailable()
    }).catch(() => { if (!ended) unavailable() })
  }
  function schedule() {
    if (!ended && !pending) pending = requestAnimationFrame(update)
  }
  const resize = new ResizeObserver(schedule)
  resize.observe(slot)
  if (dock) resize.observe(dock)
  window.addEventListener("cardlink:detail-tool", tool)
  const changes = new MutationObserver(entries => {
    // Body portals can cover the reader. Ignore unrelated row text and style
    // churn but retain insertion/removal, visibility and ancestor changes.
    if (entries.some(({ target, type }) => type === "childList" || target.contains?.(slot) ||
      slot.contains(target) || dock?.contains(target) ||
      target.closest?.("dialog,[aria-modal],.detailCategoryMenu,.tagDeleteConfirmOverlay"))) schedule()
  })
  changes.observe(document.body, { subtree: true, childList: true, attributes: true,
    characterData:true, attributeFilter: ["aria-hidden","aria-label","disabled","inert","open","style","class","hidden","data-hidden"] })
  window.addEventListener("resize", schedule)
  window.addEventListener("cardlink:window-size", schedule)
  document.addEventListener("scroll", schedule, true)
  document.addEventListener("transitionend", schedule, true)
  schedule()
  return () => {
    ended = true
    window.removeEventListener("cardlink-panel-hide", hide)
    window.removeEventListener("cardlink-panel-show", show)
    cancelAnimationFrame(pending)
    resize.disconnect()
    window.removeEventListener("cardlink:detail-tool", tool)
    changes.disconnect()
    window.removeEventListener("resize", schedule)
    window.removeEventListener("cardlink:window-size", schedule)
    document.removeEventListener("scroll", schedule, true)
    document.removeEventListener("transitionend", schedule, true)
    send({ key, owner, release: true }).catch(() => {})
  }
}
