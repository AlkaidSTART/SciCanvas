import { useResearchAgentStore } from '../store/useResearchAgentStore'
import type { ResearchRound } from '../store/useResearchAgentStore'
import { useWorkbenchStore } from '../store/useWorkbenchStore'
import { downloadHtmlFile } from './download'
import { sanitizeExportFileName } from './html'
import type { ExportResult } from './exporter'

/**
 * 研究卡片分享：把一次自主研究的完整过程（目标 → 逐轮假设/改动/观测）
 * 导出为单文件 HTML 卡片，零依赖、离线可开，可直接发给导师或贴进组会材料。
 */

export interface ResearchCardInput {
  experimentTitle: string
  domain: string
  formulaLatex: string
  goal: string
  rounds: ResearchRound[]
  generatedAt: string
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function roundSection(round: ResearchRound): string {
  const failed = round.status === 'failed'
  const rows: string[] = []
  if (round.hypothesis) {
    rows.push(
      `<div class="row"><span class="tag tag-hypothesis">假设</span><p>${escapeHtml(round.hypothesis)}</p></div>`,
    )
  }
  if (round.change) {
    rows.push(
      `<div class="row"><span class="tag tag-change">改动</span><p>${escapeHtml(round.change)}</p></div>`,
    )
  }
  if (round.observation) {
    rows.push(
      `<div class="row"><span class="tag tag-observation">观测</span><p>${escapeHtml(round.observation)}</p></div>`,
    )
  }
  if (round.error) {
    rows.push(
      `<div class="row"><span class="tag tag-error">中断</span><p>${escapeHtml(round.error)}</p></div>`,
    )
  }
  const title = round.title ? `<span class="round-title">${escapeHtml(round.title)}</span>` : ''
  return `
  <section class="round${failed ? ' round-failed' : ''}">
    <header><span class="round-no">R${round.index}</span>${title}<span class="round-status">${
      failed ? '未完成' : '完成'
    }</span></header>
    ${rows.join('\n    ')}
  </section>`
}

export function buildResearchCardHtml(input: ResearchCardInput): { html: string; bytes: number } {
  const doneRounds = input.rounds.filter((round) => round.status === 'done').length
  const goalLine = input.goal
    ? escapeHtml(input.goal)
    : 'AI 代理自主探索当前实验的科学问题'
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(input.experimentTitle)} · 自主研究卡片</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 40px 16px 56px; background: #f3ede1;
    font-family: "PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif;
    color: #3a332b; display: flex; justify-content: center;
  }
  .card {
    width: min(720px, 100%); background: linear-gradient(165deg, #fdfaf3, #f8f2e7);
    border: 1px solid #e6dcc8; border-radius: 20px; padding: 34px 38px 28px;
    box-shadow: 0 24px 60px rgba(58, 51, 43, 0.14);
  }
  .brand { display: flex; align-items: center; gap: 10px; margin-bottom: 20px; }
  .brand-badge {
    font-family: ui-monospace, monospace; font-size: 10px; letter-spacing: 0.14em;
    text-transform: uppercase; color: #6d5a7d; background: rgba(138, 118, 168, 0.12);
    border: 1px solid rgba(138, 118, 168, 0.4); border-radius: 999px; padding: 4px 10px;
  }
  .brand-name { font-weight: 700; font-size: 13px; }
  .brand-sub { font-size: 10px; color: #9a8d7c; letter-spacing: 0.12em; }
  h1 { margin: 0 0 4px; font-size: 22px; letter-spacing: -0.01em; }
  .meta { font-size: 11.5px; color: #7d7062; margin-bottom: 18px; }
  .meta b { color: #4F7292; font-weight: 600; }
  .goal {
    border-left: 3px solid #C97A45; background: rgba(201, 122, 69, 0.07);
    padding: 10px 14px; border-radius: 0 10px 10px 0; font-size: 13px; line-height: 1.65;
    margin: 0 0 18px;
  }
  .goal .tag { margin-right: 8px; }
  .formula {
    font-family: ui-monospace, "SF Mono", Consolas, monospace; font-size: 12px;
    background: #3a332b; color: #f0e9db; border-radius: 10px; padding: 12px 16px;
    overflow-x: auto; margin: 0 0 22px; line-height: 1.6;
  }
  .rounds-title {
    font-family: ui-monospace, monospace; font-size: 10px; letter-spacing: 0.16em;
    text-transform: uppercase; color: #9a8d7c; margin: 0 0 12px;
  }
  .round {
    border: 1px solid rgba(138, 118, 168, 0.3); background: rgba(138, 118, 168, 0.05);
    border-radius: 14px; padding: 14px 16px; margin-bottom: 12px;
  }
  .round-failed { border-color: rgba(192, 111, 111, 0.4); background: rgba(192, 111, 111, 0.06); }
  .round header { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
  .round-no {
    font-family: ui-monospace, monospace; font-size: 10px; font-weight: 700;
    background: rgba(138, 118, 168, 0.2); color: #6d5a7d; border-radius: 999px; padding: 2px 8px;
  }
  .round-title { font-size: 13px; font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .round-status { margin-left: auto; font-size: 10px; color: #9a8d7c; flex: none; }
  .row { display: flex; gap: 8px; align-items: flex-start; margin-top: 6px; }
  .row p { margin: 0; font-size: 12.5px; line-height: 1.65; color: #55493c; }
  .tag {
    flex: none; font-family: ui-monospace, monospace; font-size: 9.5px; border-radius: 5px;
    padding: 2px 6px; margin-top: 1px; letter-spacing: 0.06em;
  }
  .tag-hypothesis { background: rgba(138, 118, 168, 0.18); color: #6d5a7d; }
  .tag-change { background: rgba(79, 114, 146, 0.14); color: #4F7292; }
  .tag-observation { background: rgba(95, 147, 119, 0.16); color: #4a6b58; }
  .tag-error { background: rgba(192, 111, 111, 0.16); color: #a9605f; }
  .tag-goal { background: rgba(201, 122, 69, 0.16); color: #8a6428; }
  footer {
    margin-top: 22px; padding-top: 16px; border-top: 1px dashed #e0d5bf;
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
  }
  footer p { margin: 0; font-size: 10.5px; color: #9a8d7c; line-height: 1.6; }
  footer .cta { font-size: 10.5px; color: #4F7292; white-space: nowrap; }
  @media print { body { padding: 0; background: #fff; } .card { box-shadow: none; } }
</style>
</head>
<body>
  <main class="card">
    <div class="brand">
      <span class="brand-name">SciCanvas</span>
      <span class="brand-sub">智研活体沙盒</span>
      <span class="brand-badge">自主研究卡片</span>
    </div>
    <h1>${escapeHtml(input.experimentTitle)}</h1>
    <p class="meta"><b>${escapeHtml(input.domain)}</b> · ${escapeHtml(input.generatedAt)} · ${doneRounds} 轮有效实验</p>
    <div class="goal"><span class="tag tag-goal">目标</span>${goalLine}</div>
    <div class="formula">${escapeHtml(input.formulaLatex)}</div>
    <p class="rounds-title">研究过程 · Hypothesis → Change → Observation</p>
    ${input.rounds.map(roundSection).join('\n')}
    <footer>
      <p>本卡片由 SciCanvas 自主科研代理生成：AI 代理自动提出假设、生成实验变体并观测遥测数据。</p>
      <span class="cta">scicanvas · 让论文里的公式活起来</span>
    </footer>
  </main>
</body>
</html>`
  const bytes = new TextEncoder().encode(html).length
  return { html, bytes }
}

/** 读取当前研究日志并下载研究卡片；无已完成轮次时抛出可读错误。 */
export function exportResearchCard(): ExportResult {
  const { rounds, goal } = useResearchAgentStore.getState()
  const { experiment } = useWorkbenchStore.getState()
  const doneRounds = rounds.filter((round) => round.status === 'done')
  if (doneRounds.length === 0) {
    throw new Error('还没有完成的研究轮次，先运行一轮自主研究再导出')
  }
  const { html, bytes } = buildResearchCardHtml({
    experimentTitle: experiment.title,
    domain: experiment.domain,
    formulaLatex: experiment.formulaLatex,
    goal,
    rounds,
    generatedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
  })
  const fileName = sanitizeExportFileName(`${experiment.title}-研究卡片`)
  downloadHtmlFile(html, fileName)
  return { fileName, bytes }
}
