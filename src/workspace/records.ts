import { validateGeneratedSpec } from '../ai/schema'
import type { GeneratedExperimentSpec } from '../ai/schema'
import type { ParamValues } from '../types/experiment'
import { WORKSPACE_SCHEMA_VERSION } from './types'
import type {
  ExperimentGroupSummary,
  WorkspaceEntry,
  WorkspaceRecord,
  WorkspaceSource,
} from './types'

const MAX_RECORD_TITLE_LENGTH = 80
const FALLBACK_RECORD_TITLE = '未命名实验'

type RawRecord = Record<string, unknown>
type Migration = (raw: RawRecord, now: number) => RawRecord

/**
 * 记录结构迁移表：键为旧版本号，返回新版本原始对象。
 * 未登记的旧版本与更高版本一律标记为 unsupported，保留原始数据供导出。
 */
const MIGRATIONS = new Map<number, Migration>([
  [
    0,
    (raw, now) => {
      const updatedAt = readFiniteNumber(raw.updatedAt) ?? readFiniteNumber(raw.savedAt) ?? now
      return {
        ...raw,
        schemaVersion: WORKSPACE_SCHEMA_VERSION,
        title:
          typeof raw.title === 'string'
            ? raw.title
            : typeof raw.name === 'string'
              ? raw.name
              : '',
        domain: typeof raw.domain === 'string' ? raw.domain : '未分类',
        source: raw.source === 'ai' ? 'ai' : 'preset',
        experimentId:
          typeof raw.experimentId === 'string'
            ? raw.experimentId
            : typeof raw.experiment === 'string'
              ? raw.experiment
              : '',
        params: raw.params ?? {},
        speed: raw.speed ?? 1,
        favorite: false,
        createdAt: readFiniteNumber(raw.createdAt) ?? updatedAt,
        updatedAt,
      }
    },
  ],
])

function isRecord(value: unknown): value is RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  return text.length > 0 ? text : null
}

/** 清洗用户输入标题：去掉控制字符、压缩空白并限制长度。 */
export function sanitizeRecordTitle(value: string, fallback = FALLBACK_RECORD_TITLE): string {
  const normalized = value
    .normalize('NFC')
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!normalized) return fallback
  return normalized.slice(0, MAX_RECORD_TITLE_LENGTH)
}

export function createWorkspaceRecordId(): string {
  const cryptoObject = globalThis.crypto
  if (cryptoObject && typeof cryptoObject.randomUUID === 'function') {
    return cryptoObject.randomUUID()
  }
  return `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function createExperimentGroupId(): string {
  const cryptoObject = globalThis.crypto
  if (cryptoObject && typeof cryptoObject.randomUUID === 'function') {
    return `exp-${cryptoObject.randomUUID()}`
  }
  return `exp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function resolveRecordGroupId(
  record: Pick<WorkspaceRecord, 'id' | 'source' | 'experimentId' | 'groupId'>,
): string {
  const explicit = readNonEmptyString(record.groupId)
  if (explicit) return explicit
  if (record.source === 'preset') return `preset:${record.experimentId}`
  return `exp:${record.id}`
}

export function resolveRecordGroupTitle(
  record: Pick<WorkspaceRecord, 'title' | 'groupTitle'>,
): string {
  const explicit = readNonEmptyString(record.groupTitle)
  return explicit ?? record.title
}

/** 只接受原始值参数，避免把任意对象带入存储或运行时。 */
function readParams(value: unknown): ParamValues {
  const params: ParamValues = {}
  if (!isRecord(value)) return params
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === 'string') params[key] = raw
    else if (typeof raw === 'boolean') params[key] = raw
    else if (typeof raw === 'number' && Number.isFinite(raw)) params[key] = raw
  }
  return params
}

export interface BuildWorkspaceRecordInput {
  id: string
  existing: WorkspaceRecord | null
  groupId?: string | null
  groupTitle?: string | null
  sessionId?: string | null
  /** 派生来源记录 ID；仅在新记录时生效，已有记录保持原谱系。 */
  parentId?: string | null
  source: WorkspaceSource
  experimentId: string
  title: string
  domain: string
  spec: GeneratedExperimentSpec | null
  params: ParamValues
  speed: number
  now?: number
}

function specContentSignature(spec: GeneratedExperimentSpec | null | undefined): string | null {
  if (!spec) return null
  return spec.renderType === 'scene2d'
    ? `scene2d:${JSON.stringify(spec.scene)}`
    : `canvas2d:${spec.simulationCode}`
}

/**
 * 组装一条可写入的记录：保留用户重命名与收藏状态，
 * 只有 AI 代码或声明式场景真正变化时才递增版本。
 */
export function buildWorkspaceRecord(input: BuildWorkspaceRecordInput): WorkspaceRecord {
  const now = input.now ?? Date.now()
  const existing = input.existing
  const spec = input.source === 'ai' ? input.spec : null
  const codeChanged =
    input.source === 'ai' &&
    spec !== null &&
    specContentSignature(spec) !== specContentSignature(existing?.spec)

  let codeVersion = 0
  if (input.source === 'ai') {
    codeVersion = existing ? (codeChanged ? existing.codeVersion + 1 : existing.codeVersion) : 1
  }

  const title = existing?.title ?? sanitizeRecordTitle(input.title)
  const resolvedGroupId =
    readNonEmptyString(input.groupId) ??
    readNonEmptyString(existing?.groupId) ??
    (input.source === 'preset' ? `preset:${readNonEmptyString(input.experimentId) ?? 'unknown'}` : `exp:${input.id}`)
  const resolvedGroupTitle =
    readNonEmptyString(input.groupTitle) ??
    readNonEmptyString(existing?.groupTitle) ??
    title
  const resolvedSessionId =
    input.sessionId !== undefined ? input.sessionId : (existing?.sessionId ?? null)
  const resolvedParentId = existing
    ? (readNonEmptyString(existing.parentId) ?? undefined)
    : (readNonEmptyString(input.parentId ?? null) ?? undefined)

  return {
    id: input.id,
    groupId: resolvedGroupId,
    groupTitle: sanitizeRecordTitle(resolvedGroupTitle, title),
    ...(resolvedSessionId !== null ? { sessionId: resolvedSessionId } : {}),
    ...(resolvedParentId ? { parentId: resolvedParentId } : {}),
    title,
    domain: readNonEmptyString(input.domain) ?? '未分类',
    source: input.source,
    experimentId: readNonEmptyString(input.experimentId) ?? 'unknown',
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    codeVersion,
    spec,
    params: { ...input.params },
    speed: Number.isFinite(input.speed) && input.speed > 0 ? input.speed : 1,
    favorite: existing?.favorite ?? false,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  }
}

/** 列表处理只依赖记录本身，不携带状态字段。 */
export function toWorkspaceRecord(entry: WorkspaceEntry): WorkspaceRecord {
  const groupId = readNonEmptyString(entry.groupId)
  const groupTitle = readNonEmptyString(entry.groupTitle)
  const parentId = readNonEmptyString(entry.parentId)
  return {
    id: entry.id,
    ...(groupId ? { groupId } : {}),
    ...(groupTitle ? { groupTitle } : {}),
    ...(entry.sessionId !== undefined ? { sessionId: entry.sessionId } : {}),
    ...(parentId ? { parentId } : {}),
    title: entry.title,
    domain: entry.domain,
    source: entry.source,
    experimentId: entry.experimentId,
    schemaVersion: entry.schemaVersion,
    codeVersion: entry.codeVersion,
    spec: entry.spec,
    params: { ...entry.params },
    speed: entry.speed,
    favorite: entry.favorite,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  }
}

function readSchemaVersion(raw: RawRecord): number {
  const version = raw.schemaVersion
  return typeof version === 'number' && Number.isInteger(version) && version >= 0 ? version : 0
}

function coerceRecord(raw: RawRecord, now: number): WorkspaceRecord | null {
  const id = readNonEmptyString(raw.id)
  const title = readNonEmptyString(raw.title)
  const domain = readNonEmptyString(raw.domain)
  const experimentId = readNonEmptyString(raw.experimentId)
  const source: WorkspaceSource | null =
    raw.source === 'ai' ? 'ai' : raw.source === 'preset' ? 'preset' : null
  if (!id || !title || !domain || !experimentId || !source) return null

  const updatedAt = readFiniteNumber(raw.updatedAt) ?? now
  const groupId = readNonEmptyString(raw.groupId)
  const groupTitle = readNonEmptyString(raw.groupTitle)
  const sessionId = readNonEmptyString(raw.sessionId)
  const parentId = readNonEmptyString(raw.parentId)
  return {
    id,
    ...(groupId ? { groupId } : {}),
    ...(groupTitle ? { groupTitle } : {}),
    ...(sessionId ? { sessionId } : {}),
    ...(parentId ? { parentId } : {}),
    title,
    domain,
    source,
    experimentId,
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    codeVersion: Number.isInteger(raw.codeVersion) && (raw.codeVersion as number) >= 0
      ? (raw.codeVersion as number)
      : 0,
    spec: source === 'ai' && isRecord(raw.spec)
      ? (raw.spec as unknown as GeneratedExperimentSpec)
      : null,
    params: readParams(raw.params),
    speed: readFiniteNumber(raw.speed) ?? 1,
    favorite: raw.favorite === true,
    createdAt: readFiniteNumber(raw.createdAt) ?? updatedAt,
    updatedAt,
  }
}

function unsupportedEntry(
  raw: RawRecord,
  version: number,
  now: number,
  issue: string,
): WorkspaceEntry {
  const updatedAt = readFiniteNumber(raw.updatedAt) ?? readFiniteNumber(raw.savedAt) ?? now
  return {
    id: readNonEmptyString(raw.id) ?? createWorkspaceRecordId(),
    title:
      readNonEmptyString(raw.title) ?? readNonEmptyString(raw.name) ?? FALLBACK_RECORD_TITLE,
    domain: readNonEmptyString(raw.domain) ?? '未分类',
    source: raw.source === 'ai' ? 'ai' : 'preset',
    experimentId:
      readNonEmptyString(raw.experimentId) ?? readNonEmptyString(raw.experiment) ?? 'unknown',
    schemaVersion: version,
    codeVersion: Number.isInteger(raw.codeVersion) ? (raw.codeVersion as number) : 0,
    spec: null,
    params: readParams(raw.params),
    speed: readFiniteNumber(raw.speed) ?? 1,
    favorite: raw.favorite === true,
    createdAt: readFiniteNumber(raw.createdAt) ?? updatedAt,
    updatedAt,
    status: 'unsupported',
    issue,
    raw,
  }
}

/**
 * 读取时的兼容性处理：旧版本走迁移，新版本与损坏记录保持只读。
 * 返回 null 仅表示缺少 ID、无法定位的脏数据。
 */
export function normalizeStoredRecord(
  input: unknown,
  now = Date.now(),
): WorkspaceEntry | null {
  if (!isRecord(input)) return null
  if (!readNonEmptyString(input.id)) return null

  const version = readSchemaVersion(input)
  if (version > WORKSPACE_SCHEMA_VERSION) {
    return unsupportedEntry(
      input,
      version,
      now,
      `该记录由更新版本（v${version}）创建，当前仅支持 v${WORKSPACE_SCHEMA_VERSION}；已保留原始数据，可导出备份后删除。`,
    )
  }

  let raw = input
  let status: WorkspaceEntry['status'] = 'ok'
  if (version < WORKSPACE_SCHEMA_VERSION) {
    const migrate = MIGRATIONS.get(version)
    if (!migrate) {
      return unsupportedEntry(
        input,
        version,
        now,
        `暂不支持从 v${version} 升级该记录；已保留原始数据，可导出备份后删除。`,
      )
    }
    raw = migrate(input, now)
    status = 'migrated'
  }

  const record = coerceRecord(raw, now)
  if (!record) {
    return unsupportedEntry(raw, version, now, '记录字段不完整，已保留原始数据，可导出备份后删除。')
  }

  if (record.source === 'ai') {
    if (!record.spec) {
      return unsupportedEntry(raw, version, now, '该 AI 记录缺少代码版本，无法恢复运行。')
    }
    const validation = validateGeneratedSpec(record.spec)
    if (!validation.ok) {
      return unsupportedEntry(
        raw,
        version,
        now,
        `代码版本未通过校验：${validation.issues[0] ?? '未知问题'}。`,
      )
    }
    record.spec = validation.spec
  }

  return { ...record, status, raw: input }
}

/** 收藏优先，其余按最近更新排序。 */
export function sortWorkspaceEntries(entries: WorkspaceEntry[]): WorkspaceEntry[] {
  return [...entries].sort((a, b) => {
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1
    return b.updatedAt - a.updatedAt
  })
}

export interface WorkspaceLineageRow {
  entry: WorkspaceEntry
  /** 谱系深度：根记录为 0，派生记录为父深度 + 1。 */
  depth: number
  isDerived: boolean
}

/**
 * 把一组同组窗口按派生谱系排列：父记录后紧跟其派生子记录（按更新时间），
 * 孤儿派生记录（父已删除）视为根。根之间保持原排序。
 * 用于侧栏树展示"研究家谱"，让实验的演化脉络一眼可见。
 */
export function arrangeWorkspaceLineage(entries: WorkspaceEntry[]): WorkspaceLineageRow[] {
  const sorted = sortWorkspaceEntries(entries)
  const byId = new Map(sorted.map((entry) => [entry.id, entry]))
  const childrenOf = new Map<string, WorkspaceEntry[]>()
  const roots: WorkspaceEntry[] = []

  for (const entry of sorted) {
    const parentId = readNonEmptyString(entry.parentId)
    const parent = parentId ? byId.get(parentId) : undefined
    if (parent && parent !== entry) {
      const list = childrenOf.get(parent.id)
      if (list) list.push(entry)
      else childrenOf.set(parent.id, [entry])
    } else {
      roots.push(entry)
    }
  }

  const rows: WorkspaceLineageRow[] = []
  const visited = new Set<string>()
  const walk = (entry: WorkspaceEntry, depth: number) => {
    if (visited.has(entry.id)) return
    visited.add(entry.id)
    rows.push({ entry, depth, isDerived: depth > 0 })
    for (const child of sortWorkspaceEntries(childrenOf.get(entry.id) ?? [])) {
      walk(child, depth + 1)
    }
  }
  for (const root of roots) walk(root, 0)
  // 循环派生（互相引用）没有根可走：按原排序兜底输出为根，保证不丢记录。
  for (const entry of sorted) {
    if (!visited.has(entry.id)) walk(entry, 0)
  }
  return rows
}

/** 将绘画窗口记录按所属实验组聚合，用于 Codex/Claude 风格的工作区统一管理。 */
export function groupWorkspaceEntries(entries: WorkspaceEntry[]): ExperimentGroupSummary[] {
  const groups = new Map<string, ExperimentGroupSummary>()

  for (const entry of entries) {
    const groupId = resolveRecordGroupId(entry)
    const groupTitle = resolveRecordGroupTitle(entry)
    const existing = groups.get(groupId)
    if (!existing) {
      groups.set(groupId, {
        groupId,
        title: groupTitle,
        domain: entry.domain,
        windows: [entry],
        updatedAt: entry.updatedAt,
        favoriteCount: entry.favorite ? 1 : 0,
      })
    } else {
      existing.windows.push(entry)
      if (entry.updatedAt > existing.updatedAt) {
        existing.updatedAt = entry.updatedAt
        existing.domain = entry.domain
      }
      if (entry.groupTitle && entry.groupTitle.trim()) {
        existing.title = entry.groupTitle.trim()
      }
      if (entry.favorite) existing.favoriteCount += 1
    }
  }

  const result = Array.from(groups.values())
  for (const group of result) {
    group.windows = sortWorkspaceEntries(group.windows)
  }
  return result.sort((a, b) => b.updatedAt - a.updatedAt)
}
