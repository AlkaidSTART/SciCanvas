import { create } from 'zustand'
import type { GeneratedExperimentSpec } from '../ai/schema'
import type { ExperimentDefinition, ParamValues } from '../types/experiment'
import { useWorkbenchStore } from './useWorkbenchStore'
import type { ExperimentSource } from './useWorkbenchStore'

/**
 * 双通道对照实验的基线快照：
 * 把当前实验连同参数冻结为"对照基线"，与主通道并排实时对比。
 * 基线不随主通道参数变化，主通道继续自由调参、微调、AI 迭代。
 */

export interface CompareBaseline {
  experiment: ExperimentDefinition
  params: ParamValues
  source: ExperimentSource
  aiSpec: GeneratedExperimentSpec | null
  /** 锚定快照时刻的标题，便于在通道头部展示。 */
  title: string
}

interface CompareState {
  baseline: CompareBaseline | null
  pinBaseline: () => boolean
  clearBaseline: () => void
  /** 互换基线与主通道：把当前实验冻结为新基线，旧基线回到主通道继续调参。 */
  swapBaseline: () => void
}

export const useCompareStore = create<CompareState>()((set, get) => ({
  baseline: null,

  pinBaseline: () => {
    const workbench = useWorkbenchStore.getState()
    if (workbench.status === 'error') return false
    set({
      baseline: {
        experiment: workbench.experiment,
        params: { ...workbench.params },
        source: workbench.source,
        aiSpec: workbench.aiSpec,
        title: workbench.experiment.title,
      },
    })
    return true
  },

  clearBaseline: () => set({ baseline: null }),

  swapBaseline: () => {
    const { baseline } = get()
    if (!baseline) return
    const workbench = useWorkbenchStore.getState()
    const previous: CompareBaseline = {
      experiment: workbench.experiment,
      params: { ...workbench.params },
      source: workbench.source,
      aiSpec: workbench.aiSpec,
      title: workbench.experiment.title,
    }
    useWorkbenchStore.setState({
      experiment: baseline.experiment,
      params: { ...baseline.params },
      source: baseline.source,
      aiSpec: baseline.aiSpec,
      speed: 1,
      status: 'running',
      error: null,
      telemetry: [],
      probe: null,
      reloadKey: workbench.reloadKey + 1,
    })
    set({ baseline: previous })
  },
}))
