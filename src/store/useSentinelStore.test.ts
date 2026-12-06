import { beforeEach, describe, expect, it } from 'vitest'
import { useSentinelStore } from './useSentinelStore'

beforeEach(() => {
  useSentinelStore.getState().reset()
  useSentinelStore.setState({ events: [] })
})

describe('科学事件哨兵 store', () => {
  it('同 id 事件只保留一次', () => {
    const samples = [
      { t: 0, values: { energy: 1 } },
      { t: 1, values: { energy: 2 } },
      { t: 2, values: { energy: 30 } },
      { t: 3, values: { energy: 400 } },
      { t: 4, values: { energy: 9000 } },
    ]
    useSentinelStore.getState().ingestSamples(samples)
    const first = useSentinelStore.getState().events.length
    expect(first).toBeGreaterThan(0)

    useSentinelStore.getState().ingestSamples(samples)
    expect(useSentinelStore.getState().events.length).toBe(first)
  })

  it('reset 清空事件流', () => {
    useSentinelStore.setState({
      events: [
        {
          id: 'divergence:x',
          kind: 'divergence',
          metricKey: 'x',
          t: 1,
          message: 'test',
        },
      ],
    })
    useSentinelStore.getState().reset()
    expect(useSentinelStore.getState().events).toHaveLength(0)
  })

  it('空采样不产生事件', () => {
    useSentinelStore.getState().ingestSamples([])
    expect(useSentinelStore.getState().events).toHaveLength(0)
  })
})
