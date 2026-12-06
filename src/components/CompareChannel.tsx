import { useEffect, useMemo, useRef, useState } from 'react'
import katex from 'katex'
import { AnimatePresence, motion } from 'motion/react'
import type { RuntimeStatus } from '../runtime/CanvasRuntime'
import { CanvasRuntime } from '../runtime/CanvasRuntime'
import { SANDBOX_HTML } from '../runtime/sandboxBootstrap'
import { useCompareStore } from '../store/useCompareStore'
import { CloseIcon, PauseIcon, PlayIcon, ResetIcon, SwapIcon } from './icons'
import { MEDIUM_TRANSITION, TAP_BUTTON } from './motion'

const STATUS_VALUES: RuntimeStatus[] = ['running', 'paused', 'error']

const STATUS_LABEL: Record<RuntimeStatus, string> = {
  running: '运行中',
  paused: '已暂停',
  error: '基线异常',
}

const STATUS_DOT_STYLE: Record<RuntimeStatus, string> = {
  running: 'bg-mint',
  paused: 'bg-amber',
  error: 'bg-danger',
}

const INIT_TIMEOUT_MS = 6_000
const PING_INTERVAL_MS = 200

/**
 * 双通道对照的基线通道：参数在锁定时刻被冻结，与主通道并排独立运行。
 * 内置实验与 AI scene2d 实验走本地 CanvasRuntime；
 * canvas2d AI 实验走与主通道同协议的独立隔离 iframe。
 */
export function CompareChannel() {
  const baseline = useCompareStore((state) => state.baseline)
  const swapBaseline = useCompareStore((state) => state.swapBaseline)
  const clearBaseline = useCompareStore((state) => state.clearBaseline)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const runtimeRef = useRef<CanvasRuntime | null>(null)
  const sandboxSendRef = useRef<(message: Record<string, unknown>) => void>(() => {})
  const [status, setStatus] = useState<RuntimeStatus>('running')

  const usesSandbox = baseline?.source === 'ai' && baseline?.aiSpec?.renderType === 'canvas2d'

  const formulaHtml = useMemo(
    () =>
      baseline
        ? katex.renderToString(baseline.experiment.formulaLatex, {
            throwOnError: false,
            displayMode: true,
            strict: false,
          })
        : '',
    [baseline],
  )

  // 本地运行时通道：内置预设与 scene2d 声明式实验
  useEffect(() => {
    if (!baseline || usesSandbox) return undefined
    const canvas = canvasRef.current
    if (!canvas) return undefined
    setStatus('running')
    const runtime = new CanvasRuntime({
      canvas,
      experiment: baseline.experiment,
      params: baseline.params,
      speed: 1,
      onStatusChange: setStatus,
    })
    runtimeRef.current = runtime
    runtime.start()
    return () => {
      runtime.destroy()
      runtimeRef.current = null
    }
  }, [baseline, usesSandbox])

  // 隔离沙盒通道：canvas2d AI 代码，握手协议与主通道 useAISandbox 一致
  useEffect(() => {
    if (!baseline || !usesSandbox || baseline.aiSpec?.renderType !== 'canvas2d') return undefined
    const iframe = iframeRef.current
    if (!iframe) return undefined

    let disposed = false
    let started = false
    let token = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let ping: ReturnType<typeof setInterval> | undefined

    const post = (message: Record<string, unknown>) => {
      if (disposed) return
      iframe.contentWindow?.postMessage(message, '*')
    }
    sandboxSendRef.current = (message) => post({ ...message, token })

    const start = () => {
      if (disposed || started || baseline.aiSpec?.renderType !== 'canvas2d') return
      started = true
      token += 1
      setStatus('running')
      post({
        type: 'init',
        token,
        code: baseline.aiSpec.simulationCode,
        params: baseline.params,
        speed: 1,
        playing: true,
      })
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => setStatus('error'), INIT_TIMEOUT_MS)
    }

    const handleMessage = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow) return
      const data = event.data as Record<string, unknown> | null
      if (!data || typeof data !== 'object') return
      if (data.type === 'ready') {
        start()
        return
      }
      if (data.type !== 'status' && data.type !== 'error') return
      if (data.token !== token) return
      if (timer) clearTimeout(timer)
      if (data.type === 'status' && STATUS_VALUES.includes(data.status as RuntimeStatus)) {
        setStatus(data.status as RuntimeStatus)
      } else if (data.type === 'error') {
        setStatus('error')
      }
    }

    window.addEventListener('message', handleMessage)
    post({ type: 'ping' })
    ping = setInterval(() => {
      if (!started) post({ type: 'ping' })
    }, PING_INTERVAL_MS)
    timer = setTimeout(() => setStatus('error'), INIT_TIMEOUT_MS)

    return () => {
      disposed = true
      sandboxSendRef.current = () => {}
      if (timer) clearTimeout(timer)
      if (ping) clearInterval(ping)
      window.removeEventListener('message', handleMessage)
      iframe.contentWindow?.postMessage({ type: 'destroy', token }, '*')
    }
  }, [baseline, usesSandbox])

  if (!baseline) return null

  const togglePlay = () => {
    if (status === 'error') return
    const next: RuntimeStatus = status === 'running' ? 'paused' : 'running'
    if (usesSandbox) {
      sandboxSendRef.current({ type: next === 'running' ? 'play' : 'pause' })
    } else if (next === 'running') {
      runtimeRef.current?.start()
    } else {
      runtimeRef.current?.pause()
    }
    setStatus(next)
  }

  return (
    <motion.section
      initial={{ opacity: 0, x: -14 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -14 }}
      transition={MEDIUM_TRANSITION}
      className="relative flex min-h-0 w-[36%] min-w-[220px] max-w-[540px] flex-none flex-col overflow-hidden border-r border-line bg-surface"
      aria-label="对照基线通道"
    >
      {/* 通道头：标题 + 状态 + 通道操作 */}
      <div className="flex flex-none items-center gap-2 border-b border-line bg-[linear-gradient(180deg,#fcf9f2,#f7f1e7)] px-3 py-1.5">
        <span className="flex-none rounded-[4px] border border-[rgba(79,114,146,0.4)] bg-[rgba(79,114,146,0.1)] px-1 py-px font-mono text-[8.5px] uppercase tracking-[0.1em] text-[#4F7292]">
          对照基线
        </span>
        <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-ink">
          {baseline.title}
        </span>
        <motion.button
          whileTap={TAP_BUTTON}
          type="button"
          onClick={swapBaseline}
          title="互换基线与主通道：当前主实验冻结为新基线，基线回到主通道"
          className="grid size-[22px] flex-none place-items-center rounded-md border border-line bg-surface text-ink-faint transition-colors hover:border-line-strong hover:text-ink"
          aria-label="互换基线与主通道"
        >
          <SwapIcon className="size-3" />
        </motion.button>
        <motion.button
          whileTap={TAP_BUTTON}
          type="button"
          onClick={clearBaseline}
          title="移除对照基线"
          className="grid size-[22px] flex-none place-items-center rounded-md border border-line bg-surface text-ink-faint transition-colors hover:border-rose/50 hover:text-[#a9605f]"
          aria-label="移除对照基线"
        >
          <CloseIcon className="size-3" />
        </motion.button>
      </div>

      {/* 渲染区 */}
      <div className="relative min-h-0 flex-1">
        {usesSandbox ? (
          <iframe
            ref={iframeRef}
            className="block h-full w-full border-0"
            title="对照基线隔离沙盒"
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            srcDoc={SANDBOX_HTML}
          />
        ) : (
          <canvas ref={canvasRef} className="block h-full w-full" />
        )}

        {/* 公式浮窗 */}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`compare-formula-${baseline.experiment.id}`}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={MEDIUM_TRANSITION}
            className="pointer-events-none absolute left-2.5 top-2.5 max-w-[calc(100%-20px)] rounded-lg border border-line bg-panel/85 px-2.5 pb-2 pt-1.5 backdrop-blur-md [&_.katex]:text-[0.82em] [&_.katex-display]:m-0"
          >
            <div
              className="overflow-x-auto text-ink"
              // KaTeX 输出的 HTML 由本地库生成，不包含外部输入脚本
              dangerouslySetInnerHTML={{ __html: formulaHtml }}
            />
          </motion.div>
        </AnimatePresence>

        {/* 状态角标 */}
        <div className="absolute bottom-2 left-2.5 flex items-center gap-1.5 rounded-full border border-line bg-panel/85 px-2 py-[3px] font-mono text-[9px] text-ink-dim backdrop-blur-sm">
          <span className={`size-1.5 rounded-full ${STATUS_DOT_STYLE[status]}`} />
          <span>{STATUS_LABEL[status]}</span>
        </div>
      </div>

      {/* 通道底部轻量控制：仅播放/暂停与重置提示 */}
      <div className="flex flex-none items-center justify-center gap-1.5 border-t border-line bg-[color-mix(in_srgb,var(--color-panel)_68%,transparent)] px-2 py-1">
        <motion.button
          whileTap={TAP_BUTTON}
          type="button"
          onClick={togglePlay}
          disabled={status === 'error'}
          className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-[3px] text-[10px] text-ink-dim transition-colors enabled:hover:border-line-strong enabled:hover:text-ink disabled:opacity-45"
          aria-label={status === 'running' ? '暂停基线通道' : '播放基线通道'}
        >
          {status === 'running' ? (
            <PauseIcon className="size-[10px]" />
          ) : (
            <PlayIcon className="size-[10px]" />
          )}
          {status === 'running' ? '暂停' : '播放'}
        </motion.button>
        <span className="flex items-center gap-1 font-mono text-[9px] text-ink-faint">
          <ResetIcon className="size-[10px]" />
          参数已冻结
        </span>
      </div>
    </motion.section>
  )
}
