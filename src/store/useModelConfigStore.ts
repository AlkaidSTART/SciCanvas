import { create } from 'zustand'
import { llmEndpointClient } from '../models/client'
import type { LlmEndpointStorageClient } from '../models/client'
import type { LlmEndpointConfig, UpsertLlmEndpointInput } from '../models/types'

let activeClient: LlmEndpointStorageClient = llmEndpointClient

const PREFERRED_ENDPOINT_STORAGE_KEY = 'scicanavas.preferredEndpointId'

function readPreferredEndpointId(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(PREFERRED_ENDPOINT_STORAGE_KEY)
  } catch {
    return null
  }
}

function writePreferredEndpointId(id: string | null): void {
  if (typeof window === 'undefined') return
  try {
    if (id) window.localStorage.setItem(PREFERRED_ENDPOINT_STORAGE_KEY, id)
    else window.localStorage.removeItem(PREFERRED_ENDPOINT_STORAGE_KEY)
  } catch {
    // localStorage 不可用（隐私模式等）时静默降级为会话内选择
  }
}

export interface RequestEndpointChoice {
  /** 本次生成请求应携带的端点 ID；null 表示跟随模型配置页的当前启用端点。 */
  endpointId: string | null
  /** 用于在输入框徽章上展示的端点；null 表示尚未配置任何可用模型。 */
  endpoint: LlmEndpointConfig | null
}

/**
 * 解析生成请求应使用的端点：
 * 用户在输入框选择的偏好模型（须已配置 Key）优先，否则跟随当前启用端点。
 */
export function resolveRequestEndpoint(
  preferredId: string | null,
  endpoints: LlmEndpointConfig[],
): RequestEndpointChoice {
  const usable = endpoints.filter((item) => item.apiKey.trim().length > 0)
  if (preferredId) {
    const preferred = usable.find((item) => item.id === preferredId)
    if (preferred) return { endpointId: preferred.id, endpoint: preferred }
  }
  const active = usable.find((item) => item.isActive) ?? usable[0] ?? null
  return { endpointId: null, endpoint: active }
}

/** 测试辅助：注入自定义客户端。 */
export function setLlmEndpointClientForTests(client: LlmEndpointStorageClient | null): void {
  activeClient = client ?? llmEndpointClient
}

interface ModelConfigState {
  endpoints: LlmEndpointConfig[]
  dbPath: string | null
  loading: boolean
  saving: boolean
  loaded: boolean
  error: string | null
  /** 用户在输入框下拉里选择的请求模型；null 表示跟随启用端点。 */
  preferredEndpointId: string | null
  loadEndpoints: () => Promise<void>
  saveEndpoint: (input: UpsertLlmEndpointInput) => Promise<LlmEndpointConfig | null>
  activateEndpoint: (id: string) => Promise<LlmEndpointConfig | null>
  deleteEndpoint: (id: string) => Promise<boolean>
  setPreferredEndpoint: (id: string | null) => void
  clearError: () => void
}

function mergeEndpointList(
  list: LlmEndpointConfig[],
  saved: LlmEndpointConfig,
): LlmEndpointConfig[] {
  const exists = list.some((item) => item.id === saved.id)
  const next = exists
    ? list.map((item) =>
        item.id === saved.id
          ? saved
          : saved.isActive
            ? { ...item, isActive: false }
            : item,
      )
    : [
        ...list.map((item) => (saved.isActive ? { ...item, isActive: false } : item)),
        saved,
      ]
  return next.sort((a, b) => {
    if (a.isPreset !== b.isPreset) return a.isPreset ? -1 : 1
    if (a.isPreset && b.isPreset) return a.createdAt - b.createdAt
    return b.updatedAt - a.updatedAt
  })
}

export const useModelConfigStore = create<ModelConfigState>((set) => ({
  endpoints: [],
  dbPath: null,
  loading: false,
  saving: false,
  loaded: false,
  error: null,
  preferredEndpointId: readPreferredEndpointId(),

  loadEndpoints: async () => {
    set({ loading: true, error: null })
    try {
      const { endpoints, dbPath } = await activeClient.listEndpoints()
      set({ endpoints, dbPath, loading: false, loaded: true })
    } catch (error) {
      set({
        loading: false,
        loaded: true,
        error: error instanceof Error ? error.message : '读取 SQLite 大模型配置失败',
      })
    }
  },

  saveEndpoint: async (input) => {
    set({ saving: true, error: null })
    try {
      const saved = await activeClient.upsertEndpoint(input)
      set((state) => ({
        endpoints: mergeEndpointList(state.endpoints, saved),
        saving: false,
      }))
      return saved
    } catch (error) {
      set({
        saving: false,
        error: error instanceof Error ? error.message : '保存大模型配置失败',
      })
      return null
    }
  },

  activateEndpoint: async (id) => {
    set({ saving: true, error: null })
    try {
      const activated = await activeClient.setActiveEndpoint(id)
      set((state) => ({
        endpoints: mergeEndpointList(state.endpoints, activated),
        saving: false,
      }))
      return activated
    } catch (error) {
      set({
        saving: false,
        error: error instanceof Error ? error.message : '切换当前模型端点失败',
      })
      return null
    }
  },

  deleteEndpoint: async (id) => {
    set({ saving: true, error: null })
    try {
      await activeClient.deleteEndpoint(id)
      set((state) => ({
        endpoints: state.endpoints.filter((item) => item.id !== id),
        saving: false,
      }))
      return true
    } catch (error) {
      set({
        saving: false,
        error: error instanceof Error ? error.message : '删除模型端点失败',
      })
      return false
    }
  },

  clearError: () => set({ error: null }),

  setPreferredEndpoint: (id) => {
    writePreferredEndpointId(id)
    set({ preferredEndpointId: id })
  },
}))

/** 便捷选择器：当前生成请求应使用的端点（偏好优先，回退启用端点）。 */
export function selectRequestEndpoint(state: ModelConfigState): RequestEndpointChoice {
  return resolveRequestEndpoint(state.preferredEndpointId, state.endpoints)
}
