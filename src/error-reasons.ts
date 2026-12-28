import { select } from 'marginnote'

export interface ErrorReason { key: string; label: string }
export const DEFAULT_ERROR_REASONS: ErrorReason[] = [
  { key: 'concept', label: '概念不清' }, { key: 'formula', label: '公式遗忘' },
  { key: 'approach', label: '思路受阻' }, { key: 'calculation', label: '计算失误' },
  { key: 'reading', label: '审题遗漏' }, { key: 'time', label: '时间不足' }
]

// 每次打开时复制选项，按钮和提交共用同一份映射。
export function reasonOptions(value: unknown): ErrorReason[] {
  const options: ErrorReason[] = []
  if (Array.isArray(value)) for (const reason of value) {
    if (typeof reason?.key !== 'string' || !reason.key.trim() ||
        typeof reason.label !== 'string' || !reason.label.trim() ||
        options.some(option => option.key === reason.key)) continue
    options.push({ key: reason.key, label: reason.label })
    if (options.length === 6) break
  }
  return options.length ? options : DEFAULT_ERROR_REASONS
}

// 场景小窗空闲后会释放，模板选项随窗口中的学习集打开周期保存。
type NotebookReasons = { book: string; options?: Promise<ErrorReason[]> }
const notebooks = new WeakMap<object, NotebookReasons>()

export function resetNotebookReasons(owner: object, book?: string) {
  if (book) notebooks.set(owner, { book })
  else notebooks.delete(owner)
}

export function sceneErrorReasons(owner: any, book?: string): Promise<ErrorReason[]> {
  const session = notebooks.get(owner)
  if (!session) return readSceneReasons(owner).then(options => options ?? DEFAULT_ERROR_REASONS)
  if (book && book !== session.book) return Promise.resolve(DEFAULT_ERROR_REASONS)
  const scene = (globalThis as any).__MNAM_SCENE_WORKBENCH_GLOBAL__
  if (scene?.available?.(owner) === false) {
    session.options = undefined
    return Promise.resolve(DEFAULT_ERROR_REASONS)
  }
  if (!session.options) {
    const pending = readSceneReasons(owner, session).then(options => {
      if (session.options !== pending || notebooks.get(owner) !== session) return DEFAULT_ERROR_REASONS
      if (!options) session.options = undefined
      return options ?? DEFAULT_ERROR_REASONS
    })
    session.options = pending
  }
  return session.options
}

async function readSceneReasons(owner: any, session?: NotebookReasons): Promise<ErrorReason[] | undefined> {
  const scene = (globalThis as any).__MNAM_SCENE_WORKBENCH_GLOBAL__
  try {
    if (!await scene?.ensureReady(owner) || (session && notebooks.get(owner) !== session)) return
    const token = scene.sceneToken(owner)
    if (!token || !scene.enabled(owner)) return
    const config = await scene.openReviewAnnotation(owner, { operation: 'reason-config' })
    if (session && notebooks.get(owner) !== session) return
    if (scene.enabled(owner) && scene.sceneToken(owner) === token) return reasonOptions(config?.reasons)
  } catch { /* 场景不可用时仍允许普通标错和复习。 */ }
}

export async function chooseErrorReason(level: number, reasons?: ErrorReason[], owner?: any): Promise<{ cancelled?: boolean; reason?: ErrorReason }> {
  if (level !== 0 && level !== 1) return {}
  const options = reasons ? reasonOptions(reasons) : await sceneErrorReasons(owner ?? self)
  const choice = await select([...options.map(r => r.label), '跳过错因并保存'], '本次错因', '选择一项主要错因；取消则不提交本次等级', true)
  if (choice.index < 0 || choice.index > options.length) return { cancelled: true }
  return choice.index === options.length ? {} : { reason: { ...options[choice.index] } }
}
