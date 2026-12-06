import { create } from 'zustand'
import { classifyDocument, classifyUpload } from '../knowledge/document'
import type { KnowledgeDocRecord } from '../knowledge/db'
import { deleteKnowledgeDoc, listKnowledgeDocs, putKnowledgeDoc } from '../knowledge/db'

export type { KnowledgeDocRecord }

/** 文本类文档全文入库的长度上限：约 50 万字符，远超常见论文。 */
const MAX_TEXT_CHARS = 500_000

interface KnowledgeState {
  docs: KnowledgeDocRecord[]
  loading: boolean
  /** 最近一次批量导入的结果摘要，用于页面提示。 */
  lastImport: { added: number; failed: number } | null
  error: string | null
  loadDocs: () => Promise<void>
  addFiles: (files: File[]) => Promise<void>
  removeDoc: (id: string) => Promise<void>
  clearMessages: () => void
}

/**
 * 知识库状态：论文与笔记的本地文档库。
 * 本期完成入库/管理；后续版本把文档全文关联进 AI 生成与对话上下文。
 */
export const useKnowledgeStore = create<KnowledgeState>((set, get) => ({
  docs: [],
  loading: false,
  lastImport: null,
  error: null,

  loadDocs: async () => {
    set({ loading: true, error: null })
    try {
      const docs = await listKnowledgeDocs()
      set({ docs, loading: false })
    } catch (error) {
      set({
        loading: false,
        error: error instanceof Error ? error.message : '读取知识库失败',
      })
    }
  },

  addFiles: async (files) => {
    const failures: string[] = []
    let added = 0
    for (const file of files) {
      const validation = classifyUpload(file.name, file.size)
      if (!validation.ok) {
        failures.push(validation.message)
        continue
      }
      const { kind, ext } = classifyDocument(file.name)
      let textContent: string | null = null
      let blob: Blob | null = null
      if (kind === 'markdown' || kind === 'text') {
        const text = await file.text()
        textContent = text.length > MAX_TEXT_CHARS ? text.slice(0, MAX_TEXT_CHARS) : text
      } else {
        blob = file
      }
      const record: KnowledgeDocRecord = {
        id: createDocId(),
        name: file.name,
        kind,
        ext,
        size: file.size,
        addedAt: Date.now(),
        textContent,
        blob,
      }
      try {
        await putKnowledgeDoc(record)
        added += 1
      } catch (error) {
        failures.push(error instanceof Error ? error.message : `「${file.name}」入库失败`)
      }
    }
    set({
      lastImport: { added, failed: failures.length },
      error: failures.length > 0 ? failures.join('；') : null,
    })
    if (added > 0) await get().loadDocs()
  },

  removeDoc: async (id) => {
    try {
      await deleteKnowledgeDoc(id)
      set((state) => ({ docs: state.docs.filter((doc) => doc.id !== id), error: null }))
    } catch (error) {
      set({ error: error instanceof Error ? error.message : '删除失败' })
    }
  },

  clearMessages: () => set({ error: null, lastImport: null }),
}))

function createDocId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `doc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}
