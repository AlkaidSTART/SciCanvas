import { ExportError } from './html'

/**
 * 按需加载离线导出播放器运行时代码。
 */
export async function loadPlayerCode(): Promise<string> {
  try {
    const module = await import('virtual:scicanvas-player')
    return module.default
  } catch (error) {
    throw new ExportError(
      `导出运行时加载失败：${error instanceof Error ? error.message : String(error)}`,
    )
  }
}
