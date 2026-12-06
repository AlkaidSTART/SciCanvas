import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MockedFunction } from 'vitest'
import { generateExperiment } from '../ai/client'
import type { GenerateExperimentRequest } from '../ai/client'
import type { GeneratedExperimentSpec } from '../ai/schema'
import { DEFAULT_EXPERIMENT } from '../experiments'
import { createDefaultParams } from '../runtime/params'
import { useWorkbenchStore } from './useWorkbenchStore'
import { useResearchAgentStore } from './useResearchAgentStore'

vi.mock('../ai/client', () => ({
  generateExperiment: vi.fn(),
}))

const mockGenerate = generateExperiment as MockedFunction<typeof generateExperiment>

function callAt(index: number): GenerateExperimentRequest {
  const [request] = mockGenerate.mock.calls[index]
  return request as GenerateExperimentRequest
}

function makeSpec(title: string, insight: string, damping: number): GeneratedExperimentSpec {
  return {
    title,
    domain: 'Physics',
    formulaLatex: 'm\\ddot{x} + c\\dot{x} + kx = 0',
    insight,
    renderType: 'canvas2d',
    controls: [
      { type: 'slider', key: 'c', label: '阻尼', min: 0, max: 2, step: 0.1, default: damping },
    ],
    simulationCode: 'return { createState: () => ({}), step: (s) => s, draw: () => {} }',
  } as GeneratedExperimentSpec
}

beforeEach(() => {
  vi.clearAllMocks()
  useWorkbenchStore.setState({
    experiment: DEFAULT_EXPERIMENT,
    params: createDefaultParams(DEFAULT_EXPERIMENT),
    speed: 1,
    reloadKey: 0,
    restartKey: 0,
    status: 'running',
    error: null,
    telemetry: [],
    probe: null,
    source: 'preset',
    aiSpec: null,
    lastGoodAi: null,
    heal: { status: 'idle', attempt: 0, maxAttempts: 2, message: '', failed: null },
    presentation: false,
    workspaceRecordId: null,
  })
  useResearchAgentStore.setState({ status: 'idle', goal: '', totalRounds: 3, rounds: [] })
})

describe('自主科研代理', () => {
  it('从预设起步时第一轮 create 基线，后续轮 refine 迭代', async () => {
    const specA = makeSpec('基线实验', '假设：阻尼越大衰减越快。', 0.5)
    const specB = makeSpec('基线实验', '假设：过阻尼会消除振荡。', 1.5)
    mockGenerate
      .mockResolvedValueOnce(specA)
      .mockResolvedValueOnce(specB)

    await useResearchAgentStore.getState().startResearch({
      goal: '探究阻尼对衰减的影响',
      rounds: 2,
      observeMs: 0,
    })

    expect(mockGenerate).toHaveBeenCalledTimes(2)
    expect(callAt(0)).toMatchObject({ mode: 'create', prompt: '探究阻尼对衰减的影响' })
    const secondCall = callAt(1)
    expect(secondCall).toMatchObject({ mode: 'refine' })
    expect(secondCall.currentSpec).toEqual(specA)

    const state = useResearchAgentStore.getState()
    expect(state.status).toBe('done')
    expect(state.rounds).toHaveLength(2)
    expect(state.rounds[0]).toMatchObject({
      index: 1,
      title: '基线实验',
      change: '创建基线实验',
      status: 'done',
    })
    expect(state.rounds[1].change).toContain('阻尼 默认值 0.5 → 1.5')
    // 应用后运行时遥测被清空，无指标时应给出兜底观测文案
    expect(state.rounds[0].observation).toContain('无遥测')
    // 第二轮的 refine 提示词携带了第一轮历史
    const refinePrompt = secondCall.prompt as string
    expect(refinePrompt).toContain('第 2/2 轮')
    expect(refinePrompt).toContain('阻尼越大衰减越快')
    expect(useWorkbenchStore.getState().aiSpec).toEqual(specB)
    expect(useWorkbenchStore.getState().params.c).toBe(1.5)
  })

  it('从 AI 实验起步时所有轮都走 refine', async () => {
    const baseline = makeSpec('当前实验', '初始。', 0.5)
    const next = makeSpec('当前实验', '假设：噪声会抹平共振峰。', 0.5)
    useWorkbenchStore.setState({ source: 'ai', aiSpec: baseline })
    mockGenerate.mockResolvedValueOnce(next)

    await useResearchAgentStore
      .getState()
      .startResearch({ rounds: 1, observeMs: 0 })

    expect(mockGenerate).toHaveBeenCalledTimes(1)
    const only = callAt(0)
    expect(only.mode).toBe('refine')
    expect(only.currentSpec).toEqual(baseline)
    expect(useResearchAgentStore.getState().rounds[0].change).toBe('微调场景表现与元素细节')
  })

  it('预设起点且无目标时直接失败并提示', async () => {
    await useResearchAgentStore.getState().startResearch({ rounds: 1, observeMs: 0 })
    expect(mockGenerate).not.toHaveBeenCalled()
    const state = useResearchAgentStore.getState()
    expect(state.status).toBe('error')
    expect(state.rounds[0].error).toContain('研究目标')
  })

  it('生成失败时标记错误与失败轮次', async () => {
    mockGenerate.mockRejectedValueOnce(new Error('模型服务超时'))
    await useResearchAgentStore.getState().startResearch({
      goal: '探究混沌敏感性',
      rounds: 3,
      observeMs: 0,
    })
    const state = useResearchAgentStore.getState()
    expect(state.status).toBe('error')
    expect(state.rounds).toHaveLength(1)
    expect(state.rounds[0].status).toBe('failed')
    expect(state.rounds[0].error).toBe('模型服务超时')
  })

  it('观测窗口内手动停止会中止循环', async () => {
    const specA = makeSpec('基线实验', '假设一。', 0.5)
    mockGenerate.mockResolvedValue(specA)
    const runPromise = useResearchAgentStore
      .getState()
      .startResearch({ goal: '探究共振', rounds: 3, observeMs: 5000 })

    await vi.waitFor(() => {
      expect(useResearchAgentStore.getState().rounds[0]?.status).toBe('observing')
    })
    useResearchAgentStore.getState().stopResearch()
    await runPromise

    const state = useResearchAgentStore.getState()
    expect(state.status).toBe('stopped')
    expect(state.rounds[0].status).toBe('failed')
    expect(state.rounds[0].error).toBe('已被手动停止')
    expect(mockGenerate).toHaveBeenCalledTimes(1)
  })

  it('resetResearch 在运行中会中止并清空', async () => {
    mockGenerate.mockResolvedValue(makeSpec('基线', '假设。', 0.5))
    const runPromise = useResearchAgentStore
      .getState()
      .startResearch({ goal: '探究共振', rounds: 3, observeMs: 5000 })
    await vi.waitFor(() => {
      expect(useResearchAgentStore.getState().status).toBe('running')
    })
    useResearchAgentStore.getState().resetResearch()
    await runPromise
    const state = useResearchAgentStore.getState()
    expect(state.status).toBe('idle')
    expect(state.rounds).toHaveLength(0)
  })
})
