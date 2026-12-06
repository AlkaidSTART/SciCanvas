import type { TelemetrySample } from '../types/experiment'
import type { GeneratedExperimentSpec } from './schema'
import type { SentinelEvent } from '../runtime/sentinel'

/**
 * 自主科研代理（Research Agent）的纯逻辑层：
 * 每一轮研究 = 提出假设（写回 insight）→ 增量修改实验 → 采样遥测形成观测。
 * 本模块只负责提示词组装、遥测摘要与实验差异描述，便于单测覆盖。
 */

export interface ResearchRoundHistory {
  index: number
  hypothesis: string
  change: string
  observation: string
}

const MAX_HISTORY_CHARS = 2600
const MAX_METRICS_IN_SUMMARY = 4

/**
 * 组装某一轮的代理微调指令：研究目标 + 历史轮次（假设/改动/观测）+ 行为约束。
 * 要求模型把本轮假设与推理写进 insight，便于代理日志直接展示。
 */
export function buildAgentRefinePrompt(options: {
  goal: string
  roundIndex: number
  totalRounds: number
  history: ResearchRoundHistory[]
}): string {
  const { goal, roundIndex, totalRounds, history } = options
  const historyText = history
    .slice(-4)
    .map(
      (round) =>
        `第 ${round.index} 轮｜假设：${round.hypothesis || '（未记录）'}｜改动：${
          round.change || '（无）'
        }｜观测：${round.observation || '（无遥测）'}`,
    )
    .join('\n')
    .slice(0, MAX_HISTORY_CHARS)

  return [
    `你是 SciCanvas 的自主科研代理，正在对当前实验开展第 ${roundIndex}/${totalRounds} 轮自主研究。`,
    goal ? `研究目标：${goal}` : '研究目标：自主深入探索当前实验蕴含的科学问题。',
    historyText ? `前几轮研究记录：\n${historyText}` : '这是第一轮研究，请从最有洞察力的假设切入。',
    [
      '本轮任务：',
      '1. 基于历史观测提出一个可被实验检验的新假设，并设计对应的实验变体（增量修改当前实验，保持 renderType、控件 key 与整体结构稳定）。',
      '2. 一次只检验一个变量假设：优先调整某 1-2 个控件的默认值、取值范围，或补充一个能凸显假设的对照元素（如基准虚线、标注、遥测指标）。',
      '3. 必须把本轮假设写入 insight，格式以「假设：」开头，随后用一两句说明预期观测到什么现象。',
      '4. 不要推翻重做，不要解释过程，输出完整 schema JSON。',
    ].join('\n'),
  ].join('\n\n')
}

interface MetricSummary {
  key: string
  first: number
  last: number
  min: number
  max: number
}

function collectMetricSummaries(samples: TelemetrySample[]): MetricSummary[] {
  const stats = new Map<string, MetricSummary>()
  for (const sample of samples) {
    for (const [key, value] of Object.entries(sample.values)) {
      if (!Number.isFinite(value)) continue
      const existing = stats.get(key)
      if (!existing) {
        stats.set(key, { key, first: value, last: value, min: value, max: value })
        continue
      }
      existing.last = value
      existing.min = Math.min(existing.min, value)
      existing.max = Math.max(existing.max, value)
    }
  }
  return Array.from(stats.values())
}

function describeTrend(summary: MetricSummary): string {
  const span = summary.max - summary.min
  const delta = summary.last - summary.first
  const magnitude = Math.max(Math.abs(summary.first), Math.abs(summary.last), 1e-9)
  if (span <= magnitude * 1e-3) return '基本平稳'
  const ratio = delta / span
  if (Math.abs(ratio) < 0.15) return '先变后回到起点（震荡）'
  if (summary.min > 0 && summary.max / summary.min > 20) {
    return '出现数量级跃升'
  }
  return delta > 0 ? '持续上升' : '持续下降'
}

function formatNumber(value: number): string {
  const abs = Math.abs(value)
  if (abs !== 0 && (abs < 0.001 || abs >= 100000)) return value.toExponential(2)
  return String(Number(value.toFixed(3)))
}

/**
 * 把一段遥测采样压缩成一句人话观测：每个指标给出首末值与趋势。
 * 无有效采样时返回空字符串，由调用方决定兜底文案。
 */
export function summarizeTelemetry(samples: TelemetrySample[]): string {
  if (samples.length === 0) return ''
  const summaries = collectMetricSummaries(samples).slice(0, MAX_METRICS_IN_SUMMARY)
  if (summaries.length === 0) return ''
  return summaries
    .map((summary) => {
      const trend = describeTrend(summary)
      if (trend === '基本平稳') {
        return `${summary.key} 稳定在 ${formatNumber(summary.last)}`
      }
      return `${summary.key} ${formatNumber(summary.first)} → ${formatNumber(summary.last)}（${trend}）`
    })
    .join('；')
}

const MAX_CHANGE_ITEMS = 4

function describeControlDelta(
  prevControls: GeneratedExperimentSpec['controls'],
  nextControls: GeneratedExperimentSpec['controls'],
): string[] {
  const items: string[] = []
  const prevByKey = new Map(prevControls.map((control) => [control.key, control]))
  const nextByKey = new Map(nextControls.map((control) => [control.key, control]))

  for (const control of nextControls) {
    if (!prevByKey.has(control.key)) {
      items.push(`新增控件 ${control.label || control.key}`)
      continue
    }
    const before = prevByKey.get(control.key)
    if (
      before &&
      before.type === 'slider' &&
      control.type === 'slider' &&
      before.default !== control.default
    ) {
      items.push(`${control.label || control.key} 默认值 ${before.default} → ${control.default}`)
    }
  }
  for (const control of prevControls) {
    if (!nextByKey.has(control.key)) {
      items.push(`移除控件 ${control.label || control.key}`)
    }
  }
  return items
}

/**
 * 把哨兵检测到的科学事件压缩成一句观测补充，供代理日志与下一轮提示词使用。
 */
export function describeSentinelEvents(events: SentinelEvent[]): string {
  if (events.length === 0) return ''
  return events
    .slice(-3)
    .map((event) => `${event.message}（t=${event.t.toFixed(1)}）`)
    .join('；')
}

/**
 * 对比相邻两轮实验，输出一句话改动描述，供代理日志与下一轮提示词使用。
 */
export function diffExperiment(
  prev: GeneratedExperimentSpec,
  next: GeneratedExperimentSpec,
): string {
  const items = describeControlDelta(prev.controls, next.controls)
  if (prev.title !== next.title) items.unshift(`实验更名为「${next.title}」`)
  if (prev.formulaLatex !== next.formulaLatex) items.push('更新了核心公式')
  if (items.length === 0) return '微调场景表现与元素细节'
  return items.slice(0, MAX_CHANGE_ITEMS).join('；')
}
