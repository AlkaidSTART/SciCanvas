/**
 * 知识库文档的纯逻辑：类型识别、大小格式化与校验。
 * 上传的论文/笔记先入本地 IndexedDB 库，为后续"文档 ↔ AI 对话"关联打基础。
 */

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024

export type KnowledgeDocKind = 'markdown' | 'text' | 'pdf' | 'docx' | 'unsupported'

export interface DocumentClassification {
  kind: KnowledgeDocKind
  /** 统一小写的扩展名（不含点），如 'pdf'；无法识别时为原始小写后缀。 */
  ext: string
}

const KIND_BY_EXT: Record<string, KnowledgeDocKind> = {
  md: 'markdown',
  markdown: 'markdown',
  txt: 'text',
  pdf: 'pdf',
  docx: 'docx',
}

/** 文本类文档内容直接存进库，可预览、可全文检索、可喂给 AI。 */
export function isTextReadableKind(kind: KnowledgeDocKind): boolean {
  return kind === 'markdown' || kind === 'text'
}

export function classifyDocument(fileName: string): DocumentClassification {
  const dot = fileName.lastIndexOf('.')
  const ext = dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : ''
  const kind = KIND_BY_EXT[ext] ?? 'unsupported'
  return { kind, ext }
}

export function classifyUpload(fileName: string, size: number): { ok: true } | { ok: false; message: string } {
  if (size <= 0) return { ok: false, message: `「${fileName}」是空文件` }
  if (size > MAX_DOCUMENT_BYTES) {
    return { ok: false, message: `「${fileName}」超过 ${formatBytes(MAX_DOCUMENT_BYTES)} 上限` }
  }
  const { kind } = classifyDocument(fileName)
  if (kind === 'unsupported') {
    return {
      ok: false,
      message: `「${fileName}」暂不支持，请使用 PDF / DOCX / Markdown / TXT`,
    }
  }
  return { ok: true }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export const KNOWLEDGE_DOC_KIND_LABEL: Record<KnowledgeDocKind, string> = {
  markdown: 'MD',
  text: 'TXT',
  pdf: 'PDF',
  docx: 'DOCX',
  unsupported: '?',
}
