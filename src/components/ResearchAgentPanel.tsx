import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { exportResearchCard } from '../export/researchCard'
import { useResearchAgentStore } from '../store/useResearchAgentStore'
import type { ResearchRound } from '../store/useResearchAgentStore'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import {
  AlertIcon,
  CloseIcon,
  SparklesIcon,
  StopIcon,
} from './icons'
import {
  COLLAPSE_VARIANTS,
  FAST_TRANSITION,
  TAP_BUTTON,
} from './motion'

const ROUND_CHOICES = [2, 3, 5]

const STATUS_LABEL: Record<string, string> = {
  generating: '正在提出假设并生成变体…',
  observing: '已应用，正在观测遥测数据…',
}

const OVERALL_LABEL: Record<string, string> = {
  idle: '待启动',
  running: '研究中',
  stopping: '正在停止…',
  done: '研究完成',
  stopped: '已停止',
  error: '研究中断',
}

function RoundCard({ round }: { round: ResearchRound }) {
  const failed = round.status === 'failed'
  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={FAST_TRANSITION}
      className={`rounded-[12px] border px-2.5 py-2 ${
        failed
          ? 'border-rose/35 bg-rose/[0.07]'
          : 'border-[rgba(138,118,168,0.3)] bg-[rgba(138,118,168,0.06)]'
      }`}
    >
      <div className="flex items-center gap-1.5">
        <span
          className={`rounded-full px-1.5 py-0.2 font-mono text-[9px] font-semibold ${
            failed ? 'bg-rose/20 text-[#a9605f]' : 'bg-[rgba(138,118,168,0.22)] text-[#6d5a7d]'
          }`}
        >
          R{round.index}
        </span>
        {round.title && (
          <span className="truncate text-[11px] font-medium text-ink">{round.title}</span>
        )}
        <span className="ml-auto flex-none font-mono text-[9px] text-ink-faint">
          {failed ? '失败' : STATUS_LABEL[round.status] ? '进行中' : '完成'}
        </span>
      </div>

      {round.hypothesis && (
        <p className="mb-0 mt-1.5 line-clamp-3 text-[10.5px] leading-[1.55] text-ink-dim">
          <span className="font-medium text-[#6d5a7d]">假设：</span>
          {round.hypothesis}
        </p>
      )}
      {round.change && (
        <p className="mb-0 mt-1 line-clamp-2 text-[10px] leading-[1.5] text-ink-faint">
          <span className="font-medium">改动：</span>
          {round.change}
        </p>
      )}
      {round.observation && (
        <p className="mb-0 mt-1 line-clamp-3 text-[10px] leading-[1.5] text-ink-faint">
          <span className="font-medium text-[#4F7292]">观测：</span>
          {round.observation}
        </p>
      )}
      {round.error && (
        <p role="alert" className="mb-0 mt-1 text-[10px] leading-[1.5] text-[#a9605f]">
          {round.error}
        </p>
      )}
      {round.status === 'generating' && (
        <div className="mt-1.5 h-[2px] overflow-hidden rounded-full bg-[rgba(138,118,168,0.16)]">
          <div className="animate-shimmer-slide h-full w-1/2 rounded-full bg-[linear-gradient(90deg,transparent,#8A76A8,transparent)]" />
        </div>
      )}
    </motion.li>
  )
}

/**
 * 自主科研代理面板：一键让 AI 代理对当前实验开展多轮「假设 → 变体 → 观测」自动研究，
 * 每轮留下可追溯的研究日志。
 */
export function ResearchAgentPanel() {
  const status = useResearchAgentStore((state) => state.status)
  const totalRounds = useResearchAgentStore((state) => state.totalRounds)
  const rounds = useResearchAgentStore((state) => state.rounds)
  const startResearch = useResearchAgentStore((state) => state.startResearch)
  const stopResearch = useResearchAgentStore((state) => state.stopResearch)
  const resetResearch = useResearchAgentStore((state) => state.resetResearch)

  const source = useWorkbenchStore((state) => state.source)
  const healStatus = useWorkbenchStore((state) => state.heal.status)

  const [goalDraft, setGoalDraft] = useState('')
  const [roundChoice, setRoundChoice] = useState(3)
  const [cardBusy, setCardBusy] = useState(false)
  const [cardError, setCardError] = useState<string | null>(null)
  const listRef = useRef<HTMLOListElement>(null)

  const running = status === 'running' || status === 'stopping'
  const healing = healStatus === 'requesting' || healStatus === 'applied'
  const finished = status === 'done' || status === 'stopped' || status === 'error'

  useEffect(() => {
    if (running && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight
    }
  }, [rounds.length, running])

  const handleStart = () => {
    if (!running) void startResearch({ goal: goalDraft.trim(), rounds: roundChoice })
  }

  const startDisabled = running || healing
  const canStart = !startDisabled && (source === 'ai' || goalDraft.trim().length > 0)
  const doneRoundCount = rounds.filter((round) => round.status === 'done').length

  const handleExportCard = () => {
    if (cardBusy) return
    setCardBusy(true)
    setCardError(null)
    try {
      exportResearchCard()
    } catch (error) {
      setCardError(error instanceof Error ? error.message : '导出失败，请稍后重试')
    } finally {
      setCardBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-2 px-3.5 py-3" aria-label="自主科研代理">
      <div className="flex items-center justify-between gap-2">
        <h2 className="m-0 flex items-center gap-1.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.13em] text-[#6d5a7d]">
          <SparklesIcon className="size-3" />
          自主科研代理
        </h2>
        <span
          className={`rounded-full px-1.5 py-0.2 font-mono text-[8.5px] ${
            running
              ? 'animate-pulse-soft bg-[rgba(138,118,168,0.2)] text-[#6d5a7d]'
              : finished
                ? 'bg-mint/20 text-[#4a6b58]'
                : 'border border-line bg-surface text-ink-faint'
          }`}
        >
          {OVERALL_LABEL[status] ?? status}
        </span>
      </div>

      <p className="m-0 text-[10px] leading-[1.5] text-ink-faint">
        {source === 'ai'
          ? 'AI 代理将基于当前实验自主迭代：提出假设 → 生成变体 → 观测遥测 → 下一轮假设。'
          : '输入一个科学问题，代理会先生成基线实验，再自主迭代多轮假设检验。'}
      </p>

      {!running && (
        <motion.div
          animate={{ opacity: finished ? 0.92 : 1 }}
          transition={FAST_TRANSITION}
          className="flex flex-col gap-1.5"
        >
          <textarea
            className="resize-none rounded-[8px] border border-line bg-surface-soft px-2.5 py-[7px] text-[11px] leading-[1.55] text-ink placeholder:text-ink-faint focus:border-accent-line focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            rows={2}
            value={goalDraft}
            maxLength={400}
            disabled={healing}
            placeholder={
              source === 'ai'
                ? '研究目标（可留空让代理自由探索）…'
                : '例如：探究阻尼系数如何影响共振峰值…'
            }
            aria-label="研究目标"
            onChange={(event) => setGoalDraft(event.target.value)}
          />
          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-1">
              {ROUND_CHOICES.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  disabled={healing}
                  aria-pressed={roundChoice === choice}
                  onClick={() => setRoundChoice(choice)}
                  className={`rounded-full border px-2 py-[3px] font-mono text-[10px] transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                    roundChoice === choice
                      ? 'border-[rgba(138,118,168,0.5)] bg-[rgba(138,118,168,0.14)] text-[#6d5a7d]'
                      : 'border-line bg-surface text-ink-faint enabled:hover:text-ink-dim'
                  }`}
                >
                  {choice}轮
                </button>
              ))}
            </div>
            <motion.button
              whileTap={canStart ? TAP_BUTTON : undefined}
              type="button"
              disabled={!canStart}
              onClick={handleStart}
              title={
                canStart
                  ? `让 AI 代理自主研究 ${roundChoice} 轮`
                  : source === 'ai'
                    ? '当前不可启动'
                    : '请先输入研究目标'
              }
              className="ml-auto flex items-center gap-1 rounded-lg border border-transparent bg-[#6d5a7d] px-2.5 py-[6px] text-[10.5px] font-semibold text-[#fbf7ef] transition-colors enabled:hover:bg-[#5d4b6c] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <SparklesIcon className="size-3" />
              开始自主研究
            </motion.button>
            {finished && (
              <motion.button
                whileTap={TAP_BUTTON}
                type="button"
                onClick={resetResearch}
                aria-label="清空研究日志"
                title="清空研究日志"
                className="grid size-[26px] place-items-center rounded-lg border border-line bg-surface text-ink-faint transition-colors hover:border-line-strong hover:text-ink"
              >
                <CloseIcon className="size-3" />
              </motion.button>
            )}
          </div>
        </motion.div>
      )}

      {running && (
        <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[rgba(138,118,168,0.36)] bg-[rgba(138,118,168,0.08)] px-2.5 py-1.5">
          <span className="font-mono text-[10px] text-[#6d5a7d]">
            第 {Math.min(rounds.length, totalRounds)}/{totalRounds} 轮 ·{' '}
            {STATUS_LABEL[rounds[rounds.length - 1]?.status ?? 'generating'] ?? '…'}
          </span>
          <motion.button
            whileTap={TAP_BUTTON}
            type="button"
            onClick={stopResearch}
            disabled={status === 'stopping'}
            className="flex items-center gap-1 rounded-lg border border-rose/40 bg-surface px-2 py-[3px] text-[10px] font-medium text-[#a9605f] transition-colors enabled:hover:bg-rose/10 disabled:opacity-50"
          >
            <StopIcon className="size-2.5" />
            停止
          </motion.button>
        </div>
      )}

      <AnimatePresence initial={false}>
        {rounds.length > 0 && (
          <motion.ol
            ref={listRef}
            variants={COLLAPSE_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="workbench-scroll m-0 flex max-h-[280px] list-none flex-col gap-1.5 overflow-y-auto p-0"
            aria-label="研究日志"
          >
            {rounds.map((round) => (
              <RoundCard key={round.index} round={round} />
            ))}
            {status === 'done' && rounds.some((round) => round.status === 'done') && (
              <motion.li
                layout
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.3, delay: 0.1 }}
                className="flex items-center gap-1.5 rounded-[12px] border border-mint/35 bg-mint/[0.08] px-2.5 py-2 text-[10.5px] leading-[1.5] text-[#4a6b58]"
              >
                <SparklesIcon className="size-3 flex-none" />
                研究完成，共 {doneRoundCount} 轮有效实验。
                可继续微调，或清空后开启新一轮研究。
              </motion.li>
            )}
          </motion.ol>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {finished && doneRoundCount > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={FAST_TRANSITION}
            className="flex flex-col gap-1"
          >
            <motion.button
              whileTap={cardBusy ? undefined : TAP_BUTTON}
              type="button"
              disabled={cardBusy}
              onClick={handleExportCard}
              title="把本次研究过程导出为单文件 HTML 卡片，可离线打开并分享"
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[rgba(138,118,168,0.4)] bg-surface px-2.5 py-[6px] text-[10.5px] font-medium text-[#6d5a7d] transition-colors enabled:hover:bg-[rgba(138,118,168,0.1)] disabled:opacity-50"
            >
              <SparklesIcon className="size-3" />
              {cardBusy ? '生成中…' : '导出研究卡片'}
            </motion.button>
            {cardError && (
              <p role="alert" className="m-0 text-[10px] leading-[1.5] text-[#a9605f]">
                {cardError}
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {status === 'error' && rounds.every((round) => round.status !== 'failed') && (
        <p
          role="alert"
          className="m-0 flex items-center gap-1.5 rounded-[8px] border border-rose/30 bg-rose/[0.1] px-2.5 py-1.5 text-[10.5px] text-[#a9605f]"
        >
          <AlertIcon className="size-3 flex-none" />
          研究过程被中断，请检查模型配置后重试。
        </p>
      )}
    </section>
  )
}
