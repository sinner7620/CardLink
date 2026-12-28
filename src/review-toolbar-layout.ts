export type ReviewToolbarMode = { purpose?: string; writingMode?: string }

/** Same nearest-edge rule used by the detail page: top/bottom are horizontal. */
export function reviewToolbarHorizontal(x: number, y: number, width: number, height: number, previous?: boolean): boolean {
  const verticalEdge = Math.min(y, height - y), horizontalEdge = Math.min(x, width - x)
  // A spatial dead band prevents repeated re-layout while the finger crosses
  // the diagonal between adjacent edges. No timer delays a deliberate crossing.
  const margin = Math.min(24, width * .08, height * .08)
  if (previous !== undefined && Math.abs(verticalEdge - horizontalEdge) < margin) return previous
  return verticalEdge <= horizontalEdge
}

export function reviewToolbarAction(mode: ReviewToolbarMode): { title: string; icon: string } {
  return { title: '下一题', icon: mode.writingMode === 'mindmap' || mode.purpose === 'practice' ? 'forward' : 'next' }
}

export function reviewToolbarLayout(horizontal: boolean, expanded: boolean, sourceWidth: number, limits: { width: number; height: number; coreWidth?: number }, count = 7) {
  // Reserve a usable scroll viewport even when the collapsed bar is near the
  // right edge. Main controls keep the same size in every expansion state.
  const reserve = Math.min(48, limits.width * .2)
  const baseWidth = horizontal ? (limits.coreWidth ?? Math.min(44 * count, Math.max(0, limits.width - reserve))) : Math.min(44, limits.width)
  const extra = horizontal && expanded ? Math.max(0, Math.min(sourceWidth + 8, limits.width - baseWidth)) : 0
  const width = baseWidth + extra
  const height = Math.min(horizontal ? 44 : 44 * count, limits.height)
  const cell = horizontal ? baseWidth / count : height / count
  return { width, height, mainWidth: baseWidth, cell, sourceX: horizontal ? Math.floor(baseWidth - cell) : baseWidth, sourceWidth: extra,
    buttons: Array.from({ length: count }, (_, index) => ({
      x: horizontal ? Math.floor(index * cell) + (index === count - 1 ? extra : 0) : 0,
      y: horizontal ? 0 : Math.floor(index * cell),
      width: horizontal ? Math.floor((index + 1) * cell) - Math.floor(index * cell) : width,
      height: horizontal ? height : Math.floor((index + 1) * cell) - Math.floor(index * cell)
    })) }
}

type ReviewLimits = {
  width: number; height: number; coreWidth?: number
  left?: number; right?: number; above?: number; below?: number
}

type ReviewShellShape = {
  progress?: number; extent?: number
  side: 'left' | 'right'; toolbarWidth: number; toolbarHeight: number
  detailX: number; detailY: number; detailWidth: number; detailHeight: number
}

type ReviewExpansion = ReviewToolbarMode & {
  annotationHorizontal?: boolean; expanded?: boolean; resultsVisible?: boolean; branch?: number
}

/** The toolbar is always at (0,0) in content space. Only the shell translates negative origins. */
export function reviewExpansionLayout(state: ReviewExpansion, sourceWidth: number, limits: ReviewLimits) {
  const horizontal = !!state.annotationHorizontal, expanded = !!state.expanded
  const rating = !!state.resultsVisible, branch = expanded && !rating && state.branch !== undefined
  const toolbar = reviewToolbarLayout(horizontal, expanded, sourceWidth, limits, reviewToolbarCount(state))
  const split = horizontal && expanded && (rating || branch)
  const gap = split ? 8 : 6
  const below = limits.below ?? limits.height - toolbar.height
  const above = horizontal && (limits.above ?? 0) > below
  const right = limits.right ?? limits.width - toolbar.mainWidth
  const left = !horizontal && (limits.left ?? 0) > right
  const width = horizontal
    ? Math.max(0, Math.min(limits.width, branch ? toolbar.width - toolbar.sourceX
      : expanded ? toolbar.sourceX - 4 : toolbar.mainWidth))
    : Math.max(0, Math.min(252, Math.max(limits.left ?? 0, right) - 12))
  const x = horizontal ? (branch ? toolbar.sourceX : 0) : left ? -width - 12 : toolbar.mainWidth + 12
  const maxHeight = Math.max(0, horizontal ? Math.min(260, Math.max(limits.above ?? 0, below) - gap) : toolbar.height - 46)
  const hasHeader = expanded || rating && !horizontal
  const detail = { x, width, maxHeight, above, gap, split }
  function resolve(contentHeight: number) {
    const height = Math.min(maxHeight, contentHeight)
    const y = !horizontal ? 46 : above ? -height - gap : toolbar.height + gap
    const origin = { x: hasHeader ? Math.min(0, x) : 0, y: height ? Math.min(0, y) : 0 }
    const bodyWidth = Math.max(toolbar.width, hasHeader ? x + width : 0) - origin.x
    const bodyHeight = Math.max(toolbar.height, height ? y + height : 0) - origin.y
    const shape: ReviewShellShape | undefined = split && height > 0 && width > 0 ? {
      side: rating ? 'left' : 'right', toolbarWidth: toolbar.width, toolbarHeight: toolbar.height,
      detailX: x, detailY: y, detailWidth: width, detailHeight: height
    } : undefined
    return { origin, bodyWidth, bodyHeight, shape, dropdown: { x, y, width, height } }
  }
  return { toolbar, detail, hasHeader, resolve }
}

/** Both backgrounds are siblings of the content viewport, outside its bounds offset. */
export function reviewSplitLayout(shape: ReviewShellShape) {
  const above = shape.detailY < 0, right = shape.side === 'right'
  const toolbar = { x: 0, y: Math.max(0, -shape.detailY), width: shape.toolbarWidth + 8, height: shape.toolbarHeight + 8 }
  const dropdown = { x: shape.detailX, y: Math.max(0, shape.detailY), width: shape.detailWidth + 8, height: shape.extent ?? shape.detailHeight + 8 }
  const join = { x: right ? dropdown.x - 6 : dropdown.x + dropdown.width,
    y: above ? toolbar.y - 6 : dropdown.y, width: 6, height: 6 }
  const connectedCorner = above ? (right ? 2 : 1) : (right ? 8 : 4)
  return { toolbar, dropdown, join, toolbarCorners: 15 ^ connectedCorner, dropdownCorners: above ? 3 : 12,
    joinIndex: right ? 0 : 1, joinName: (right ? 'join-left' : 'join-right') + (above ? '-up' : '') }
}

/** Constrain the main controls, never the changing classification width. */
export function clampReviewToolbarCore(frame: { x: number; y: number; width: number; height: number }, bounds: { width: number; height: number }, horizontal: boolean) {
  const reserve = horizontal ? Math.min(48, Math.max(0, bounds.width - frame.width - 12)) : 0
  return { ...frame,
    x: Math.max(6, Math.min(frame.x, bounds.width - frame.width - reserve - 6)),
    y: Math.max(6, Math.min(frame.y, bounds.height - frame.height - 6)) }
}

export function reviewToolbarCount(mode: ReviewToolbarMode): number {
  return 7 + (mode.writingMode === 'annotation' ? 1 : 0) + (mode.purpose === 'practice' && mode.writingMode !== 'annotation' ? 1 : 0)
}

/** Transpose the grabbed location with the toolbar, then clamp to the host. */
export function reviewToolbarTrackingFrame(previous: { x: number; y: number; width: number; height: number },
  next: { width: number; height: number }, point: { x: number; y: number }, bounds: { width: number; height: number }) {
  const u = Math.max(0, Math.min(1, (point.x - previous.x) / previous.width))
  const v = Math.max(0, Math.min(1, (point.y - previous.y) / previous.height))
  return { ...next,
    x: Math.max(0, Math.min(point.x - v * next.width, bounds.width - next.width)),
    y: Math.max(0, Math.min(point.y - u * next.height, bounds.height - next.height)) }
}


export type ReviewToolbarEdge = 'left' | 'right' | 'top' | 'bottom'

/** Spatial hysteresis keeps the compact preview stable around screen diagonals. */
export function reviewToolbarDragGeometry(point: { x: number; y: number }, bounds: { width: number; height: number }, previous?: ReviewToolbarEdge, previousNear?: boolean) {
  const x = Math.max(22, Math.min(point.x, bounds.width - 22))
  const y = Math.max(22, Math.min(point.y, bounds.height - 22))
  const distances = { left: x, right: bounds.width - x, top: y, bottom: bounds.height - y }
  const horizontalEdge = reviewToolbarHorizontal(x, y, bounds.width, bounds.height, previous && (previous === 'top' || previous === 'bottom'))
  let edge: ReviewToolbarEdge = horizontalEdge ? (distances.top <= distances.bottom ? 'top' : 'bottom')
    : (distances.left <= distances.right ? 'left' : 'right')
  if (previous && horizontalEdge === (previous === 'top' || previous === 'bottom') && distances[previous] - distances[edge] < 24) edge = previous
  const horizontal = edge === 'top' || edge === 'bottom'
  const nearEdge = distances[edge] <= (previousNear === undefined ? 96 : previousNear ? 108 : 84)
  const width = nearEdge && horizontal ? 64 : 44, height = nearEdge && !horizontal ? 64 : 44
  const centerX = Math.max(width / 2, Math.min(x, bounds.width - width / 2))
  const centerY = Math.max(height / 2, Math.min(y, bounds.height - height / 2))
  return { point: { x: centerX, y: centerY }, edge, horizontal, nearEdge,
    container: { x: centerX - 36, y: centerY - 36, width: 72, height: 72 },
    preview: { x: 36 - width / 2, y: 36 - height / 2, width, height } }
}

/** Expand around the release point; only clamp when controls would leave the window. */
export function reviewToolbarDropFrame(point: { x: number; y: number }, bounds: { width: number; height: number }, count: number, edge?: ReviewToolbarEdge) {
  const dock = reviewToolbarDragGeometry(point, bounds, edge)
  const metrics = reviewToolbarLayout(dock.horizontal, false, 0, { width: Math.max(0, bounds.width - 20), height: Math.max(0, bounds.height - 20) }, count)
  const width = metrics.mainWidth + 8, height = metrics.height + 8
  const frame = { x: dock.point.x - width / 2, y: dock.point.y - height / 2, width, height }
  return { edge: dock.edge, horizontal: dock.horizontal, frame: clampReviewToolbarCore(frame, bounds, dock.horizontal) }
}
