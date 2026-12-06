import { describe, expect, it } from 'vitest'
import type { GeneratedExperimentSpec } from '../ai/schema'
import {
  arrangeWorkspaceLineage,
  buildWorkspaceRecord,
  groupWorkspaceEntries,
  normalizeStoredRecord,
  resolveRecordGroupId,
  resolveRecordGroupTitle,
  sanitizeRecordTitle,
  sortWorkspaceEntries,
} from './records'
import type { WorkspaceEntry, WorkspaceRecord } from './types'

const spec: GeneratedExperimentSpec = {
  title: 'AI 谐振子',
  domain: 'Physics / AI',
  formulaLatex: 'x(t) = A\\cos(\\omega t)',
  insight: '调节刚度观察振动周期变化。',
  renderType: 'canvas2d',
  controls: [
    { type: 'slider', key: 'stiffness', label: '刚度', min: 0.1, max: 2, step: 0.1, default: 1 },
  ],
  simulationCode: `return {
    createState: function () { return { x: 1 } },
    step: function (state, params, dt) { return { x: state.x - params.stiffness * dt } },
    draw: function () {}
  }`,
}

function baseRecord(overrides: Partial<WorkspaceRecord> = {}): WorkspaceRecord {
  return {
    id: 'record-1',
    title: '我的实验',
    domain: 'Physics',
    source: 'ai',
    experimentId: 'ai-generated',
    schemaVersion: 1,
    codeVersion: 1,
    spec,
    params: { stiffness: 1 },
    speed: 1,
    favorite: false,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  }
}

describe('M7 记录组装', () => {
  it('新建 AI 记录使用标题并标记首个代码版本', () => {
    const record = buildWorkspaceRecord({
      id: 'new',
      existing: null,
      source: 'ai',
      experimentId: 'ai-generated',
      title: '  新实验  ',
      domain: 'Physics',
      spec,
      params: { stiffness: 0.5 },
      speed: 2,
      now: 2000,
    })
    expect(record.title).toBe('新实验')
    expect(record.codeVersion).toBe(1)
    expect(record.favorite).toBe(false)
    expect(record.createdAt).toBe(2000)
    expect(record.schemaVersion).toBe(1)
    expect(record.params).toEqual({ stiffness: 0.5 })
  })

  it('更新参数时保留重命名、收藏与创建时间', () => {
    const existing = baseRecord({ title: '重命名后的实验', favorite: true })
    const record = buildWorkspaceRecord({
      id: existing.id,
      existing,
      source: 'ai',
      experimentId: existing.experimentId,
      title: spec.title,
      domain: 'Physics',
      spec,
      params: { stiffness: 1.8 },
      speed: 1,
      now: 3000,
    })
    expect(record.title).toBe('重命名后的实验')
    expect(record.favorite).toBe(true)
    expect(record.createdAt).toBe(1000)
    expect(record.updatedAt).toBe(3000)
    expect(record.codeVersion).toBe(1)
  })

  it('只有代码变化时才递增代码版本', () => {
    const existing = baseRecord()
    const changed = { ...spec, simulationCode: `${spec.simulationCode}\n// v2` }
    const record = buildWorkspaceRecord({
      id: existing.id,
      existing,
      source: 'ai',
      experimentId: existing.experimentId,
      title: spec.title,
      domain: 'Physics',
      spec: changed,
      params: existing.params,
      speed: 1,
      now: 4000,
    })
    expect(record.codeVersion).toBe(2)
  })

  it('预设记录不携带代码版本', () => {
    const record = buildWorkspaceRecord({
      id: 'preset-1',
      existing: null,
      source: 'preset',
      experimentId: 'damped-oscillator',
      title: '阻尼振动',
      domain: 'Physics',
      spec,
      params: {},
      speed: 1,
      now: 5000,
    })
    expect(record.spec).toBeNull()
    expect(record.codeVersion).toBe(0)
  })

  it('标题清洗会去掉控制字符并限制长度', () => {
    expect(sanitizeRecordTitle('  a\u0000b   c  ')).toBe('a b c')
    expect(sanitizeRecordTitle('   ', '兜底')).toBe('兜底')
    expect(sanitizeRecordTitle('x'.repeat(200)).length).toBe(80)
  })
})

describe('M7 读取兼容性', () => {
  it('当前版本记录正常读取', () => {
    const entry = normalizeStoredRecord(baseRecord(), 9000)
    expect(entry?.status).toBe('ok')
    expect(entry?.title).toBe('我的实验')
    expect(entry?.spec?.title).toBe(spec.title)
  })

  it('v0 旧记录迁移到当前结构并保留原始数据', () => {
    const legacy = {
      id: 'legacy-1',
      name: '旧记录',
      experiment: 'sir-epidemic',
      source: 'preset',
      params: { beta: 0.3 },
      speed: 2,
      savedAt: 1234,
    }
    const entry = normalizeStoredRecord(legacy, 9000)
    expect(entry).not.toBeNull()
    expect(entry).toMatchObject({
      id: 'legacy-1',
      title: '旧记录',
      source: 'preset',
      experimentId: 'sir-epidemic',
      schemaVersion: 1,
      favorite: false,
      createdAt: 1234,
      updatedAt: 1234,
      status: 'migrated',
    })
    expect(entry?.raw).toBe(legacy)
  })

  it('未来版本记录标记为不可用且不修改原始数据', () => {
    const future = { ...baseRecord(), schemaVersion: 99, extraField: 'keep-me' }
    const entry = normalizeStoredRecord(future, 9000)
    expect(entry?.status).toBe('unsupported')
    expect(entry?.issue).toContain('v99')
    expect(entry?.raw).toEqual(future)
  })

  it('代码版本无法通过校验时标记为不可用', () => {
    const broken = { ...baseRecord(), spec: { ...spec, simulationCode: 'return {' } }
    const entry = normalizeStoredRecord(broken, 9000)
    expect(entry?.status).toBe('unsupported')
    expect(entry?.issue).toContain('代码版本')
    expect(entry?.raw).toBe(broken)
  })

  it('缺少 ID 的脏数据直接跳过', () => {
    expect(normalizeStoredRecord({ title: '没有 ID' })).toBeNull()
    expect(normalizeStoredRecord(null)).toBeNull()
  })
})

describe('M7 列表排序', () => {
  it('收藏优先，其次按最近更新', () => {
    const make = (id: string, favorite: boolean, updatedAt: number): WorkspaceEntry => ({
      ...baseRecord({ id, favorite, updatedAt }),
      status: 'ok',
    })
    const sorted = sortWorkspaceEntries([
      make('a', false, 3000),
      make('b', true, 1000),
      make('c', false, 5000),
      make('d', true, 2000),
    ])
    expect(sorted.map((entry) => entry.id)).toEqual(['d', 'b', 'c', 'a'])
  })

  it('按实验组聚合多个绘画窗口并按最近更新时间排序', () => {
    const make = (overrides: Partial<WorkspaceEntry>): WorkspaceEntry => ({
      ...baseRecord(overrides),
      status: 'ok',
    })
    const w1 = make({
      id: 'w1',
      groupId: 'exp-a',
      groupTitle: '阻尼实验组',
      title: '基础单摆',
      updatedAt: 1000,
    })
    const w2 = make({
      id: 'w2',
      groupId: 'exp-a',
      groupTitle: '阻尼实验组',
      title: '随机噪声对比',
      updatedAt: 3000,
      favorite: true,
    })
    const w3 = make({
      id: 'w3',
      title: '独立绘画窗口',
      updatedAt: 2000,
    })

    expect(resolveRecordGroupId(w3)).toBe('exp:w3')
    expect(resolveRecordGroupTitle(w3)).toBe('独立绘画窗口')

    const groups = groupWorkspaceEntries([w1, w2, w3])
    expect(groups).toHaveLength(2)
    expect(groups[0].groupId).toBe('exp-a')
    expect(groups[0].title).toBe('阻尼实验组')
    expect(groups[0].windows.map((w) => w.id)).toEqual(['w2', 'w1'])
    expect(groups[0].favoriteCount).toBe(1)
    expect(groups[1].groupId).toBe('exp:w3')
  })
})

describe('M9 派生谱系', () => {
  function entry(id: string, overrides: Partial<WorkspaceRecord> = {}): WorkspaceEntry {
    return { ...baseRecord({ id, ...overrides }), status: 'ok' }
  }

  it('新记录可携带 parentId，已有记录保持原谱系不变', () => {
    const created = buildWorkspaceRecord({
      id: 'child-1',
      existing: null,
      source: 'ai',
      experimentId: 'ai-generated',
      title: '派生变体',
      domain: 'Physics',
      spec,
      params: { stiffness: 1.5 },
      speed: 1,
      parentId: 'record-1',
    })
    expect(created.parentId).toBe('record-1')

    const updated = buildWorkspaceRecord({
      id: 'child-1',
      existing: created,
      source: 'ai',
      experimentId: 'ai-generated',
      title: '派生变体',
      domain: 'Physics',
      spec,
      params: { stiffness: 1.8 },
      speed: 1,
      parentId: 'someone-else',
    })
    expect(updated.parentId).toBe('record-1')

    const root = buildWorkspaceRecord({
      id: 'root-1',
      existing: null,
      source: 'ai',
      experimentId: 'ai-generated',
      title: '根实验',
      domain: 'Physics',
      spec,
      params: {},
      speed: 1,
    })
    expect(root.parentId).toBeUndefined()
  })

  it('谱系排列：子记录紧跟父记录并逐级缩进', () => {
    const root = entry('root', { title: '根', updatedAt: 100, parentId: undefined })
    const childA = entry('child-a', { title: '派生A', updatedAt: 300, parentId: 'root' })
    const childB = entry('child-b', { title: '派生B', updatedAt: 200, parentId: 'root' })
    const grandChild = entry('grand', { title: '孙代', updatedAt: 400, parentId: 'child-a' })
    const orphan = entry('orphan', { title: '孤儿', updatedAt: 500, parentId: 'deleted-parent' })

    const rows = arrangeWorkspaceLineage([grandChild, orphan, childA, childB, root])
    expect(rows.map((row) => row.entry.id)).toEqual([
      'orphan',
      'root',
      'child-a',
      'grand',
      'child-b',
    ])
    expect(rows.map((row) => row.depth)).toEqual([0, 0, 1, 2, 1])
    expect(rows.map((row) => row.isDerived)).toEqual([false, false, true, true, true])
  })

  it('自引用与循环派生不会导致死循环或丢记录', () => {
    const selfLoop = entry('self', { parentId: 'self', updatedAt: 100 })
    const a = entry('a', { parentId: 'b', updatedAt: 200 })
    const b = entry('b', { parentId: 'a', updatedAt: 300 })
    const rows = arrangeWorkspaceLineage([selfLoop, a, b])
    expect(rows.map((row) => row.entry.id).sort()).toEqual(['a', 'b', 'self'])
    // 环上的记录至多按一级派生兜底展示，不会无限加深
    expect(rows.every((row) => row.depth <= 1)).toBe(true)
  })

  it('读取旧记录时保留 parentId 字段', () => {
    const normalized = normalizeStoredRecord({
      ...baseRecord({ id: 'stored', parentId: 'root' }),
      schemaVersion: 1,
    })
    expect(normalized?.parentId).toBe('root')
  })
})
