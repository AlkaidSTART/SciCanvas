import { beforeEach, describe, expect, it } from 'vitest'
import type { GeneratedExperimentSpec } from '../ai/schema'
import { DEFAULT_EXPERIMENT } from '../experiments'
import { createDefaultParams } from '../runtime/params'
import { useCompareStore } from './useCompareStore'
import { useWorkbenchStore } from './useWorkbenchStore'

const aiSpec: GeneratedExperimentSpec = {
  title: 'AI 变体',
  domain: 'Physics',
  formulaLatex: 'x(t)=A\\cos(\\omega t)',
  insight: '测试',
  renderType: 'canvas2d',
  controls: [
    { type: 'slider', key: 'k', label: '刚度', min: 0.1, max: 2, step: 0.1, default: 1.5 },
  ],
  simulationCode: 'return { createState: () => ({}), step: (s) => s, draw: () => {} }',
} as GeneratedExperimentSpec

beforeEach(() => {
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
  useCompareStore.setState({ baseline: null })
})

describe('双通道对照基线', () => {
  it('pinBaseline 冻结当前实验与参数快照', () => {
    useWorkbenchStore.getState().setParam(
      (useWorkbenchStore.getState().experiment.controls[0]?.key ?? 'k'),
      3,
    )
    expect(useCompareStore.getState().pinBaseline()).toBe(true)

    // 主通道继续改参数，基线不受影响
    useWorkbenchStore.getState().setParam('damping', 99)
    const baseline = useCompareStore.getState().baseline
    expect(baseline).not.toBeNull()
    expect(baseline?.title).toBe(useWorkbenchStore.getState().experiment.title)
    expect(baseline?.params.damping).not.toBe(99)
  })

  it('主通道运行异常时不允许锁定基线', () => {
    useWorkbenchStore.getState().syncStatus('error')
    expect(useCompareStore.getState().pinBaseline()).toBe(false)
    expect(useCompareStore.getState().baseline).toBeNull()
  })

  it('swapBaseline 互换基线与主通道', async () => {
    const original = useWorkbenchStore.getState().experiment
    useCompareStore.getState().pinBaseline()

    useWorkbenchStore.setState({
      source: 'ai',
      aiSpec,
      experiment: {
        ...DEFAULT_EXPERIMENT,
        id: 'ai-generated',
        title: 'AI 变体',
      },
      params: { k: 1.5 },
    })
    useCompareStore.getState().swapBaseline()

    const workbench = useWorkbenchStore.getState()
    expect(workbench.experiment.id).toBe(original.id)
    expect(workbench.source).toBe('preset')
    expect(workbench.reloadKey).toBe(1)
    expect(workbench.telemetry).toEqual([])

    const baseline = useCompareStore.getState().baseline
    expect(baseline?.experiment.title).toBe('AI 变体')
    expect(baseline?.source).toBe('ai')
    expect(baseline?.params.k).toBe(1.5)
  })

  it('无基线时 swapBaseline 不产生副作用', () => {
    useCompareStore.getState().swapBaseline()
    expect(useCompareStore.getState().baseline).toBeNull()
    expect(useWorkbenchStore.getState().reloadKey).toBe(0)
  })

  it('clearBaseline 清空基线', () => {
    useCompareStore.getState().pinBaseline()
    useCompareStore.getState().clearBaseline()
    expect(useCompareStore.getState().baseline).toBeNull()
  })
})
