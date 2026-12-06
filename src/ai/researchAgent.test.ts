import { describe, expect, it } from 'vitest'
import type { GeneratedExperimentSpec } from './schema'
import {
  buildAgentRefinePrompt,
  diffExperiment,
  summarizeTelemetry,
} from './researchAgent'

function makeSpec(overrides: Partial<GeneratedExperimentSpec> = {}): GeneratedExperimentSpec {
  return {
    title: '阻尼振动',
    domain: 'Physics',
    formulaLatex: 'm\\ddot{x} + c\\dot{x} + kx = 0',
    insight: '观察阻尼对振幅的影响。',
    renderType: 'canvas2d',
    controls: [
      { type: 'slider', key: 'c', label: '阻尼', min: 0, max: 2, step: 0.1, default: 0.5 },
    ],
    simulationCode: 'return { createState: () => ({}), step: (s) => s, draw: () => {} }',
    ...overrides,
  } as GeneratedExperimentSpec
}

describe('buildAgentRefinePrompt', () => {
  it('包含研究目标、轮次与历史记录', () => {
    const prompt = buildAgentRefinePrompt({
      goal: '探究共振条件',
      roundIndex: 2,
      totalRounds: 5,
      history: [
        {
          index: 1,
          hypothesis: '加大驱动频率会提高振幅',
          change: '驱动频率默认值 1 → 2',
          observation: 'amplitude 1.2 → 3.4（持续上升）',
        },
      ],
    })
    expect(prompt).toContain('探究共振条件')
    expect(prompt).toContain('第 2/5 轮')
    expect(prompt).toContain('加大驱动频率会提高振幅')
    expect(prompt).toContain('amplitude 1.2 → 3.4（持续上升）')
    expect(prompt).toContain('假设：')
  })

  it('无历史时给出第一轮研究指引', () => {
    const prompt = buildAgentRefinePrompt({
      goal: '',
      roundIndex: 1,
      totalRounds: 3,
      history: [],
    })
    expect(prompt).toContain('第 1/3 轮')
    expect(prompt).toContain('第一轮研究')
  })
})

describe('summarizeTelemetry', () => {
  it('空采样返回空字符串', () => {
    expect(summarizeTelemetry([])).toBe('')
    expect(summarizeTelemetry([{ t: 0, values: {} }])).toBe('')
  })

  it('识别持续上升与持续下降', () => {
    const rising = summarizeTelemetry([
      { t: 0, values: { energy: 1 } },
      { t: 1, values: { energy: 2 } },
      { t: 2, values: { energy: 4 } },
    ])
    expect(rising).toContain('energy 1 → 4')
    expect(rising).toContain('持续上升')

    const falling = summarizeTelemetry([
      { t: 0, values: { amp: 8, loss: 5 } },
      { t: 1, values: { amp: 3, loss: 5.001 } },
    ])
    expect(falling).toContain('amp 8 → 3')
    expect(falling).toContain('持续下降')
    expect(falling).toContain('loss 稳定在 5.001')
  })

  it('识别数量级跃升', () => {
    const exploded = summarizeTelemetry([
      { t: 0, values: { x: 0.5 } },
      { t: 1, values: { x: 40 } },
      { t: 2, values: { x: 900 } },
    ])
    expect(exploded).toContain('数量级跃升')
  })

  it('最多汇总 4 个指标', () => {
    const summary = summarizeTelemetry([
      { t: 0, values: { a: 1, b: 2, c: 3, d: 4, e: 5 } },
      { t: 1, values: { a: 2, b: 3, c: 4, d: 5, e: 6 } },
    ])
    expect(summary.split('；').length).toBe(4)
  })
})

describe('diffExperiment', () => {
  it('识别控件默认值修改与新增/移除', () => {
    const prev = makeSpec({
      controls: [
        { type: 'slider', key: 'c', label: '阻尼', min: 0, max: 2, step: 0.1, default: 0.5 },
        { type: 'slider', key: 'f', label: '频率', min: 0, max: 5, step: 0.1, default: 1 },
      ],
    })
    const next = makeSpec({
      controls: [
        { type: 'slider', key: 'c', label: '阻尼', min: 0, max: 2, step: 0.1, default: 1.5 },
        { type: 'slider', key: 'noise', label: '噪声', min: 0, max: 1, step: 0.05, default: 0.2 },
      ],
    })
    const diff = diffExperiment(prev, next)
    expect(diff).toContain('阻尼 默认值 0.5 → 1.5')
    expect(diff).toContain('新增控件 噪声')
    expect(diff).toContain('移除控件 频率')
  })

  it('识别更名与公式更新', () => {
    const diff = diffExperiment(makeSpec(), makeSpec({ title: '受迫共振', formulaLatex: 'F=ma' }))
    expect(diff).toContain('受迫共振')
    expect(diff).toContain('更新了核心公式')
  })

  it('无差异时返回兜底描述', () => {
    expect(diffExperiment(makeSpec(), makeSpec())).toBe('微调场景表现与元素细节')
  })
})
