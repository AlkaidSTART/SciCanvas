import { useEffect } from 'react'
import { useSentinelStore } from '../store/useSentinelStore'
import { useWorkbenchStore } from '../store/useWorkbenchStore'

/**
 * 科学事件哨兵的运行时挂载点：
 * 订阅全局遥测流持续检测；实验切换、重载或边界态重置时清空事件流，
 * 保证事件始终属于当前这轮运行。
 */
export function useSentinel(): void {
  const experimentId = useWorkbenchStore((state) => state.experiment.id)
  const reloadKey = useWorkbenchStore((state) => state.reloadKey)
  const restartKey = useWorkbenchStore((state) => state.restartKey)
  const telemetry = useWorkbenchStore((state) => state.telemetry)
  const ingestSamples = useSentinelStore((state) => state.ingestSamples)
  const reset = useSentinelStore((state) => state.reset)

  useEffect(() => {
    reset()
  }, [experimentId, reloadKey, restartKey, reset])

  useEffect(() => {
    ingestSamples(telemetry)
  }, [telemetry, ingestSamples])
}
