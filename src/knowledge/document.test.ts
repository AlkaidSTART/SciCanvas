import { describe, expect, it } from 'vitest'
import {
  classifyDocument,
  classifyUpload,
  formatBytes,
  isTextReadableKind,
  MAX_DOCUMENT_BYTES,
} from './document'

describe('classifyDocument', () => {
  it('识别 md / txt / pdf / docx', () => {
    expect(classifyDocument('paper.pdf')).toEqual({ kind: 'pdf', ext: 'pdf' })
    expect(classifyDocument('notes.MD')).toEqual({ kind: 'markdown', ext: 'md' })
    expect(classifyDocument('thesis.final.docx')).toEqual({ kind: 'docx', ext: 'docx' })
    expect(classifyDocument('readme.markdown')).toEqual({ kind: 'markdown', ext: 'markdown' })
    expect(classifyDocument('log.txt')).toEqual({ kind: 'text', ext: 'txt' })
  })

  it('无后缀或未知后缀归为不支持', () => {
    expect(classifyDocument('noext').kind).toBe('unsupported')
    expect(classifyDocument('archive.zip').kind).toBe('unsupported')
    expect(classifyDocument('legacy.doc').kind).toBe('unsupported')
  })

  it('文本类可读，二进制类不可读', () => {
    expect(isTextReadableKind('markdown')).toBe(true)
    expect(isTextReadableKind('text')).toBe(true)
    expect(isTextReadableKind('pdf')).toBe(false)
    expect(isTextReadableKind('docx')).toBe(false)
  })
})

describe('classifyUpload', () => {
  it('接受合法文件', () => {
    expect(classifyUpload('a.pdf', 1024)).toEqual({ ok: true })
    expect(classifyUpload('b.md', 1)).toEqual({ ok: true })
  })

  it('拒绝空文件、超限文件与不支持类型', () => {
    expect(classifyUpload('empty.pdf', 0).ok).toBe(false)
    const oversize = classifyUpload('big.pdf', MAX_DOCUMENT_BYTES + 1)
    expect(oversize.ok).toBe(false)
    if (!oversize.ok) expect(oversize.message).toContain('20.0 MB')
    const zip = classifyUpload('a.zip', 10)
    expect(zip.ok).toBe(false)
    if (!zip.ok) expect(zip.message).toContain('PDF / DOCX')
  })
})

describe('formatBytes', () => {
  it('按量级选择单位', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB')
  })
})
