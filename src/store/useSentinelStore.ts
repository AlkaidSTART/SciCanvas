import { create } from 'zustand'
import { detectSentinelEvents } from '../runtime/sentinel'
import type { SentinelEvent } from '../runtime/sentinel'
import type { TelemetrySample } from '../types/experiment'

const MAX_EVENTS = 12

interface SentinelState {
  events: SentinelEvent[]
  /** 摄入最新遥测采样，检测并合并新事件（按 id 去重）。 */
  ingestSamples: (samples: TelemetrySample[]) => void
  /** 实验切换/重置时清空事件流。 */
  reset: () => void
}

export const useSentinelStore = create<SentinelState>()((set, get) => ({
  events: [],

  ingestSamples: (samples) => {
    if (samples.length === 0) return
    const known = new Set(get().events.map((event) => event.id))
    const detected = detectSentinelEvents(samples)
    const fresh = detected.filter((event) => !known.has(event.id))
    if (fresh.length === 0) return
    set((state) => ({ events: [...state.events, ...fresh].slice(-MAX_EVENTS) }))
  },

  reset: () => {
    if (get().events.length === 0) return
    set({ events: [] })
  },
}))
