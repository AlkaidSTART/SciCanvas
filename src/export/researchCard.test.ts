import { beforeEach, describe, expect, it } from 'vitest'
import type { ResearchRound } from '../store/useResearchAgentStore'
import { useResearchAgentStore } from '../store/useResearchAgentStore'
import { buildResearchCardHtml, exportResearchCard } from './researchCard'

function makeRound(overrides: Partial<ResearchRound> = {}): ResearchRound {
  return {
    index: 1,
    title: '阻尼振动研究',
    hypothesis: '假设：阻尼越大振幅衰减越快。',
    change: '阻尼 默认值 0.5 → 1.5',
    observation: 'energy 2.1 → 0.3（持续下降）',
    status: 'done',
    ...overrides,
  }
}

beforeEach(() => {
  useResearchAgentStore.setState({ status: 'done', goal: '', totalRounds: 3, rounds: [] })
})

describe('buildResearchCardHtml', () => {
  it('包含目标、公式与各轮内容', () => {
    const { html, bytes } = buildResearchCardHtml({
      experimentTitle: '受迫共振',
      domain: 'Physics',
      formulaLatex: 'm\\ddot{x}+c\\dot{x}+kx=F_0\\cos(\\omega t)',
      goal: '探究共振条件',
      rounds: [makeRound()],
      generatedAt: '2026/12/06 13:00:00',
    })
    expect(html).toContain('受迫共振')
    expect(html).toContain('探究共振条件')
    expect(html).toContain('阻尼越大振幅衰减越快')
    expect(html).toContain('energy 2.1 → 0.3')
    expect(html).toContain('SciCanvas')
    expect(bytes).toBeGreaterThan(0)
  })

  it('转义模型输出中的 HTML，防止注入', () => {
    const { html } = buildResearchCardHtml({
      experimentTitle: '<script>alert(1)</script>',
      domain: 'Physics',
      formulaLatex: 'x=1',
      goal: '',
      rounds: [
        makeRound({
          hypothesis: '</section><img src=x onerror=alert(1)>',
          observation: '"引号"与\'单引号\'',
        }),
      ],
      generatedAt: '2026/12/06',
    })
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&quot;引号&quot;')
  })

  it('失败轮次显示中断标记', () => {
    const { html } = buildResearchCardHtml({
      experimentTitle: '实验',
      domain: 'Physics',
      formulaLatex: 'x=1',
      goal: '目标',
      rounds: [makeRound({ status: 'failed', error: '已被手动停止' })],
      generatedAt: '2026/12/06',
    })
    expect(html).toContain('round-failed')
    expect(html).toContain('已被手动停止')
    expect(html).toContain('未完成')
  })
})

describe('exportResearchCard', () => {
  it('没有完成轮次时抛出可读错误', () => {
    useResearchAgentStore.setState({
      status: 'idle',
      rounds: [makeRound({ status: 'generating', observation: '', change: '', hypothesis: '' })],
    })
    expect(() => exportResearchCard()).toThrow('自主研究')
  })
})
