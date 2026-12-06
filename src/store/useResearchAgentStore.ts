import { create } from 'zustand'
import { generateExperiment } from '../ai/client'
import type { GeneratedExperimentSpec } from '../ai/schema'
import {
  buildAgentRefinePrompt,
  describeSentinelEvents,
  diffExperiment,
  summarizeTelemetry,
} from '../ai/researchAgent'
import type { ResearchRoundHistory } from '../ai/researchAgent'
import { detectSentinelEvents } from '../runtime/sentinel'
import {
  selectRequestEndpoint,
  useModelConfigStore,
} from './useModelConfigStore'
import { useWorkbenchStore } from './useWorkbenchStore'

export const MAX_RESEARCH_ROUNDS = 5
export const DEFAULT_RESEARCH_ROUNDS = 3
const DEFAULT_OBSERVE_MS = 3200

export type ResearchAgentStatus = 'idle' | 'running' | 'stopping' | 'done' | 'stopped' | 'error'

export type ResearchRoundStatus = 'generating' | 'observing' | 'done' | 'failed'

export interface ResearchRound {
  index: number
  title: string
  hypothesis: string
  change: string
  observation: string
  status: ResearchRoundStatus
  error?: string
}

export interface StartResearchOptions {
  goal?: string
  rounds?: number
  /** 观测窗口时长（毫秒），仅供测试注入缩短等待。 */
  observeMs?: number
}

interface ResearchAgentState {
  status: ResearchAgentStatus
  goal: string
  totalRounds: number
  rounds: ResearchRound[]
  startResearch: (options?: StartResearchOptions) => Promise<void>
  stopResearch: () => void
  resetResearch: () => void
}

let activeController: AbortController | null = null

function clampRounds(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_RESEARCH_ROUNDS
  return Math.min(Math.max(Math.round(value), 1), MAX_RESEARCH_ROUNDS)
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('aborted'))
      return
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new Error('aborted'))
    }
    signal.addEventListener('abort', onAbort)
  })
}

/**
 * 自主科研代理 store：编排「提出假设 → 生成变体 → 应用实验 → 采样遥测 → 记录观测」循环。
 * 起点为 AI 实验时直接进入 refine 迭代；起点为预设实验时第一轮先由研究目标 create 基线。
 */
export const useResearchAgentStore = create<ResearchAgentState>()((set, get) => ({
  status: 'idle',
  goal: '',
  totalRounds: DEFAULT_RESEARCH_ROUNDS,
  rounds: [],

  startResearch: async (options) => {
    if (get().status === 'running' || get().status === 'stopping') return
    const goal = (options?.goal ?? get().goal).trim()
    const totalRounds = clampRounds(options?.rounds)
    const observeMs = options?.observeMs ?? DEFAULT_OBSERVE_MS

    const workbench = useWorkbenchStore.getState()
    const needsBaseline = workbench.source !== 'ai' || !workbench.aiSpec
    if (needsBaseline && !goal) {
      set({
        status: 'error',
        goal,
        totalRounds,
        rounds: [
          {
            index: 1,
            title: '',
            hypothesis: '',
            change: '',
            observation: '',
            status: 'failed',
            error: '请先输入研究目标，或先生成一个 AI 实验',
          },
        ],
      })
      return
    }

    const controller = new AbortController()
    activeController = controller
    set({ status: 'running', goal, totalRounds, rounds: [] })

    const history: ResearchRoundHistory[] = []

    try {
      for (let index = 1; index <= totalRounds; index += 1) {
        if (controller.signal.aborted) break
        const current = useWorkbenchStore.getState()
        const currentSpec: GeneratedExperimentSpec | null =
          current.source === 'ai' ? current.aiSpec : null
        const isFirstCreate = currentSpec === null

        const placeholder: ResearchRound = {
          index,
          title: '',
          hypothesis: '',
          change: '',
          observation: '',
          status: 'generating',
        }
        set((state) => ({ rounds: [...state.rounds, placeholder] }))

        let spec: GeneratedExperimentSpec
        try {
          spec = await generateExperiment(
            isFirstCreate
              ? { prompt: goal, mode: 'create' }
              : {
                  prompt: buildAgentRefinePrompt({
                    goal,
                    roundIndex: index,
                    totalRounds,
                    history,
                  }),
                  mode: 'refine',
                  currentSpec,
                  currentParams: current.params,
                  endpointId:
                    selectRequestEndpoint(useModelConfigStore.getState()).endpointId ?? undefined,
                },
            { signal: controller.signal },
          )
        } catch (error) {
          if (controller.signal.aborted) break
          throw error
        }

        const change =
          isFirstCreate || !currentSpec ? '创建基线实验' : diffExperiment(currentSpec, spec)
        const hypothesis = spec.insight.trim()

        const applyOptions = isFirstCreate ? { newRecord: true as const } : undefined
        useWorkbenchStore.getState().applyGeneratedExperiment(spec, undefined, applyOptions)

        set((state) => ({
          rounds: state.rounds.map((round) =>
            round.index === index
              ? { ...round, title: spec.title, hypothesis, change, status: 'observing' }
              : round,
          ),
        }))

        await delay(observeMs, controller.signal)
        const samples = useWorkbenchStore.getState().telemetry
        const observation = summarizeTelemetry(samples)
        const eventNote = describeSentinelEvents(detectSentinelEvents(samples))

        set((state) => ({
          rounds: state.rounds.map((round) =>
            round.index === index
              ? {
                  ...round,
                  status: 'done',
                  observation: [observation, eventNote]
                    .filter((part) => part.length > 0)
                    .join('；') || '本轮无遥测指标，请结合画布表现判读现象',
                }
              : round,
          ),
        }))
        history.push({ index, hypothesis, change, observation: [observation, eventNote].filter(Boolean).join('；') })
      }

      if (controller.signal.aborted) {
        // resetResearch 已清空状态并接管（activeController 被置空），此处不再改写
        if (activeController !== controller) return
        set((state) => ({
          status: 'stopped',
          rounds: state.rounds.map((round) =>
            round.status === 'generating' || round.status === 'observing'
              ? { ...round, status: 'failed', error: '已被手动停止' }
              : round,
          ),
        }))
      } else {
        set({ status: 'done' })
      }
    } catch (error) {
      if (activeController !== controller) return
      if (controller.signal.aborted) {
        set((state) => ({
          status: 'stopped',
          rounds: state.rounds.map((round) =>
            round.status === 'generating' || round.status === 'observing'
              ? { ...round, status: 'failed', error: '已被手动停止' }
              : round,
          ),
        }))
        return
      }
      const message = error instanceof Error ? error.message : '研究过程出现未知错误'
      set((state) => ({
        status: 'error',
        rounds: state.rounds.map((round) =>
          round.status === 'generating' || round.status === 'observing'
            ? { ...round, status: 'failed', error: message }
            : round,
        ),
      }))
    } finally {
      if (activeController === controller) activeController = null
    }
  },

  stopResearch: () => {
    if (get().status !== 'running' && get().status !== 'stopping') return
    set({ status: 'stopping' })
    activeController?.abort()
  },

  resetResearch: () => {
    if (get().status === 'running' || get().status === 'stopping') {
      activeController?.abort()
    }
    activeController = null
    set({ status: 'idle', rounds: [] })
  },
}))
