import { getExperimentById } from '../experiments'
import { compileScene2DExperiment } from '../runtime/scene2dRenderer'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import type { WorkspaceEntry } from '../workspace/types'
import { downloadHtmlFile } from './download'
import {
  buildStandaloneHtml,
  createExportPayload,
  ExportError,
  sanitizeExportFileName,
} from './html'
import type { ExportInput } from './html'
import { loadPlayerCode } from './playerLoader'

export interface ExportResult {
  fileName: string
  bytes: number
}

/**
 * 加载独立播放器运行时并生成、下载单文件 HTML。
 */
async function exportFromInput(
  input: ExportInput,
  titleOverride?: string,
): Promise<ExportResult> {
  const payload = createExportPayload(input)
  const trimmedTitle = titleOverride?.trim()
  if (trimmedTitle) {
    payload.title = trimmedTitle
  }

  const playerCode = await loadPlayerCode()
  const { html, bytes } = buildStandaloneHtml(payload, playerCode)
  const fileName = sanitizeExportFileName(payload.title)
  downloadHtmlFile(html, fileName)
  return { fileName, bytes }
}

/**
 * 导出当前实验为单文件 HTML。播放器运行时按需加载，
 * 任何一步失败都会抛出可读原因，且不会改动当前实验状态。
 */
export async function exportCurrentExperiment(): Promise<ExportResult> {
  const { experiment, params, speed, source, aiSpec } = useWorkbenchStore.getState()
  return exportFromInput({ experiment, params, speed, source, aiSpec }, experiment.title)
}

/**
 * 将工作区中的任意已保存作品直接导出为单文件 HTML，无需先切换画布。
 */
export async function exportWorkspaceEntry(entry: WorkspaceEntry): Promise<ExportResult> {
  if (entry.status === 'unsupported') {
    throw new ExportError('该作品记录版本不受支持，无法导出为独立 HTML')
  }

  if (entry.source === 'preset') {
    const preset = getExperimentById(entry.experimentId)
    if (!preset) {
      throw new ExportError('对应的预设实验已不存在，无法导出为独立 HTML')
    }
    return exportFromInput(
      {
        experiment: preset,
        params: entry.params,
        speed: entry.speed,
        source: 'preset',
        aiSpec: null,
      },
      entry.title,
    )
  }

  if (!entry.spec) {
    throw new ExportError('该 AI 作品缺少可导出的代码，无法生成独立 HTML')
  }

  const experiment =
    entry.spec.renderType === 'scene2d'
      ? compileScene2DExperiment(entry.spec, entry.experimentId)
      : {
          id: entry.experimentId,
          title: entry.spec.title,
          domain: entry.spec.domain,
          formulaLatex: entry.spec.formulaLatex,
          insight: entry.spec.insight,
          renderType: 'canvas2d' as const,
          controls: entry.spec.controls,
          model: {
            createState: () => ({}),
            step: () => undefined,
            draw: () => undefined,
          },
        }

  return exportFromInput(
    {
      experiment,
      params: entry.params,
      speed: entry.speed,
      source: 'ai',
      aiSpec: entry.spec,
    },
    entry.title,
  )
}
