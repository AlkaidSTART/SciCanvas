import { describe, expect, it } from 'vitest'
import { detectSentinelEvents } from './sentinel'

function series(points: Array<[number, number]>): { t: number; values: Record<string, number> }[] {
  return points.map(([t, v]) => ({ t, values: { v } }))
}

describe('detectSentinelEvents', () => {
  it('空采样不产生事件', () => {
    expect(detectSentinelEvents([])).toEqual([])
  })

  it('检测发散式增长', () => {
    const events = detectSentinelEvents(
      series([
        [0, 1],
        [1, 2],
        [2, 10],
        [3, 80],
        [4, 900],
      ]),
    )
    const divergence = events.find((event) => event.id === 'divergence:v')
    expect(divergence).not.toBeNull()
    expect(divergence?.message).toContain('发散')
  })

  it('跳到新平台不算发散，但算跃变', () => {
    const events = detectSentinelEvents(
      series([
        [0, 1],
        [1, 1.2],
        [2, 0.9],
        [3, 40],
        [4, 39.5],
        [5, 40.2],
        [6, 39.8],
      ]),
    )
    expect(events.find((event) => event.id === 'divergence:v')).toBeUndefined()
    const surge = events.find((event) => event.id === 'surge:v')
    expect(surge).not.toBeNull()
    expect(surge?.message).toContain('跃变')
  })

  it('检测持续振荡', () => {
    const points: Array<[number, number]> = []
    for (let i = 0; i < 16; i += 1) {
      points.push([i, i % 2 === 0 ? 5 + i * 0.05 : -5 - i * 0.05])
    }
    const events = detectSentinelEvents(series(points))
    const oscillation = events.find((event) => event.id === 'oscillation:v')
    expect(oscillation).not.toBeNull()
    expect(oscillation?.message).toContain('振荡')
  })

  it('衰减振荡不误报为持续振荡', () => {
    const points: Array<[number, number]> = []
    for (let i = 0; i < 16; i += 1) {
      const amp = 8 * Math.pow(0.72, i)
      points.push([i, i % 2 === 0 ? amp : -amp])
    }
    const events = detectSentinelEvents(series(points))
    expect(events.find((event) => event.id === 'oscillation:v')).toBeUndefined()
  })

  it('检测到达稳态', () => {
    const points: Array<[number, number]> = []
    for (let i = 0; i < 14; i += 1) {
      points.push([i, i < 8 ? 1 + i * 2 : 16 + (i % 2 === 0 ? 0.004 : -0.004)])
    }
    const events = detectSentinelEvents(series(points))
    const steady = events.find((event) => event.id === 'steady-state:v')
    expect(steady).not.toBeNull()
    expect(steady?.message).toContain('稳态')
  })

  it('一开始就是常数的序列不报稳态', () => {
    const points: Array<[number, number]> = Array.from({ length: 14 }, (_, i) => [i, 3])
    const events = detectSentinelEvents(series(points))
    expect(events.find((event) => event.id === 'steady-state:v')).toBeUndefined()
  })

  it('多指标各自独立检测', () => {
    const samples = [
      { t: 0, values: { energy: 1, loss: 5 } },
      { t: 1, values: { energy: 3, loss: 5 } },
      { t: 2, values: { energy: 30, loss: 5 } },
      { t: 3, values: { energy: 400, loss: 5 } },
      { t: 4, values: { energy: 6000, loss: 5 } },
    ]
    const events = detectSentinelEvents(samples)
    expect(events.find((event) => event.id === 'divergence:energy')).not.toBeNull()
    expect(events.find((event) => event.id.includes('loss'))).toBeUndefined()
  })
})
