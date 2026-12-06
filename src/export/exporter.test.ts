import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_EXPERIMENT } from '../experiments'
import { createDefaultParams } from '../runtime/params'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import type { WorkspaceEntry } from '../workspace/types'
import * as downloadModule from './download'
import { exportCurrentExperiment, exportWorkspaceEntry } from './exporter'
import { ExportError } from './html'

vi.mock('./playerLoader', () => ({
  loadPlayerCode: vi.fn(async () => 'window.__SCICANVAS_PLAYER_LOADED__ = true;'),
}))

afterEach(() => {
  vi.restoreAllMocks()
})

describe('exporter', () => {
  it('exportCurrentExperiment exports current workbench experiment as a single HTML file', async () => {
    const downloadSpy = vi
      .spyOn(downloadModule, 'downloadHtmlFile')
      .mockImplementation(() => undefined)

    useWorkbenchStore.setState({
      experiment: DEFAULT_EXPERIMENT,
      params: createDefaultParams(DEFAULT_EXPERIMENT),
      speed: 1,
      source: 'preset',
      aiSpec: null,
    })

    const result = await exportCurrentExperiment()

    expect(result.fileName).toBe(`${DEFAULT_EXPERIMENT.title}.html`)
    expect(result.bytes).toBeGreaterThan(0)
    expect(downloadSpy).toHaveBeenCalledTimes(1)
    const [html, fileName] = downloadSpy.mock.calls[0]
    expect(fileName).toBe(`${DEFAULT_EXPERIMENT.title}.html`)
    expect(html).toContain('window.__SCICANVAS_EXPORT__ = ')
    expect(html).toContain('window.__SCICANVAS_PLAYER_LOADED__ = true;')
  })

  it('exportWorkspaceEntry exports a saved preset work using its custom title', async () => {
    const downloadSpy = vi
      .spyOn(downloadModule, 'downloadHtmlFile')
      .mockImplementation(() => undefined)

    const entry: WorkspaceEntry = {
      id: 'win-1',
      title: '我的阻尼振子作品',
      domain: '物理',
      groupId: 'grp-1',
      groupTitle: '物理实验',
      source: 'preset',
      experimentId: DEFAULT_EXPERIMENT.id,
      params: createDefaultParams(DEFAULT_EXPERIMENT),
      speed: 2,
      spec: null,
      codeVersion: 1,
      schemaVersion: 2,
      status: 'ok',
      favorite: false,
      createdAt: 1,
      updatedAt: 2,
    }

    const result = await exportWorkspaceEntry(entry)

    expect(result.fileName).toBe('我的阻尼振子作品.html')
    expect(downloadSpy).toHaveBeenCalledTimes(1)
    const [html] = downloadSpy.mock.calls[0]
    expect(html).toContain('<title>我的阻尼振子作品 · SciCanvas</title>')
    expect(html).toContain('"speed":2')
  })

  it('exportWorkspaceEntry exports a saved AI scene2d work', async () => {
    const downloadSpy = vi
      .spyOn(downloadModule, 'downloadHtmlFile')
      .mockImplementation(() => undefined)

    const entry: WorkspaceEntry = {
      id: 'win-ai',
      title: '简谐波动演示',
      domain: '物理',
      groupId: 'grp-2',
      groupTitle: '波动光学',
      source: 'ai',
      experimentId: 'ai-wave',
      params: { A: 1.5 },
      speed: 1,
      spec: {
        renderType: 'scene2d',
        title: '简谐波动演示',
        domain: '物理',
        formulaLatex: 'y = A\\sin(x)',
        insight: '正弦波演示',
        controls: [
          {
            type: 'slider',
            key: 'A',
            label: '振幅',
            min: 0.5,
            max: 3,
            step: 0.1,
            default: 1.5,
          },
        ],
        scene: {
          coordinate: {
            xDomain: [-5, 5],
            yDomain: [-4, 4],
          },
          elements: [
            {
              id: 'wave',
              type: 'curve',
              mode: 'explicit',
              y: 'A * sin(x)',
              stroke: 'blue',
            },
          ],
        },
      },
      codeVersion: 1,
      schemaVersion: 2,
      status: 'ok',
      favorite: false,
      createdAt: 1,
      updatedAt: 2,
    }

    const result = await exportWorkspaceEntry(entry)

    expect(result.fileName).toBe('简谐波动演示.html')
    expect(downloadSpy).toHaveBeenCalledTimes(1)
    const [html] = downloadSpy.mock.calls[0]
    expect(html).toContain('"kind":"ai"')
  })

  it('exportWorkspaceEntry rejects unsupported or missing preset entries', async () => {
    const unsupported: WorkspaceEntry = {
      id: 'win-bad',
      title: '旧版本',
      domain: '物理',
      groupId: 'grp-1',
      groupTitle: '旧版本',
      source: 'preset',
      experimentId: DEFAULT_EXPERIMENT.id,
      params: {},
      speed: 1,
      spec: null,
      codeVersion: 1,
      schemaVersion: 1,
      status: 'unsupported',
      favorite: false,
      createdAt: 1,
      updatedAt: 2,
    }

    await expect(exportWorkspaceEntry(unsupported)).rejects.toThrowError(ExportError)

    const missingPreset: WorkspaceEntry = {
      ...unsupported,
      status: 'ok',
      schemaVersion: 2,
      experimentId: 'non-existent-id',
    }

    await expect(exportWorkspaceEntry(missingPreset)).rejects.toThrowError(/不存在/)
  })
})
