import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_EXPERIMENT_ID, EXPERIMENTS } from '../experiments'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { useWorkspaceStore } from '../store/useWorkspaceStore'
import type { WorkspaceEntry, WorkspaceRecord } from './types'
import { deleteExperimentGroup, openDrawingWindow } from './windowActions'

const storage = vi.hoisted(() => ({
  listRecords: vi.fn(),
  saveRecord: vi.fn(),
  deleteRecord: vi.fn(),
  getModelConfig: vi.fn(),
  saveModelConfig: vi.fn(),
  clearModelConfig: vi.fn(),
}))

vi.mock('./db', () => ({
  workspaceStorage: storage,
  toWorkspaceStorageError: (error: unknown) => error,
}))

function createEntry(overrides: Partial<WorkspaceEntry> = {}): WorkspaceEntry {
  const base: WorkspaceRecord = {
    id: 'win-1',
    groupId: 'exp-1',
    groupTitle: '振动实验',
    title: '窗口 1',
    domain: 'Physics / Mechanics',
    source: 'preset',
    experimentId: DEFAULT_EXPERIMENT_ID,
    schemaVersion: 1,
    codeVersion: 0,
    spec: null,
    params: { damping: 0.2 },
    speed: 1,
    favorite: false,
    createdAt: 1000,
    updatedAt: 1000,
  }
  return { ...base, ...overrides, status: overrides.status ?? 'ok' }
}

beforeEach(() => {
  vi.clearAllMocks()
  storage.deleteRecord.mockResolvedValue(undefined)
  useWorkspaceStore.setState({
    hydrated: true,
    hydrating: false,
    entries: [],
    openWindowIds: [],
    modelConfig: null,
    storageError: null,
    saving: false,
    lastSavedAt: null,
    feedback: null,
  })
  useWorkbenchStore.getState().resetToDefault()
  useWorkbenchStore.getState().openComposer()
})

describe('deleteExperimentGroup', () => {
  it('删除整个文件夹内全部实验并在有其他已打开标签时自动切换', async () => {
    const win1 = createEntry({ id: 'win-1', groupId: 'exp-1', groupTitle: '文件夹 A', title: '实验 1' })
    const win2 = createEntry({ id: 'win-2', groupId: 'exp-1', groupTitle: '文件夹 A', title: '实验 2' })
    const other = createEntry({
      id: 'win-3',
      groupId: 'exp-2',
      groupTitle: '文件夹 B',
      title: '傅里叶',
      experimentId: EXPERIMENTS[3].id,
    })

    useWorkspaceStore.setState({
      entries: [win1, win2, other],
      openWindowIds: ['win-3', 'win-1', 'win-2'],
    })
    expect(openDrawingWindow(win1)).toEqual({ ok: true })

    await deleteExperimentGroup('exp-1')

    expect(storage.deleteRecord).toHaveBeenCalledTimes(2)
    expect(storage.deleteRecord).toHaveBeenCalledWith('win-1')
    expect(storage.deleteRecord).toHaveBeenCalledWith('win-2')
    expect(useWorkspaceStore.getState().entries.map((item) => item.id)).toEqual(['win-3'])
    expect(useWorkspaceStore.getState().openWindowIds).toEqual(['win-3'])
    expect(useWorkbenchStore.getState().workspaceRecordId).toBe('win-3')
    expect(useWorkbenchStore.getState().activeGroupId).toBe('exp-2')
    expect(useWorkbenchStore.getState().viewMode).toBe('canvas')
  })

  it('删除当前正在查看的唯一文件夹时清空激活状态并回到公式创建页', async () => {
    const win1 = createEntry({ id: 'win-1', groupId: 'exp-1', groupTitle: '文件夹 A', title: '实验 1' })
    const win2 = createEntry({ id: 'win-2', groupId: 'exp-1', groupTitle: '文件夹 A', title: '实验 2' })

    useWorkspaceStore.setState({
      entries: [win1, win2],
      openWindowIds: ['win-1', 'win-2'],
    })
    expect(openDrawingWindow(win2)).toEqual({ ok: true })

    await deleteExperimentGroup('exp-1')

    expect(useWorkspaceStore.getState().entries).toHaveLength(0)
    expect(useWorkspaceStore.getState().openWindowIds).toEqual([])
    expect(useWorkbenchStore.getState().workspaceRecordId).toBeNull()
    expect(useWorkbenchStore.getState().activeGroupId).toBeNull()
    expect(useWorkbenchStore.getState().viewMode).toBe('composer')
  })

  it('创建页归档目标指向被删除文件夹时会重置归档目标', async () => {
    const win1 = createEntry({ id: 'win-1', groupId: 'exp-1', groupTitle: '文件夹 A' })
    useWorkspaceStore.setState({
      entries: [win1],
      openWindowIds: [],
    })
    useWorkbenchStore.getState().openComposer({ groupId: 'exp-1', groupTitle: '文件夹 A' })

    await deleteExperimentGroup('exp-1')

    expect(useWorkbenchStore.getState().viewMode).toBe('composer')
    expect(useWorkbenchStore.getState().composerTarget).toEqual({
      groupId: null,
      groupTitle: null,
    })
  })
})
