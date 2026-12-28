import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { transpileModule } from 'typescript'
import { withMistakeReason, reviewMistake, createMistakeRecord } from '../src/mistake-domain'

test('错因选择支持模板词汇、跳过、取消；非错误等级不弹窗', async () => {
  const prompts: any[] = []; let index = 0
  const scope: any = { exports: {}, require: () => ({ select: async (...args: any[]) => { prompts.push(args); return { index } } }) }
  runInNewContext(transpileModule(readFileSync('src/error-reasons.ts', 'utf8'), { compilerOptions: { module: 1, target: 7 } }).outputText, scope)
  const custom = [{ key: 'custom', label: '模板自定义' }]
  assert.equal((await scope.exports.chooseErrorReason(0, custom)).reason.key, 'custom')
  assert.equal(prompts[0][0][0], '模板自定义')
  index = 1; assert.equal((await scope.exports.chooseErrorReason(1, custom)).reason, undefined)
  index = -1; assert.equal((await scope.exports.chooseErrorReason(0, custom)).cancelled, true)
  await scope.exports.chooseErrorReason(2, custom)
  await scope.exports.chooseErrorReason(3, custom)
  assert.equal(prompts.length, 3)
})

test('错因只写本次历史，不改变调度或覆盖旧错因；无选择保持旧数据结构', () => {
  const record = createMistakeRecord({ sourceNotebookId: 'book', sourceNoteId: 'q', sourceNotebookTitle: 'book', sourceTitle: 'q', sourcePathTitles: [], level: 0 })
  const initial = withMistakeReason(record, { key: 'reading', label: '审题遗漏' })
  assert.equal(record.history[0].errorReason, undefined)
  const next = reviewMistake(initial, 1)
  const saved = withMistakeReason(next, { key: 'calculation', label: '计算失误' })
  assert.equal(saved.history[0].errorReason?.key, 'reading')
  assert.equal(saved.history[1].errorReason?.key, 'calculation')
  assert.equal(saved.nextReviewAt, next.nextReviewAt)
  assert.equal(withMistakeReason(next), next)
})

test('普通标错按模板顺序选择前六个有效键，切场景和失败时使用默认项', async () => {
  let token = 'A', ready = true, reads = 0
  let template: any[] = [null, { key: ' ', label: '无效' }, { key: 'a', label: '' },
    { key: 'reading', label: '漏看条件' }, { key: 'reading', label: '重复' },
    ...Array.from({ length: 7 }, (_, n) => ({ key: String(n), label: '选项' + n }))]
  let labels: string[] = []
  const scene = {
    ensureReady: () => ready, enabled: () => ready, sceneToken: () => token,
    openReviewAnnotation: async () => {
      reads++
      if (token === 'C') throw Error('unavailable')
      if (token === 'B') token = 'C'
      return { reasons: template }
    }
  }
  const scope: any = { exports: {}, self: {}, __MNAM_SCENE_WORKBENCH_GLOBAL__: scene,
    require: () => ({ select: async (rows: string[]) => { labels = Array.from(rows); return { index: 0 } } }) }
  runInNewContext(transpileModule(readFileSync('src/error-reasons.ts', 'utf8'), { compilerOptions: { module: 1, target: 7 } }).outputText, scope)
  const choose = async () => (await scope.exports.chooseErrorReason(1)).reason
  assert.equal((await choose()).key, 'reading')
  assert.deepEqual(labels.slice(0, -1), ['漏看条件', '选项0', '选项1', '选项2', '选项3', '选项4'])
  template = [{ key: 'reading', label: '题意理解' }]
  assert.equal((await choose()).label, '题意理解')
  token = 'B'
  assert.equal((await choose()).key, 'concept')
  assert.equal((await choose()).key, 'concept')
  token = 'D'
  template = []
  assert.equal((await choose()).key, 'concept')
  ready = false
  assert.equal((await choose()).key, 'concept')
  await scope.exports.chooseErrorReason(2)
  assert.equal(reads, 5)
})

test('同一学习集共用预读和结果，小窗释放仍复用，重开和跨窗口隔离', async () => {
  let reads = 0, token = 'A', available = true
  const scene = {
    available: () => available, ensureReady: () => true, enabled: () => true, sceneToken: () => token,
    openReviewAnnotation: async () => ({ reasons: [{ key: String(++reads), label: '模板' }] })
  }
  const scope: any = { exports: {}, self: {}, __MNAM_SCENE_WORKBENCH_GLOBAL__: scene,
    require: () => ({ select: async () => ({ index: 0 }) }) }
  runInNewContext(transpileModule(readFileSync('src/error-reasons.ts', 'utf8'), { compilerOptions: { module: 1, target: 7 } }).outputText, scope)
  const { resetNotebookReasons: reset, sceneErrorReasons: read, chooseErrorReason: choose } = scope.exports
  const owner = scope.self, other = {}
  reset(owner, 'book')
  const first = read(owner, 'book')
  assert.equal((await Promise.all([first, read(owner)]))[1][0].key, '1')
  token = ''
  owner.cardLinkPopupGeneration = 2
  assert.equal((await choose(1)).reason.key, '1')
  assert.equal((await read(owner, 'book'))[0].key, '1')
  assert.equal(reads, 1)
  token = 'B'
  reset(other, 'book')
  assert.equal((await read(other))[0].key, '2')
  reset(owner)
  reset(owner, 'book')
  const stale = read(owner)
  await Promise.resolve()
  reset(owner, 'next')
  assert.equal((await stale)[0].key, 'concept')
  assert.equal((await read(owner, 'book'))[0].key, 'concept')
  assert.equal((await read(owner))[0].key, '4')
  available = false
  assert.equal((await read(owner))[0].key, 'concept')
  available = true
  token = ''
  assert.equal((await read(owner))[0].key, 'concept')
  token = 'C'
  assert.equal((await read(owner))[0].key, '5')
})
