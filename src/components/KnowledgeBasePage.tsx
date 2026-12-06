import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { formatBytes } from '../knowledge/document'
import type { KnowledgeDocRecord } from '../knowledge/db'
import { useKnowledgeStore } from '../store/useKnowledgeStore'
import { BookIcon, DownloadIcon, UploadIcon } from './icons'
import { FAST_TRANSITION, TAP_BUTTON } from './motion'

const ACCEPT = '.md,.markdown,.txt,.pdf,.docx'

/**
 * 知识库：论文与笔记的本地文档库（IndexedDB，不出本机）。
 * 文本类文档全文入库可直接预览；PDF/DOCX 保存原始文件，
 * 文本解析与"文档 ↔ AI 对话"关联在后续版本开放。
 */
export function KnowledgeBasePage({ onBack }: { onBack: () => void }) {
  const docs = useKnowledgeStore((state) => state.docs)
  const loading = useKnowledgeStore((state) => state.loading)
  const lastImport = useKnowledgeStore((state) => state.lastImport)
  const error = useKnowledgeStore((state) => state.error)
  const loadDocs = useKnowledgeStore((state) => state.loadDocs)
  const addFiles = useKnowledgeStore((state) => state.addFiles)
  const removeDoc = useKnowledgeStore((state) => state.removeDoc)
  const clearMessages = useKnowledgeStore((state) => state.clearMessages)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  useEffect(() => {
    void loadDocs()
  }, [loadDocs])

  const handleFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return
    setBusy(true)
    clearMessages()
    try {
      await addFiles(Array.from(files))
    } finally {
      setBusy(false)
    }
  }

  const handleDownload = (doc: KnowledgeDocRecord) => {
    if (!doc.blob) return
    const url = URL.createObjectURL(doc.blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = doc.name
    anchor.click()
    URL.revokeObjectURL(url)
  }

  return (
    <motion.div
      key="knowledge-page"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={FAST_TRANSITION}
      className="workbench-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-6 max-[640px]:px-3.5 max-[640px]:py-4"
    >
      <div className="mx-auto flex w-full max-w-[820px] flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-[9px] border border-accent-line bg-accent-soft text-accent-strong">
              <BookIcon className="size-4" />
            </span>
            <h1 className="m-0 text-[15.5px] font-semibold text-ink">知识库</h1>
            <span className="rounded-full border border-line bg-surface px-2 py-0.5 font-mono text-[10px] text-ink-faint">
              {docs.length} 篇
            </span>
          </div>
          <motion.button
            whileTap={TAP_BUTTON}
            type="button"
            onClick={onBack}
            className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-dim transition-colors hover:border-line-strong hover:bg-surface-soft hover:text-ink"
          >
            ← 返回工作台
          </motion.button>
        </div>

        <p className="m-0 text-[11.5px] leading-[1.7] text-ink-dim">
          上传论文与笔记（PDF / DOCX / Markdown / TXT），全部保存在本机浏览器中。
          Markdown 与纯文本可直接预览全文；后续版本将支持把文献内容关联进
          AI 生成与自主研究对话，让实验从你的文献里长出来。
        </p>

        {/* 上传区 */}
        <div
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault()
            setDragging(false)
            void handleFiles(event.dataTransfer.files)
          }}
          className={`flex flex-col items-center justify-center gap-2 rounded-[14px] border border-dashed px-4 py-7 transition-colors ${
            dragging
              ? 'border-accent-strong bg-accent-soft/70'
              : 'border-line bg-surface-soft/50'
          }`}
        >
          <UploadIcon className="size-5 text-ink-faint" />
          <p className="m-0 text-[12px] text-ink-dim">
            {busy ? '正在入库…' : '拖拽文件到这里，或'}
            {!busy && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="ml-1 border-b border-dashed border-accent-strong/60 text-[12px] font-medium text-accent-strong transition-colors hover:text-ink"
              >
                选择文件
              </button>
            )}
          </p>
          <p className="m-0 font-mono text-[9.5px] text-ink-faint">PDF · DOCX · MD · TXT，单文件 ≤ 20 MB</p>
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPT}
            multiple
            className="hidden"
            onChange={(event) => {
              const files = event.target.files
              void handleFiles(files)
              event.target.value = ''
            }}
          />
        </div>

        {/* 提示信息 */}
        <AnimatePresence>
          {(error || lastImport) && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={FAST_TRANSITION}
              role={error ? 'alert' : 'status'}
              className={`rounded-[10px] border px-3 py-2 text-[11.5px] leading-[1.6] ${
                error
                  ? 'border-rose/40 bg-rose/12 text-[#a9605f]'
                  : 'border-mint/40 bg-mint/12 text-[#2f6b4b]'
              }`}
            >
              {error ?? `已入库 ${lastImport?.added ?? 0} 篇文档`}
            </motion.div>
          )}
        </AnimatePresence>

        {/* 文档列表 */}
        <div className="flex flex-col gap-1.5">
          {loading && (
            <p className="m-0 py-6 text-center text-[11.5px] text-ink-faint">正在读取知识库…</p>
          )}
          {!loading && docs.length === 0 && (
            <p className="m-0 py-6 text-center text-[11.5px] text-ink-faint">
              还没有文档。上传第一篇论文，开始积累你的科研知识库。
            </p>
          )}
          {docs.map((doc) => {
            const isPreviewing = previewId === doc.id
            return (
              <div
                key={doc.id}
                className={`rounded-[12px] border bg-panel/92 transition-colors ${
                  isPreviewing ? 'border-accent-line' : 'border-line'
                }`}
              >
                <div className="flex items-center gap-2.5 px-3 py-2">
                  <span className="flex-none rounded-[6px] border border-line bg-surface-soft px-1.5 py-0.5 font-mono text-[9px] font-semibold text-ink-dim">
                    {doc.kind.toUpperCase()}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewId(isPreviewing ? null : doc.id)}
                    className="min-w-0 flex-1 text-left"
                    title={isPreviewing ? '收起详情' : '查看详情'}
                  >
                    <span className="block truncate text-[12.5px] font-medium text-ink">
                      {doc.name}
                    </span>
                    <span className="block font-mono text-[9.5px] text-ink-faint">
                      {formatBytes(doc.size)} · {new Date(doc.addedAt).toLocaleString('zh-CN', { hour12: false })}
                      {doc.textContent ? ' · 全文已入库' : ' · 已存原始文件'}
                    </span>
                  </button>
                  {doc.blob && (
                    <motion.button
                      whileTap={TAP_BUTTON}
                      type="button"
                      onClick={() => handleDownload(doc)}
                      title="下载原始文件"
                      className="grid size-[26px] flex-none place-items-center rounded-md border border-line bg-surface text-ink-faint transition-colors hover:border-line-strong hover:text-ink"
                    >
                      <DownloadIcon className="size-3.5" />
                    </motion.button>
                  )}
                  <motion.button
                    whileTap={TAP_BUTTON}
                    type="button"
                    onClick={() => {
                      if (confirmDeleteId === doc.id) {
                        void removeDoc(doc.id)
                        setConfirmDeleteId(null)
                        if (previewId === doc.id) setPreviewId(null)
                      } else {
                        setConfirmDeleteId(doc.id)
                      }
                    }}
                    onBlur={() => setConfirmDeleteId((prev) => (prev === doc.id ? null : prev))}
                    title={confirmDeleteId === doc.id ? '再点一次确认删除' : '删除文档'}
                    className={`flex h-[26px] flex-none items-center rounded-md border px-2 text-[10px] transition-colors ${
                      confirmDeleteId === doc.id
                        ? 'border-rose/50 bg-rose/10 text-[#a9605f]'
                        : 'border-line bg-surface text-ink-faint hover:border-rose/40 hover:text-[#a9605f]'
                    }`}
                  >
                    {confirmDeleteId === doc.id ? '确认删除' : '删除'}
                  </motion.button>
                </div>

                <AnimatePresence>
                  {isPreviewing && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={FAST_TRANSITION}
                      className="overflow-hidden border-t border-line/60"
                    >
                      {doc.textContent ? (
                        <pre className="workbench-scroll m-0 max-h-[280px] overflow-auto whitespace-pre-wrap px-3.5 py-3 font-mono text-[11px] leading-[1.7] text-ink-dim">
                          {doc.textContent.slice(0, 20_000)}
                          {doc.textContent.length > 20_000 ? '\n…（内容过长，仅预览前 2 万字符）' : ''}
                        </pre>
                      ) : (
                        <p className="m-0 px-3.5 py-3 text-[11px] leading-[1.7] text-ink-faint">
                          原始文件已保存在本机（可下载）。
                          PDF / DOCX 的文本解析与 AI 对话关联将在后续版本开放，
                          届时可直接把这篇文献喂给生成器做实验。
                        </p>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )
          })}
        </div>
      </div>
    </motion.div>
  )
}
