import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { exportWorkspaceEntry } from '../export/exporter'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { useWorkspaceStore } from '../store/useWorkspaceStore'
import {
  arrangeWorkspaceLineage,
  createExperimentGroupId,
  groupWorkspaceEntries,
  resolveRecordGroupId,
} from '../workspace/records'
import type { ExperimentGroupSummary, WorkspaceEntry } from '../workspace/types'
import { deleteExperimentGroup, openDrawingWindow } from '../workspace/windowActions'
import {
  ChevronDownIcon,
  DownloadIcon,
  DuplicateIcon,
  FilterLinesIcon,
  FolderIcon,
  FolderPlusIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
} from './icons'
import { FAST_TRANSITION, TAP_BUTTON } from './motion'

interface WorkspaceSidebarTreeProps {
  onSelectWindow: () => void
}

const DEFAULT_VISIBLE_WINDOWS = 6

function formatRelativeTime(timestamp: number, now: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return ''
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000))
  if (diffSec < 60) return 'now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}分钟前`
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) return `${diffHour}小时前`
  const diffDay = Math.floor(diffHour / 24)
  if (diffDay < 30) return `${diffDay}天前`
  const diffMonth = Math.floor(diffDay / 30)
  return `${diffMonth}个月前`
}

export function WorkspaceSidebarTree({
  onSelectWindow,
}: WorkspaceSidebarTreeProps) {
  const entries = useWorkspaceStore((state) => state.entries)
  const hydrating = useWorkspaceStore((state) => state.hydrating)
  const duplicateWindow = useWorkspaceStore((state) => state.duplicateWindow)
  const deleteRecord = useWorkspaceStore((state) => state.deleteRecord)
  const renameRecord = useWorkspaceStore((state) => state.renameRecord)
  const renameGroup = useWorkspaceStore((state) => state.renameGroup)

  const currentRecordId = useWorkbenchStore((state) => state.workspaceRecordId)
  const activeGroupId = useWorkbenchStore((state) => state.activeGroupId)
  const viewMode = useWorkbenchStore((state) => state.viewMode)
  const composerTarget = useWorkbenchStore((state) => state.composerTarget)
  const openComposer = useWorkbenchStore((state) => state.openComposer)

  const [filterOpen, setFilterOpen] = useState(false)
  const [filterKind, setFilterKind] = useState<'all' | 'favorites' | 'ai' | 'preset'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [sortMenuOpen, setSortMenuOpen] = useState(false)
  const [sortBy, setSortBy] = useState<'recent' | 'name'>('recent')

  // 手动切换过展开/折叠状态的实验组；默认自动展开当前激活的实验组。
  const [toggledGroups, setToggledGroups] = useState<Record<string, boolean>>({})
  const [showAllGroups, setShowAllGroups] = useState<Record<string, boolean>>({})

  const [creatingGroup, setCreatingGroup] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null)
  const [renameGroupValue, setRenameGroupValue] = useState('')
  const [renamingWindowId, setRenamingWindowId] = useState<string | null>(null)
  const [renameWindowValue, setRenameWindowValue] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [confirmDeleteGroupId, setConfirmDeleteGroupId] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return entries.filter((entry) => {
      if (entry.status === 'unsupported') return false
      if (filterKind === 'favorites' && !entry.favorite) return false
      if (filterKind === 'ai' && entry.source !== 'ai') return false
      if (filterKind === 'preset' && entry.source !== 'preset') return false
      if (!q) return true
      return (
        entry.title.toLowerCase().includes(q) ||
        (entry.groupTitle?.toLowerCase().includes(q) ?? false) ||
        entry.domain.toLowerCase().includes(q)
      )
    })
  }, [entries, filterKind, searchQuery])

  const groups = useMemo(() => {
    const grouped = groupWorkspaceEntries(filteredEntries)
    if (sortBy === 'name') {
      return [...grouped].sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))
    }
    return grouped
  }, [filteredEntries, sortBy])

  const totalWindowCountByGroup = useMemo(() => {
    const counts = new Map<string, number>()
    for (const entry of entries) {
      if (entry.status === 'unsupported') continue
      const groupId = resolveRecordGroupId(entry)
      counts.set(groupId, (counts.get(groupId) ?? 0) + 1)
    }
    return counts
  }, [entries])

  const defaultExpandedId = activeGroupId ?? groups[0]?.groupId ?? null

  const isGroupExpanded = (groupId: string): boolean => {
    if (groupId in toggledGroups) return toggledGroups[groupId]
    if (searchQuery.trim().length > 0) return true
    return groupId === defaultExpandedId
  }

  const toggleGroup = (groupId: string) => {
    setToggledGroups((prev) => ({
      ...prev,
      [groupId]: !isGroupExpanded(groupId),
    }))
  }

  const handleOpenWindow = (entry: WorkspaceEntry) => {
    const result = openDrawingWindow(entry)
    if (result.ok) {
      onSelectWindow()
    }
  }

  const handleCreateGroup = () => {
    const trimmed = newGroupName.trim()
    const groupId = createExperimentGroupId()
    setCreatingGroup(false)
    setNewGroupName('')
    setToggledGroups((prev) => ({ ...prev, [groupId]: true }))
    openComposer({
      groupId,
      groupTitle: trimmed || null,
    })
    onSelectWindow()
  }

  const handleAddWindowInGroup = (group: ExperimentGroupSummary) => {
    setToggledGroups((prev) => ({ ...prev, [group.groupId]: true }))
    openComposer({
      groupId: group.groupId,
      groupTitle: group.title,
    })
    onSelectWindow()
  }

  const handleDuplicate = async (entry: WorkspaceEntry) => {
    const created = await duplicateWindow(entry.id)
    if (!created) return
    openDrawingWindow(created)
    onSelectWindow()
  }

  const handleDeleteWindow = async (entry: WorkspaceEntry) => {
    setConfirmDeleteGroupId(null)
    if (confirmDeleteId !== entry.id) {
      setConfirmDeleteId(entry.id)
      return
    }
    await deleteRecord(entry.id)
    setConfirmDeleteId(null)
    if (useWorkbenchStore.getState().workspaceRecordId === entry.id) {
      useWorkbenchStore.getState().setWorkspaceRecordId(null)
    }
  }

  const handleDeleteGroup = async (group: ExperimentGroupSummary) => {
    setConfirmDeleteId(null)
    if (confirmDeleteGroupId !== group.groupId) {
      setConfirmDeleteGroupId(group.groupId)
      return
    }
    await deleteExperimentGroup(group.groupId)
    setConfirmDeleteGroupId(null)
    setToggledGroups((prev) => {
      if (!(group.groupId in prev)) return prev
      const next = { ...prev }
      delete next[group.groupId]
      return next
    })
    setShowAllGroups((prev) => {
      if (!(group.groupId in prev)) return prev
      const next = { ...prev }
      delete next[group.groupId]
      return next
    })
  }

  const handleExportWindow = async (entry: WorkspaceEntry) => {
    try {
      const result = await exportWorkspaceEntry(entry)
      const sizeText =
        result.bytes < 1024
          ? `${result.bytes} B`
          : result.bytes < 1024 * 1024
            ? `${(result.bytes / 1024).toFixed(1)} KB`
            : `${(result.bytes / 1024 / 1024).toFixed(2)} MB`
      window.dispatchEvent(
        new CustomEvent('scicanvas:export-toast', {
          detail: {
            tone: 'success',
            message: `已导出 ${result.fileName}（${sizeText}），可离线双击打开。`,
          },
        }),
      )
    } catch (error) {
      window.dispatchEvent(
        new CustomEvent('scicanvas:export-toast', {
          detail: {
            tone: 'error',
            message: error instanceof Error ? error.message : '导出失败，请稍后重试',
          },
        }),
      )
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* 顶部栏：模仿 Codex 侧边栏「项目列表 v   [筛选] [新建文件夹]」 */}
      <div className="relative flex flex-none items-center justify-between gap-1 px-3 pb-1.5 pt-2.5">
        <div className="relative">
          <button
            type="button"
            onClick={() => setSortMenuOpen((current) => !current)}
            className="flex items-center gap-1 rounded-[6px] px-1 py-0.5 text-[11.5px] font-medium text-ink-faint transition-colors duration-150 hover:bg-surface-soft hover:text-ink-dim"
          >
            <span>实验列表</span>
            <ChevronDownIcon className="size-3" />
          </button>

          <AnimatePresence>
            {sortMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={FAST_TRANSITION}
                className="absolute left-0 top-[26px] z-20 flex w-[136px] flex-col gap-0.5 rounded-[8px] border border-line bg-panel p-1 shadow-[0_10px_24px_rgba(58,51,43,0.14)]"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSortBy('recent')
                    setSortMenuOpen(false)
                  }}
                  className={`rounded-[6px] px-2 py-1 text-left text-[11px] transition-colors ${
                    sortBy === 'recent'
                      ? 'bg-accent-soft font-medium text-accent-strong'
                      : 'text-ink-dim hover:bg-surface-soft'
                  }`}
                >
                  按最近更新排序
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSortBy('name')
                    setSortMenuOpen(false)
                  }}
                  className={`rounded-[6px] px-2 py-1 text-left text-[11px] transition-colors ${
                    sortBy === 'name'
                      ? 'bg-accent-soft font-medium text-accent-strong'
                      : 'text-ink-dim hover:bg-surface-soft'
                  }`}
                >
                  按实验名称排序
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="flex items-center gap-0.5">
          <motion.button
            whileTap={TAP_BUTTON}
            type="button"
            onClick={() => setFilterOpen((current) => !current)}
            aria-pressed={filterOpen}
            title="筛选或搜索实验与绘画窗口"
            className={`grid size-[26px] place-items-center rounded-[6px] transition-colors duration-150 ${
              filterOpen || filterKind !== 'all' || searchQuery
                ? 'bg-accent-soft text-accent-strong'
                : 'text-ink-faint hover:bg-surface-soft hover:text-ink-dim'
            }`}
          >
            <FilterLinesIcon className="size-3.5" />
          </motion.button>
          <motion.button
            whileTap={TAP_BUTTON}
            type="button"
            onClick={() => {
              setCreatingGroup((current) => !current)
              setNewGroupName('')
            }}
            title="新建实验项目"
            className={`grid size-[26px] place-items-center rounded-[6px] transition-colors duration-150 ${
              creatingGroup
                ? 'bg-accent-soft text-accent-strong'
                : 'text-ink-faint hover:bg-surface-soft hover:text-ink-dim'
            }`}
          >
            <FolderPlusIcon className="size-3.5" />
          </motion.button>
        </div>
      </div>

      {/* 折叠式筛选栏 */}
      <AnimatePresence>
        {filterOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={FAST_TRANSITION}
            className="flex-none overflow-hidden px-3"
          >
            <div className="mb-2 flex flex-col gap-1.5 rounded-[9px] border border-line bg-surface/80 p-2">
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="搜索实验或绘画窗口…"
                className="w-full rounded-[6px] border border-line bg-surface-soft px-2 py-1 text-[11px] text-ink placeholder:text-ink-faint focus:border-accent-line focus:outline-none"
              />
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ['all', '全部'],
                    ['favorites', '收藏'],
                    ['ai', 'AI'],
                    ['preset', '预设'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilterKind(key)}
                    className={`rounded-[5px] px-1.5 py-[2px] text-[10px] transition-colors ${
                      filterKind === key
                        ? 'bg-accent-soft font-medium text-accent-strong'
                        : 'text-ink-faint hover:bg-surface-soft hover:text-ink-dim'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 新建实验输入框 */}
      <AnimatePresence>
        {creatingGroup && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={FAST_TRANSITION}
            className="flex-none overflow-hidden px-3"
          >
            <div className="mb-2 flex flex-col gap-1.5 rounded-[9px] border border-accent-line/60 bg-surface p-2">
              <input
                type="text"
                autoFocus
                maxLength={80}
                value={newGroupName}
                onChange={(event) => setNewGroupName(event.target.value)}
                placeholder="输入新实验名称（回车创建）"
                className="w-full rounded-[6px] border border-line bg-surface-soft px-2 py-1 text-[11px] text-ink placeholder:text-ink-faint focus:border-accent-line focus:outline-none"
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void handleCreateGroup()
                  } else if (event.key === 'Escape') {
                    setCreatingGroup(false)
                  }
                }}
              />
              <div className="flex items-center justify-end gap-1">
                <button
                  type="button"
                  onClick={() => setCreatingGroup(false)}
                  className="rounded-[5px] px-2 py-0.5 text-[10px] text-ink-faint hover:bg-surface-soft hover:text-ink-dim"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => void handleCreateGroup()}
                  className="rounded-[5px] bg-accent-strong px-2 py-0.5 text-[10px] font-medium text-[#fbf7ef] hover:bg-accent"
                >
                  创建
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 折叠式实验文件夹树 */}
      <div className="workbench-scroll flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-2">
        {hydrating ? (
          <div className="px-2 py-6 text-center text-[11px] text-ink-faint">正在加载实验…</div>
        ) : groups.length === 0 ? (
          <div className="mx-1 my-3 flex flex-col items-center gap-1 rounded-[10px] border border-dashed border-line-strong/60 bg-surface/40 px-3 py-6 text-center">
            <span className="text-[11.5px] text-ink-dim">暂无匹配的实验</span>
            <span className="text-[10px] leading-[1.5] text-ink-faint">
              点击上方「新建实验」输入公式，生成绘图后将自动建文件夹归档
            </span>
          </div>
        ) : (
          groups.map((group) => {
            const expanded = isGroupExpanded(group.groupId)
            const showAll = showAllGroups[group.groupId] === true
            // 父记录后紧跟其派生子记录，形成"研究家谱"视图
            const lineageRows = arrangeWorkspaceLineage(group.windows)
            const visibleWindows = showAll
              ? lineageRows
              : lineageRows.slice(0, DEFAULT_VISIBLE_WINDOWS)
            const hasMore = lineageRows.length > DEFAULT_VISIBLE_WINDOWS && !showAll
            const renaming = renamingGroupId === group.groupId
            const confirmingGroup = confirmDeleteGroupId === group.groupId
            const totalGroupWindowCount =
              totalWindowCountByGroup.get(group.groupId) ?? group.windows.length

            const isComposerGroup =
              viewMode === 'composer' && composerTarget.groupId === group.groupId

            return (
              <div key={group.groupId} className="flex flex-col">
                {/* 实验文件夹行 */}
                {renaming ? (
                  <div className="flex h-8 items-center gap-1 px-1.5">
                    <input
                      type="text"
                      autoFocus
                      maxLength={80}
                      value={renameGroupValue}
                      onChange={(event) => setRenameGroupValue(event.target.value)}
                      className="min-w-0 flex-1 rounded-[6px] border border-accent-line bg-surface px-2 py-0.5 text-[11.5px] text-ink focus:outline-none"
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          void renameGroup(group.groupId, renameGroupValue)
                          setRenamingGroupId(null)
                        } else if (event.key === 'Escape') {
                          setRenamingGroupId(null)
                        }
                      }}
                      onBlur={() => {
                        if (renameGroupValue.trim()) {
                          void renameGroup(group.groupId, renameGroupValue)
                        }
                        setRenamingGroupId(null)
                      }}
                    />
                  </div>
                ) : (
                  <div
                    onMouseLeave={() => {
                      if (confirmingGroup) setConfirmDeleteGroupId(null)
                    }}
                    className={`group/folder relative flex h-8 items-center rounded-[8px] px-2 transition-colors duration-150 ${
                      isComposerGroup
                        ? 'bg-[#e7edf2]'
                        : 'hover:bg-surface-soft'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.groupId)}
                      className="flex h-full min-w-0 flex-1 items-center gap-2 text-left"
                      title={`${group.title}（${group.windows.length} 个绘画窗口）`}
                    >
                      <FolderIcon
                        className={`size-[14px] flex-none transition-colors duration-150 ${
                          expanded ? 'text-ink-dim' : 'text-ink-faint group-hover/folder:text-ink-dim'
                        }`}
                      />
                      <span
                        className={`min-w-0 flex-1 truncate text-[12px] leading-snug transition-colors duration-150 ${
                          expanded ? 'font-[550] text-ink' : 'font-normal text-ink-dim group-hover/folder:text-ink'
                        }`}
                      >
                        {group.title}
                      </span>
                    </button>

                    <div
                      className={`absolute inset-y-0 right-1 flex items-center gap-0.5 rounded-r-[8px] pl-5 pr-0.5 transition-opacity duration-150 ${
                        isComposerGroup
                          ? 'bg-gradient-to-l from-[#e7edf2] via-[#e7edf2]/95 to-transparent'
                          : 'bg-gradient-to-l from-surface-soft via-surface-soft/95 to-transparent'
                      } ${
                        confirmingGroup
                          ? 'pointer-events-auto opacity-100'
                          : 'pointer-events-none opacity-0 group-hover/folder:pointer-events-auto group-hover/folder:opacity-100 group-focus-within/folder:pointer-events-auto group-focus-within/folder:opacity-100'
                      }`}
                    >
                      {!confirmingGroup && (
                        <>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation()
                              setConfirmDeleteGroupId(null)
                              setRenamingGroupId(group.groupId)
                              setRenameGroupValue(group.title)
                            }}
                            title={`重命名实验「${group.title}」`}
                            className="grid size-5 flex-none place-items-center rounded-[5px] text-ink-faint transition-colors duration-150 hover:bg-ink/[0.08] hover:text-ink"
                          >
                            <PencilIcon className="size-3" />
                          </button>

                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation()
                              setConfirmDeleteGroupId(null)
                              handleAddWindowInGroup(group)
                            }}
                            title={`在「${group.title}」内新建公式实验`}
                            className="grid size-5 flex-none place-items-center rounded-[5px] text-ink-faint transition-colors duration-150 hover:bg-ink/[0.08] hover:text-ink"
                          >
                            <PlusIcon className="size-3" />
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation()
                          void handleDeleteGroup(group)
                        }}
                        title={
                          confirmingGroup
                            ? `再次点击确认删除「${group.title}」及全部 ${totalGroupWindowCount} 个实验`
                            : `删除文件夹「${group.title}」及全部 ${totalGroupWindowCount} 个实验`
                        }
                        className={`rounded-[5px] transition-colors duration-150 ${
                          confirmingGroup
                            ? 'bg-rose/[0.18] px-1.5 py-0.5 text-[9.5px] font-medium text-[#a9605f] hover:bg-rose/[0.26]'
                            : 'grid size-5 flex-none place-items-center text-ink-faint hover:bg-rose/[0.14] hover:text-[#a9605f]'
                        }`}
                      >
                        {confirmingGroup ? '确认' : <TrashIcon className="size-3" />}
                      </button>
                    </div>
                  </div>
                )}

                {/* 展开后的绘画窗口子列表 */}
                {expanded && (
                  <div className="mb-1 flex flex-col gap-0.5 pl-4">
                    {visibleWindows.map(({ entry: win, depth, isDerived }) => {
                      const active = viewMode === 'canvas' && win.id === currentRecordId
                      const confirming = confirmDeleteId === win.id
                      const renamingWin = renamingWindowId === win.id
                      if (renamingWin) {
                        return (
                          <div key={win.id} className="flex h-[30px] items-center gap-1 px-1.5">
                            <input
                              type="text"
                              autoFocus
                              maxLength={80}
                              value={renameWindowValue}
                              onChange={(event) => setRenameWindowValue(event.target.value)}
                              className="min-w-0 flex-1 rounded-[6px] border border-accent-line bg-surface px-2 py-0.5 text-[11.5px] text-ink focus:outline-none"
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  event.preventDefault()
                                  void renameRecord(win.id, renameWindowValue)
                                  setRenamingWindowId(null)
                                } else if (event.key === 'Escape') {
                                  setRenamingWindowId(null)
                                }
                              }}
                              onBlur={() => {
                                if (renameWindowValue.trim()) {
                                  void renameRecord(win.id, renameWindowValue)
                                }
                                setRenamingWindowId(null)
                              }}
                            />
                          </div>
                        )
                      }
                      return (
                        <div
                          key={win.id}
                          onMouseLeave={() => {
                            if (confirming) setConfirmDeleteId(null)
                          }}
                          className={`group/win relative flex h-[30px] items-center rounded-[8px] pr-2.5 transition-colors duration-150 ${
                            active
                              ? 'bg-[#e9e1d3] text-ink'
                              : 'text-ink-dim hover:bg-surface-soft hover:text-ink'
                          }`}
                          style={{ paddingLeft: 10 + depth * 16 }}
                        >
                          <button
                            type="button"
                            onClick={() => handleOpenWindow(win)}
                            className="flex h-full min-w-0 flex-1 items-center justify-between gap-2 text-left"
                            title={isDerived ? `派生自同组实验 · ${win.title}` : win.title}
                          >
                            {isDerived && (
                              <span className="mr-1 flex-none rounded-[3px] border border-[rgba(79,114,146,0.35)] bg-[rgba(79,114,146,0.08)] px-1 font-mono text-[8px] leading-[14px] text-[#4F7292]">
                                派生
                              </span>
                            )}
                            <span
                              className={`min-w-0 flex-1 truncate text-[12px] leading-snug ${
                                active ? 'font-[550] text-ink' : 'font-normal'
                              }`}
                            >
                              {win.title}
                            </span>
                            <span
                              className={`flex-none text-[10px] tabular-nums text-ink-faint transition-opacity duration-150 ${
                                confirming
                                  ? 'opacity-0'
                                  : 'group-hover/win:opacity-0 group-focus-within/win:opacity-0'
                              }`}
                            >
                              {formatRelativeTime(win.updatedAt, now)}
                            </span>
                          </button>

                          {/* 悬停时浮层淡入轻量操作，避免挤压标题或改变行高导致列表抖动 */}
                          <div
                            className={`absolute inset-y-0 right-1 flex items-center gap-0.5 rounded-r-[8px] pl-6 pr-0.5 transition-opacity duration-150 ${
                              active
                                ? 'bg-gradient-to-l from-[#e9e1d3] via-[#e9e1d3]/95 to-transparent'
                                : 'bg-gradient-to-l from-surface-soft via-surface-soft/95 to-transparent'
                            } ${
                              confirming
                                ? 'pointer-events-auto opacity-100'
                                : 'pointer-events-none opacity-0 group-hover/win:pointer-events-auto group-hover/win:opacity-100 group-focus-within/win:pointer-events-auto group-focus-within/win:opacity-100'
                            }`}
                          >
                            {!confirming && (
                              <>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    void handleExportWindow(win)
                                  }}
                                  title="将该作品导出为独立 HTML 文件"
                                  aria-label={`导出 ${win.title} 为 HTML`}
                                  className="grid size-5 place-items-center rounded-[5px] text-ink-faint transition-colors duration-150 hover:bg-ink/[0.08] hover:text-ink"
                                >
                                  <DownloadIcon className="size-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    setRenamingWindowId(win.id)
                                    setRenameWindowValue(win.title)
                                  }}
                                  title="重命名该绘画窗口"
                                  className="grid size-5 place-items-center rounded-[5px] text-ink-faint transition-colors duration-150 hover:bg-ink/[0.08] hover:text-ink"
                                >
                                  <PencilIcon className="size-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    void handleDuplicate(win)
                                  }}
                                  title="在同实验内复制为新绘画窗口"
                                  className="grid size-5 place-items-center rounded-[5px] text-ink-faint transition-colors duration-150 hover:bg-ink/[0.08] hover:text-ink"
                                >
                                  <DuplicateIcon className="size-3" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation()
                                void handleDeleteWindow(win)
                              }}
                              title={confirming ? '再次点击确认删除' : '删除该绘画窗口'}
                              className={`rounded-[5px] transition-colors duration-150 ${
                                confirming
                                  ? 'bg-rose/[0.18] px-1.5 py-0.5 text-[9.5px] font-medium text-[#a9605f] hover:bg-rose/[0.26]'
                                  : 'grid size-5 place-items-center text-ink-faint hover:bg-rose/[0.14] hover:text-[#a9605f]'
                              }`}
                            >
                              {confirming ? '确认' : <TrashIcon className="size-3" />}
                            </button>
                          </div>
                        </div>
                      )
                    })}

                    {hasMore && (
                      <button
                        type="button"
                        onClick={() =>
                          setShowAllGroups((prev) => ({ ...prev, [group.groupId]: true }))
                        }
                        className="w-fit rounded-[6px] px-2.5 py-1 text-left text-[11px] text-ink-faint transition-colors hover:text-ink-dim"
                      >
                        显示全部 ({group.windows.length})
                      </button>
                    )}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* 底部统计 */}
      <div className="flex flex-none items-center justify-between border-t border-line/70 px-3 py-1.5 text-[10px] text-ink-faint">
        <span>{groups.length} 个实验 · {filteredEntries.length} 窗口</span>
      </div>
    </div>
  )
}
