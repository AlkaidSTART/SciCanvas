import type { TelemetrySample } from '../types/experiment'

/**
 * 科学事件哨兵（Sentinel）：对运行中的遥测流做轻量在线检测，
 * 在发散、相变跃变、持续振荡与稳态四类"值得科学家注意的瞬间"发生时主动上报。
 * 这是运行时智能：它盯着用户拖滑块的每一帧，而不是一次性回答——
 * 通用对话代理无法复制这种与实时仿真的耦合。
 */

export type SentinelEventKind = 'divergence' | 'surge' | 'oscillation' | 'steady-state'

export interface SentinelEvent {
  /** 同一指标同kind事件在一次运行内只上报一次，id 用于去重。 */
  id: string
  kind: SentinelEventKind
  metricKey: string
  t: number
  message: string
}

export const SENTINEL_EVENT_META: Record<
  SentinelEventKind,
  { label: string; tone: 'rose' | 'amber' | 'lilac' | 'mint' }
> = {
  divergence: { label: '发散', tone: 'rose' },
  surge: { label: '跃变', tone: 'amber' },
  oscillation: { label: '振荡', tone: 'lilac' },
  'steady-state': { label: '稳态', tone: 'mint' },
}

const DIVERGENCE_MIN_POINTS = 4
const DIVERGENCE_RATIO = 20
const SURGE_MIN_POINTS = 6
const SURGE_FACTOR = 4
const OSCILLATION_MIN_POINTS = 10
const OSCILLATION_WINDOW = 12
const OSCILLATION_MIN_CROSSES = 4
const STEADY_MIN_POINTS = 10
const STEADY_WINDOW = 5
const STEADY_RELATIVE_SPREAD = 0.01
const EPS = 1e-12

function mean(values: number[]): number {
  let sum = 0
  for (const value of values) sum += value
  return sum / values.length
}

function std(values: number[]): number {
  if (values.length < 2) return 0
  const mu = mean(values)
  let acc = 0
  for (const value of values) acc += (value - mu) * (value - mu)
  return Math.sqrt(acc / values.length)
}

function detectDivergence(metricKey: string, series: TelemetrySample[]): SentinelEvent | null {
  if (series.length < DIVERGENCE_MIN_POINTS) return null
  const last = series[series.length - 1]
  const value = last.values[metricKey]
  if (!Number.isFinite(value) || Math.abs(value) < EPS) return null
  const baseline = Math.max(
    Math.abs(series[0].values[metricKey] ?? 0),
    Math.abs(series[1].values[metricKey] ?? 0),
    1e-9,
  )
  if (Math.abs(value) < baseline * DIVERGENCE_RATIO) return null
  // 要求增长仍在同向加速或维持：最后两步增量同号且不塌缩，
  // 避免把"跳到新平台后小幅震荡"误报为发散。
  const deltaLast = value - series[series.length - 2].values[metricKey]
  const deltaPrev =
    series[series.length - 2].values[metricKey] - series[series.length - 3].values[metricKey]
  if (Math.sign(deltaLast) !== Math.sign(deltaPrev)) return null
  if (Math.abs(deltaLast) < Math.abs(deltaPrev) * 0.3) return null
  return {
    id: `divergence:${metricKey}`,
    kind: 'divergence',
    metricKey,
    t: last.t,
    message: `${metricKey} 正在发散式增长（已达初始的 ${DIVERGENCE_RATIO} 倍以上），系统可能失稳`,
  }
}

function detectSurge(metricKey: string, series: TelemetrySample[]): SentinelEvent | null {
  if (series.length < SURGE_MIN_POINTS) return null
  const values = series.map((sample) => sample.values[metricKey])
  const split = Math.floor(series.length / 2)
  const earlyMean = mean(values.slice(0, split))
  const earlyStd = std(values.slice(0, split))
  const lateMean = mean(values.slice(split))
  const jump = Math.abs(lateMean - earlyMean)
  if (jump < SURGE_FACTOR * (earlyStd + 1e-9) || jump < 1e-9) return null
  // 找到跃变发生的首个时刻
  const threshold = earlyMean + Math.sign(lateMean - earlyMean) * (earlyStd + jump * 0.5)
  const crossing = series.find((sample) =>
    lateMean > earlyMean
      ? sample.values[metricKey] > threshold
      : sample.values[metricKey] < threshold,
  )
  return {
    id: `surge:${metricKey}`,
    kind: 'surge',
    metricKey,
    t: crossing?.t ?? series[split].t,
    message: `${metricKey} 在 t≈${(crossing?.t ?? series[split].t).toFixed(1)} 发生显著跃变，可能跨越了临界阈值（相变）`,
  }
}

function detectOscillation(metricKey: string, series: TelemetrySample[]): SentinelEvent | null {
  if (series.length < OSCILLATION_MIN_POINTS) return null
  const window = series.slice(-OSCILLATION_WINDOW)
  const values = window.map((sample) => sample.values[metricKey])
  const mu = mean(values)
  let crosses = 0
  for (let i = 1; i < values.length; i += 1) {
    if ((values[i] - mu) * (values[i - 1] - mu) < 0) crosses += 1
  }
  if (crosses < OSCILLATION_MIN_CROSSES) return null
  const recentAmplitude = Math.max(...values) - Math.min(...values)
  const allValues = series.map((sample) => sample.values[metricKey])
  const fullAmplitude = Math.max(...allValues) - Math.min(...allValues)
  // 振幅未衰减到可忽略才值得上报；衰减收敛应归入稳态。
  if (recentAmplitude < fullAmplitude * 0.4 || recentAmplitude < 1e-9) return null
  return {
    id: `oscillation:${metricKey}`,
    kind: 'oscillation',
    metricKey,
    t: window[window.length - 1].t,
    message: `${metricKey} 进入持续振荡（近 ${window.length} 个采样内 ${crosses} 次穿越均值，振幅未衰减）`,
  }
}

function detectSteadyState(metricKey: string, series: TelemetrySample[]): SentinelEvent | null {
  if (series.length < STEADY_MIN_POINTS) return null
  const window = series.slice(-STEADY_WINDOW).map((sample) => sample.values[metricKey])
  const windowMean = mean(window)
  const spread = Math.max(...window) - Math.min(...window)
  if (Math.abs(windowMean) < EPS) return null
  if (spread > Math.abs(windowMean) * STEADY_RELATIVE_SPREAD) return null
  const allValues = series.map((sample) => sample.values[metricKey])
  const fullSpread = Math.max(...allValues) - Math.min(...allValues)
  // 之前有过明显演化、现在收敛，才叫"到达稳态"；一开始就平直的常数不值得报。
  if (fullSpread < Math.max(spread * 3, Math.abs(windowMean) * 0.005, 1e-9)) return null
  return {
    id: `steady-state:${metricKey}`,
    kind: 'steady-state',
    metricKey,
    t: series[series.length - 1].t,
    message: `${metricKey} 已收敛到稳态（≈${Number(windowMean.toPrecision(4))}），早前演化过程结束`,
  }
}

const DETECTORS = [detectDivergence, detectSurge, detectOscillation, detectSteadyState]

/**
 * 对一段遥测采样做全量检测，返回本批数据触发的全部事件。
 * 调用方负责用 event.id 去重（同一指标同类事件一次运行只报一次）。
 */
export function detectSentinelEvents(samples: TelemetrySample[]): SentinelEvent[] {
  if (samples.length === 0) return []
  const metricKeys = new Set<string>()
  for (const sample of samples) {
    for (const key of Object.keys(sample.values)) metricKeys.add(key)
  }
  const events: SentinelEvent[] = []
  for (const metricKey of metricKeys) {
    for (const detect of DETECTORS) {
      const event = detect(metricKey, samples)
      if (event) events.push(event)
    }
  }
  return events
}
