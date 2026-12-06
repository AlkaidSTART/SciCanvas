import type { KnowledgeDocKind } from './document'

/**
 * 知识库本地持久层：IndexedDB 单 store，文档原文（文本）或原始文件（PDF/DOCX）都留在本机。
 */

export interface KnowledgeDocRecord {
  id: string
  name: string
  kind: KnowledgeDocKind
  ext: string
  size: number
  addedAt: number
  /** 文本类文档的全文；PDF/DOCX 为 null（原始文件在 blob）。 */
  textContent: string | null
  /** PDF/DOCX 的原始文件；文本类为 null。 */
  blob: Blob | null
}

const DB_NAME = 'scicanvas-knowledge'
const DB_VERSION = 1
const STORE_NAME = 'documents'

function openKnowledgeDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB，知识库不可用'))
      return
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () =>
      reject(new Error(request.error?.message ?? '打开知识库数据库失败'))
  })
}

function runRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error(request.error?.message ?? '知识库操作失败'))
  })
}

export async function listKnowledgeDocs(): Promise<KnowledgeDocRecord[]> {
  const db = await openKnowledgeDb()
  try {
    const store = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME)
    const rows = await runRequest(store.getAll() as IDBRequest<KnowledgeDocRecord[]>)
    return rows.sort((a, b) => b.addedAt - a.addedAt)
  } finally {
    db.close()
  }
}

export async function putKnowledgeDoc(record: KnowledgeDocRecord): Promise<void> {
  const db = await openKnowledgeDb()
  try {
    const store = db.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME)
    await runRequest(store.put(record))
  } finally {
    db.close()
  }
}

export async function deleteKnowledgeDoc(id: string): Promise<void> {
  const db = await openKnowledgeDb()
  try {
    const store = db.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME)
    await runRequest(store.delete(id))
  } finally {
    db.close()
  }
}
