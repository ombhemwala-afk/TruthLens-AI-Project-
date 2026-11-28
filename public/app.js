const STORAGE_KEY = 'truthlens.history.v1';
const statusNames = { SUPPORTED: 'Supported', CONTRADICTED: 'Contradicted', UNVERIFIED: 'Unverified', NEEDS_CONTEXT: 'Needs context', EXCLUDED: 'Excluded' };
const iconByStatus = { SUPPORTED: '✓', CONTRADICTED: '×', UNVERIFIED: '·', NEEDS_CONTEXT: '?', EXCLUDED: '–' };
let currentAnalysis = null;
let lastBenchmark = null;
let toastTimer;

const $ = (selector, root = document) => root.querySelector(selector);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const reports = () => { try { const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); return Array.isArray(value) ? value : []; } catch { return []; } };
const saveReports = items => localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, 100)));
const fmtDate = date => { const d = new Date(date); return Number.isNaN(d.getTime()) ? 'Date unavailable' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(d); };
const statusLabel = status => statusNames[status] || statusNames.UNVERIFIED;
const statusBadge = status => `<span class="status-badge ${String(status || 'UNVERIFIED').toLowerCase().replace('_','-')}"><i>${iconByStatus[status] || '·'}</i>${escapeHtml(statusLabel(status))}</span>`;
const pct = n => n == null ? '—' : `${Number(n).toFixed(2).replace(/\.00$/, '')}%`;
const scoreMetric = metrics => {
  const value = metrics?.evidence_support_score_percent ?? metrics?.evidence_support_percent ?? null;
  return value == null ? 'Not enough evidence to calculate a score.' : pct(value);
};
const prettyCount = value => Number.isFinite(Number(value)) ? Number(value || 0).toLocaleString() : String(value ?? '—');

function toast(message, isError = false) {
  const el = $('#toast'); el.textContent = message; el.className = `toast show${isError ? ' error' : ''}`;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.className = 'toast'; }, 3200);
}

function setActiveNav(route) {
  document.querySelectorAll('[data-route]').forEach(a => a.classList.toggle('active', a.dataset.route === route));
  const names = { dashboard: 'Dashboard', analyze: 'Manual analysis', intelligence: 'Hallucination intelligence', sources: 'Sources & trust', compare: 'Compare answers', history: 'History', benchmarks: 'Benchmark lab', about: 'About', results: 'Analysis report' };
  $('#page-label').textContent = names[route] || 'Dashboard';
}

function navigate(route) { location.hash = `#${route}`; renderRoute(); }

function collectHistory(items = reports()) {
  const claims = items.flatMap(report => (report.claims || []).map(claim => ({ ...claim, _report: report })));
  const factual = claims.filter(claim => claim.classification === 'FACTUAL');
  const counts = Object.fromEntries(['SUPPORTED','CONTRADICTED','UNVERIFIED','NEEDS_CONTEXT'].map(status => [status, factual.filter(claim => claim.final_status === status).length]));
  const evaluated = counts.SUPPORTED + counts.CONTRADICTED;
  const evidence = factual.flatMap(claim => (claim.evidence || []).map(item => ({ ...item, _claim: claim, _report: claim._report })));
  const webEvidence = evidence.filter(item => {
    try { return new URL(item.url).protocol === 'https:'; } catch { return false; }
  });
  const sourceMap = new Map();
  for (const item of webEvidence) {
    const url = new URL(item.url); url.hash = '';
    const key = url.href;
    if (!sourceMap.has(key)) sourceMap.set(key, { key, url: key, title: item.title || url.hostname, domain: item.domain || url.hostname, mentions: 0, retrieved: 0, entries: [], latest: item._report.created_at });
    const source = sourceMap.get(key);
    source.mentions++;
    if (item.retrieval_status === 'CONTENT_RETRIEVED') source.retrieved++;
    source.entries.push(item);
    if (new Date(item._report.created_at) > new Date(source.latest)) source.latest = item._report.created_at;
  }
  const potentialRisk = factual.filter(claim => ['CONTRADICTED','UNVERIFIED','NEEDS_CONTEXT'].includes(claim.final_status));
  return {
    items, claims, factual, counts, evaluated,
    coverage: factual.length ? evaluated / factual.length * 100 : null,
    support: evaluated ? counts.SUPPORTED / evaluated * 100 : null,
    potentialRisk, evidence, webEvidence,
    retrieved: webEvidence.filter(item => item.retrieval_status === 'CONTENT_RETRIEVED').length,
    sources: [...sourceMap.values()].sort((a,b) => b.mentions - a.mentions || new Date(b.latest) - new Date(a.latest))
  };
}

function riskSignal(claim) {
  if (claim.classification !== 'FACTUAL') return null;
  const fixtureFlag = claim.risk_flags?.[0];
  if (fixtureFlag) return { label: fixtureFlag.label, tone: fixtureFlag.tone || 'amber', detail: fixtureFlag.detail || 'This claim has a review flag.' };
  if (claim.final_status === 'CONTRADICTED') return { label: 'Conflicting evidence', tone: 'red', detail: 'Retrieved evidence was assessed as directly conflicting with this claim.' };
  if (claim.final_status === 'NEEDS_CONTEXT') return { label: 'Context gap', tone: 'amber', detail: 'The claim needs a clearer subject, timeframe, or definition.' };
  if (claim.final_status === 'UNVERIFIED') {
    const hasBothSides = (claim.evidence || []).some(item => item.relationship === 'supports') && (claim.evidence || []).some(item => item.relationship === 'contradicts');
    return hasBothSides
      ? { label: 'Sources conflict', tone: 'amber', detail: 'Retrieved evidence includes both supporting and contradictory assessments.' }
      : { label: (claim.evidence || []).length ? 'Evidence gap' : 'No usable evidence', tone: 'amber', detail: 'The available evidence was not enough to support or contradict this claim.' };
  }
  return null;
}

function sourceRoleLabel(evidence) {
  if (evidence?.retrieval_status === 'LOCAL_CALCULATION') return 'Local calculation';
  if (evidence?.is_primary_source === true) return 'Primary-source flag';
  let host = String(evidence?.domain || '').toLowerCase().replace(/^www\./, '');
  if (!host && evidence?.url) { try { host = new URL(evidence.url).hostname.toLowerCase().replace(/^www\./, ''); } catch {} }
  const labels = host.split('.');
  const finalLabel = labels.at(-1);
  const finalPair = labels.slice(-2).join('.');
  const institutional = ['gov','edu','mil','int'].includes(finalLabel) || ['gov.uk','ac.uk','gov.au','edu.au','gov.in','edu.in','gov.br','gov.cn','gov.sg','gov.nz','gov.ca'].includes(finalPair);
  return institutional ? 'Institutional-domain suffix' : 'Source role not classified';
}

function aggregateStats(items = reports()) {
  const data = collectHistory(items);
  return { analyses: items.length, claims: data.claims.length, ...data.counts, risk: data.potentialRisk.length, sources: data.sources.length, coverage: data.coverage, support: data.support };
}

function modelBreakdown(items = reports()) {
  const models = new Map();
  for (const report of items) {
    const name = String(report.input?.provider || 'Unspecified').trim() || 'Unspecified';
    if (!models.has(name)) models.set(name, { name, mentions: 0, scored: [] });
    const model = models.get(name);
    model.mentions++;
    const score = report.metrics?.evidence_support_score_percent ?? report.metrics?.evidence_support_percent;
    if (score != null && Number.isFinite(Number(score))) model.scored.push(Number(score));
  }
  return [...models.values()].map(model => ({
    ...model,
    trust: model.scored.length ? Math.round((model.scored.reduce((total, score) => total + score, 0) / model.scored.length + Number.EPSILON) * 100) / 100 : null
  })).sort((a, b) => b.mentions - a.mentions || a.name.localeCompare(b.name));
}

function modelTone(score) {
  if (score == null) return 'neutral';
  if (score >= 75) return 'positive';
  if (score >= 45) return 'caution';
  return 'negative';
}

function renderModelBreakdown(items = reports()) {
  const models = modelBreakdown(items).slice(0, 5);
  if (!models.length) return `<section class="panel model-breakdown"><div class="section-heading"><div><div class="eyebrow">MODEL BREAKDOWN</div><h2>Mentions &amp; evidence support</h2></div></div><p class="model-empty">Model activity appears after you save an analysis. Each report contributes one provider mention; the score is the average saved Evidence Support Score for that provider.</p></section>`;
  const maxMentions = Math.max(...models.map(model => model.mentions), 1);
  return `<section class="panel model-breakdown"><div class="section-heading"><div><div class="eyebrow">MODEL BREAKDOWN</div><h2>Mentions &amp; evidence support</h2></div><span class="model-legend">Frequency <i></i> Evidence support</span></div><div class="model-bars">${models.map(model => {
    const width = Math.max(8, Math.round(model.mentions / maxMentions * 100));
    const tone = modelTone(model.trust);
    return `<article class="model-row"><div class="model-name"><strong>${escapeHtml(model.name)}</strong><small>${model.mentions} mention${model.mentions === 1 ? '' : 's'}</small></div><div class="model-track" aria-label="${escapeHtml(model.name)}: ${model.mentions} saved report mentions"><i class="model-fill" style="--model-width:${width}%"></i></div><div class="model-pills"><span class="model-pill frequency">${model.mentions}×</span><span class="model-pill ${tone}">${model.trust == null ? 'Score —' : `${pct(model.trust)} support`}</span></div></article>`;
  }).join('')}</div><p class="model-footnote">Evidence support is based only on evaluated factual claims in saved reports. It is not a model-quality or truth score.</p></section>`;
}

const isSampleReport = report => report?.is_sample === true;
function sampleButton(items = reports()) {
  return `<button class="button secondary" data-action="load-sample-run">${items.some(isSampleReport) ? '↻ Reload Sample Run' : '▤ Load Sample Run'}</button>`;
}
function sampleBanner(items = reports()) {
  const count = items.filter(isSampleReport).length;
  return count ? `<div class="sample-banner" role="note"><span class="sample-banner-mark">i</span><div><strong>Sample fixture included in these totals</strong><p>The pre-analyzed sample is static demo data. Its citations and statuses were prepared in advance; pages were not fetched during the sample run.</p></div><button class="text-button" data-action="remove-sample-run">Remove sample run</button></div>` : '';
}
function computeSampleMetrics(claims) {
  const factual = claims.filter(claim => claim.classification === 'FACTUAL');
  const count = status => factual.filter(claim => claim.final_status === status).length;
  const supported = count('SUPPORTED'); const contradicted = count('CONTRADICTED');
  const unverified = count('UNVERIFIED'); const needsContext = count('NEEDS_CONTEXT');
  const evaluated = supported + contradicted;
  const round = value => Math.round((value + Number.EPSILON) * 100) / 100;
  return {
    total_claims: claims.length, factual_claims: factual.length,
    excluded_claims: claims.filter(claim => claim.classification !== 'FACTUAL').length,
    opinion_claims: claims.filter(claim => claim.classification === 'OPINION').length,
    prediction_claims: claims.filter(claim => claim.classification === 'PREDICTION').length,
    instruction_claims: claims.filter(claim => claim.classification === 'INSTRUCTION').length,
    supported, contradicted, unverified, needs_context: needsContext,
    evaluated_factual_claims: evaluated,
    evidence_support_score_percent: evaluated ? round(supported / evaluated * 100) : null,
    coverage_percent: factual.length ? round(evaluated / factual.length * 100) : null
  };
}

function renderDashboard() {
  const items = reports(); const data = collectHistory(items); const latest = items.slice(0, 4);
  const recentSources = data.sources.slice(0, 5);
  return `<section class="welcome-row"><div><div class="eyebrow"><span class="eyebrow-line"></span> EVIDENCE MONITORING</div><h1>Sources &amp; <span>trust</span></h1><p class="lead">A live view of what your saved analyses found, what they could verify, and where evidence is still missing.</p></div><div class="welcome-actions">${sampleButton(items)}<button class="button primary" data-action="new-analysis"><span>＋</span> New analysis <span class="button-arrow">↗</span></button></div></section>
    ${sampleBanner(items)}
    <section class="stats-grid monitoring-stats" aria-label="Metrics calculated from saved reports">
      ${statCard('ANALYZED CLAIMS', data.claims.length, '▤', 'quiet', items.length ? 'From saved reports' : 'No saved data yet')}${statCard('CITED SOURCES', data.sources.length, '◈', 'blue', 'Unique HTTPS source URLs')}${statCard('POTENTIAL RISK FLAGS', data.potentialRisk.length, '⚑', 'amber', 'Contradicted, unverified, or context gaps')}${statCard('EVIDENCE COVERAGE', data.coverage == null ? '—' : pct(data.coverage), '✓', 'green', data.coverage == null ? 'Not enough evidence to calculate' : `${data.evaluated} of ${data.factual.length} factual claims evaluated`)}
    </section>
    ${renderModelBreakdown(items)}
    <section class="monitor-grid"><article class="panel monitor-table-panel"><div class="section-heading"><div><div class="eyebrow">SOURCE ACTIVITY</div><h2>Most referenced sources</h2></div><button class="text-button" data-route="sources">All sources <span>→</span></button></div>
      ${recentSources.length ? `<div class="monitor-table"><div class="monitor-table-head"><span>Source</span><span>References</span><span>Retrieved pages</span></div>${recentSources.map(source => `<button class="monitor-row" data-route="sources" data-source-search="${escapeHtml(source.domain)}"><span class="monitor-source"><strong>${escapeHtml(source.domain)}</strong><small>${escapeHtml(source.title)}</small></span><span>${source.mentions}</span><span>${source.retrieved} / ${source.mentions}</span></button>`).join('')}</div>` : `<div class="empty-state compact"><div class="empty-illustration"><span>◈</span></div><h3>No source records yet</h3><p>Complete an analysis with live search enabled to populate this table. Metrics only use saved evidence records.</p><button class="button secondary" data-action="new-analysis">Start an analysis →</button></div>`}
    </article><aside class="panel recent-panel dashboard-recent"><div class="section-heading"><div><div class="eyebrow">YOUR WORK</div><h2>Recent analyses</h2></div><button class="text-button" data-action="go-history">View history <span>→</span></button></div>
      ${latest.length ? `<div class="recent-list">${latest.map(r => `<button class="recent-item" data-open-report="${escapeHtml(r.id)}"><span class="recent-file">▤</span><span class="recent-copy"><strong>${escapeHtml(r.title || 'Untitled analysis')} ${isSampleReport(r) ? '<span class="sample-pill">SAMPLE</span>' : ''}</strong><small>${fmtDate(r.created_at)} <span>·</span> ${(r.claims || []).length} claims</small></span><span class="recent-score">${escapeHtml(scoreMetric(r.metrics))}<small>Evidence Support Score</small></span><span class="arrow-muted">↗</span></button>`).join('')}</div>` : `<div class="empty-state compact"><h3>Your first report starts here</h3><p>Analyze an AI answer to see evidence and uncertainty here.</p></div>`}
    </aside></section>
    <section class="panel dashboard-method"><div class="method-intro"><div class="eyebrow">HOW TO READ THIS VIEW</div><h2>Risk flags show review gaps, not a verdict on truth.</h2><p>A contradicted claim has conflicting evidence; an unverified claim has insufficient evidence; a needs-context claim needs a clearer frame. None of these counts is a probability of hallucination.</p></div><div class="method-summary"><span><strong>${data.counts.SUPPORTED}</strong> supported</span><span><strong>${data.counts.CONTRADICTED}</strong> contradicted</span><span><strong>${data.counts.UNVERIFIED}</strong> unverified</span><span><strong>${data.counts.NEEDS_CONTEXT}</strong> needs context</span></div></section>
    <div class="privacy-footnote"><span>◈</span> Dashboard metrics are calculated from saved reports in this browser. Sample fixtures are labeled above and can be removed independently.</div>`;
}
function statCard(label, count, icon, tone, note = 'From saved reports') { return `<article class="stat-card"><div class="stat-top"><span>${label}</span><i class="stat-icon ${tone}">${icon}</i></div><strong>${prettyCount(count)}</strong><small>${escapeHtml(note)}</small></article>`; }

function renderAnalyzer() {
  return `<div class="page-head"><div><div class="eyebrow"><span class="eyebrow-line"></span> CLAIM REVIEW</div><h1>Analyze an answer</h1><p class="lead">Bring the response. We’ll help you inspect the claims.</p></div><div class="step-chip"><span>01</span> New analysis</div></div>
    <form id="analysis-form" class="analyzer-layout">
      <div class="panel input-panel analysis-form-panel">
        <details class="analysis-accordion"><summary><span class="accordion-number">01</span><span><strong>AI prompt</strong><small>The original question and candidate model</small></span><i>⌄</i></summary><div class="accordion-body"><div class="field-grid"><div class="field"><label for="question">Original question <span class="optional">OPTIONAL</span></label><input id="question" name="question" maxlength="1000" placeholder="What was the AI asked?"></div><div class="field"><label for="provider">AI provider <span class="optional">OPTIONAL</span></label><select id="provider" name="provider"><option value="Unspecified">Select provider</option><option>ChatGPT</option><option>Claude</option><option>Gemini</option><option>Copilot</option><option>Other</option></select></div></div></div></details>
        <details class="analysis-accordion" open><summary><span class="accordion-number">02</span><span><strong>Candidate answer <span class="required">*</span></strong><small>One response per run; compare saved runs later</small></span><i>⌄</i></summary><div class="accordion-body"><div class="field-heading"><div><label for="answer">Answer to inspect</label><small>Paste the response. Cited URLs in the text will be checked when possible.</small></div><span class="input-icon">Aa</span></div><textarea id="answer" name="answer" maxlength="24000" required placeholder="Paste an AI-generated answer here…\n\nFor example: The Great Wall of China is visible from the Moon, and it was built in a single year."></textarea><div class="textarea-foot"><span id="char-count">0 / 24,000</span><span>Up to 24,000 characters</span></div><div class="form-options"><div><strong>Analysis depth</strong><small>Detailed mode retrieves more candidate pages.</small></div><div class="segmented" role="group" aria-label="Analysis depth"><button type="button" class="segment active" data-mode="standard" aria-pressed="true">Standard</button><button type="button" class="segment" data-mode="detailed" aria-pressed="false">Detailed</button></div></div></div></details>
        <details class="analysis-accordion"><summary><span class="accordion-number">03</span><span><strong>Target sources</strong><small>Optional URLs, scope, timeframe, or location</small></span><i>⌄</i></summary><div class="accordion-body"><div class="field"><label for="target-sources">Sources and context <span class="optional">OPTIONAL</span></label><textarea id="target-sources" name="target_sources" class="context-input" maxlength="3000" placeholder="Paste relevant public HTTPS URLs, one per line, and add any scope that helps interpret the answer."></textarea><small class="field-help">Links are retrieved only when they pass the server’s public HTTPS checks.</small></div></div></details>
        <input type="hidden" name="mode" id="mode" value="standard">
        <div class="privacy-note"><span>◈</span><p><strong>Your answer may be sent to the configured analysis services.</strong><br>Cited public URLs are fetched by this server. Reports are saved in this browser; avoid pasting sensitive personal information.</p></div>
        <button class="button primary analyze-button" type="submit"><span>✳</span> Analyze answer <span class="button-arrow">↗</span></button>
        <div id="analysis-error" class="form-error" role="alert"></div>
      </div>
      <aside class="analyzer-aside"><div class="aside-card"><span class="aside-orbit">◉</span><div class="eyebrow">WHAT YOU’LL GET</div><h3>A clearer picture<br>of every claim.</h3><div class="aside-list"><div><i>✓</i> Claim-by-claim review</div><div><i>✓</i> Source links and retrieval status</div><div><i>✓</i> Transparent score and coverage</div><div><i>✓</i> Exportable evidence report</div></div><div class="aside-foot">No evidence is not the same as evidence against.</div></div><div class="mini-method"><span class="mini-icon">i</span><p>Opinions and predictions are labeled separately. Arithmetic claims get a deterministic calculation check.</p></div></aside>
    </form>`;
}

function renderHistory(filterText = '', filterStatus = 'ALL') {
  const items = reports(); const q = filterText.toLowerCase();
  const visible = items.filter(r => {
    const text = `${r.title || ''} ${(r.claims || []).map(c => c.original_text).join(' ')}`.toLowerCase();
    const searchMatch = text.includes(q);
    const statusMatch = filterStatus === 'ALL' || (r.claims || []).some(c => c.final_status === filterStatus);
    return searchMatch && statusMatch;
  });
  return `<div class="page-head"><div><div class="eyebrow"><span class="eyebrow-line"></span> LOCAL LIBRARY</div><h1>Analysis history</h1><p class="lead">Your saved reports, kept in this browser.</p></div><button class="button primary" data-action="new-analysis">＋ New analysis <span class="button-arrow">↗</span></button></div>
    ${sampleBanner(items)}
    <section class="panel history-panel"><div class="history-toolbar"><label class="search-box"><span>⌕</span><input id="history-search" type="search" placeholder="Search reports or claims…" value="${escapeHtml(filterText)}"></label><select id="history-filter" aria-label="Filter history by status"><option value="ALL" ${filterStatus==='ALL'?'selected':''}>All statuses</option>${['SUPPORTED','CONTRADICTED','UNVERIFIED','NEEDS_CONTEXT'].map(s => `<option value="${s}" ${filterStatus===s?'selected':''}>${statusLabel(s)}</option>`).join('')}</select><button class="button ghost danger-ghost" data-action="clear-history" ${items.length ? '' : 'disabled'}>Clear history</button></div>
    ${visible.length ? `<div class="history-table"><div class="table-head"><span>ANALYSIS</span><span>DATE</span><span>CLAIMS</span><span>EVIDENCE SUPPORT SCORE</span><span></span></div>${visible.map(r => `<div class="history-row"><button class="history-title" data-open-report="${escapeHtml(r.id)}"><span class="recent-file">▤</span><span><strong>${escapeHtml(r.title || 'Untitled analysis')} ${isSampleReport(r) ? '<span class="sample-pill">SAMPLE</span>' : ''}</strong><small>${escapeHtml((r.claims || []).length ? `${(r.claims || []).length} claims analyzed` : 'No claims')}</small></span></button><span class="table-date">${fmtDate(r.created_at)}</span><span class="table-count">${(r.claims || []).length}</span><span class="table-support">${escapeHtml(scoreMetric(r.metrics))}</span><button class="icon-button delete-report" data-delete-report="${escapeHtml(r.id)}" aria-label="Delete ${escapeHtml(r.title)}">⌫</button></div>`).join('')}</div>` : `<div class="empty-state compact"><div class="empty-illustration"><span>⌕</span></div><h3>${items.length ? 'No matching reports' : 'No saved reports yet'}</h3><p>${items.length ? 'Try another search or status filter.' : 'Completed analyses will appear here on this device.'}</p>${items.length ? '' : '<button class="button secondary" data-action="new-analysis">Start an analysis →</button>'}</div>`}
    <div class="privacy-footnote"><span>◈</span> History uses this browser’s local storage. Clearing browser data removes these reports.</div></section>`;
}

function renderIntelligence() {
  const data = collectHistory();
  const riskRows = data.potentialRisk.slice(0, 8);
  const patterns = [
    ['Contradicted claims', data.factual.filter(c => c.final_status === 'CONTRADICTED').length, 'Retrieved evidence was assessed as conflicting with the claim.'],
    ['Unverified factual claims', data.factual.filter(c => c.final_status === 'UNVERIFIED').length, 'Available evidence was not enough to support or contradict the claim.'],
    ['Needs-context claims', data.factual.filter(c => c.final_status === 'NEEDS_CONTEXT').length, 'A subject, timeframe, or definition is missing or ambiguous.'],
    ['Contradicted numerical claims', data.factual.filter(c => c.final_status === 'CONTRADICTED' && c.numbers?.length).length, 'Contradicted claims that include extracted numbers.'],
    ['Conflicting evidence assessments', data.factual.filter(c => (c.evidence || []).some(e => e.relationship === 'supports') && (c.evidence || []).some(e => e.relationship === 'contradicts')).length, 'A claim has evidence assessed on both sides.']
  ];
  const enoughPatternData = data.items.length >= 2 && data.factual.length >= 3;
  return `<div class="page-head"><div><div class="eyebrow"><span class="eyebrow-line"></span> HALLUCINATION INTELLIGENCE</div><h1>Review signals across answers</h1><p class="lead">Find recurring evidence gaps and contradictions in your saved analyses. These are review signals, not a probability that an answer is hallucinated.</p></div><button class="button primary" data-action="new-analysis">＋ Analyze an answer</button></div>
    ${sampleBanner(data.items)}
    <section class="stats-grid intelligence-stats">${statCard('CLAIMS REVIEWED', data.claims.length, '▤', 'quiet', 'Across saved analyses')}${statCard('POTENTIAL RISK FLAGS', data.potentialRisk.length, '⚑', 'amber', 'Contradicted, unverified, or context gaps')}${statCard('EVIDENCE COVERAGE', data.coverage == null ? '—' : pct(data.coverage), '✓', 'green', data.coverage == null ? 'Not enough evidence to calculate' : `${data.evaluated} of ${data.factual.length} factual claims evaluated`)}${statCard('SOURCE RETRIEVAL', data.webEvidence.length ? pct(data.retrieved / data.webEvidence.length * 100) : '—', '↗', 'blue', data.webEvidence.length ? `${data.retrieved} of ${data.webEvidence.length} evidence references retrieved` : 'No web evidence references')}</section>
    <div class="intelligence-grid"><section class="panel intelligence-panel"><div class="section-heading"><div><div class="eyebrow">OBSERVED PATTERNS</div><h2>Where claims need another look</h2></div></div>${enoughPatternData ? `<div class="pattern-list">${patterns.map(([label,count,description]) => `<div class="pattern-row"><div class="pattern-count">${prettyCount(count)}</div><div><strong>${escapeHtml(label)}</strong><small>${escapeHtml(description)}</small></div><span class="pattern-arrow">→</span></div>`).join('')}</div><p class="panel-footnote">Counts use stored claim statuses and evidence fields. “Contradicted” means a direct conflict was assessed; missing evidence is not treated as proof of falsehood.</p>` : `<div class="pattern-empty">Recurring pattern counts appear after at least two saved analyses contain three or more factual claims in total. Current data: ${data.items.length} analysis${data.items.length === 1 ? '' : 'es'}, ${data.factual.length} factual claims.</div>`}</section>
      <section class="panel intelligence-panel"><div class="section-heading"><div><div class="eyebrow">ANALYSIS TREND</div><h2>Recent claim distribution</h2></div></div>${renderTrendChart(data.items)}<div class="chart-legend"><span><i class="legend-supported"></i>Supported</span><span><i class="legend-contradicted"></i>Contradicted</span><span><i class="legend-unverified"></i>Unverified</span><span><i class="legend-context"></i>Needs context</span></div></section></div>
    <section class="panel flagged-panel"><div class="section-heading"><div><div class="eyebrow">CLAIM-LEVEL SIGNALS</div><h2>Recent claims to review</h2></div><button class="text-button" data-action="go-history">Open history <span>→</span></button></div>${riskRows.length ? `<div class="flagged-list">${riskRows.map(claim => { const risk = riskSignal(claim); return `<button class="flagged-row" data-open-report="${escapeHtml(claim._report.id)}"><span class="flag-icon ${risk.tone}">⚑</span><span class="flag-copy"><strong>${escapeHtml(claim.original_text)}</strong><small>${escapeHtml(claim._report.title || 'Analysis')} · ${fmtDate(claim._report.created_at)}</small></span><span class="risk-badge ${risk.tone}">${escapeHtml(risk.label)}</span>${statusBadge(claim.final_status)}</button>`; }).join('')}</div>` : `<div class="empty-state compact"><div class="empty-illustration"><span>✓</span></div><h3>No review signals in saved claims</h3><p>When a saved factual claim is contradicted, unverified, or needs context, it will appear here.</p></div>`}</section>
    <div class="privacy-footnote"><span>◈</span> Trend and pattern counts include only reports saved in this browser.</div>`;
}

function renderTrendChart(items) {
  const rows = items.slice(0, 7).reverse();
  if (!rows.length) return `<div class="chart-empty">Run an analysis to create a history trend.</div>`;
  return `<div class="trend-chart" role="img" aria-label="Claim status distribution for the seven most recent saved analyses">${rows.map(report => {
    const claims = (report.claims || []).filter(claim => claim.classification === 'FACTUAL');
    const total = claims.length;
    const counts = Object.fromEntries(['SUPPORTED','CONTRADICTED','UNVERIFIED','NEEDS_CONTEXT'].map(status => [status, claims.filter(c => c.final_status === status).length]));
    const label = report.title || 'Untitled analysis';
    return `<div class="trend-row"><span class="trend-label" title="${escapeHtml(label)}">${escapeHtml(label.length > 24 ? `${label.slice(0,21)}…` : label)}</span><div class="trend-bar" aria-label="${total} factual claims">${total ? `<i class="supported-segment" style="width:${counts.SUPPORTED / total * 100}%"></i><i class="contradicted-segment" style="width:${counts.CONTRADICTED / total * 100}%"></i><i class="unverified-segment" style="width:${counts.UNVERIFIED / total * 100}%"></i><i class="context-segment" style="width:${counts.NEEDS_CONTEXT / total * 100}%"></i>` : '<i class="empty-segment"></i>'}</div><span class="trend-total">${total}</span></div>`;
  }).join('')}</div>`;
}

function renderSources(filterText = '', filterState = 'ALL') {
  const data = collectHistory(); const query = filterText.trim().toLowerCase();
  const visible = data.sources.filter(source => {
    const text = `${source.title} ${source.domain} ${source.entries.map(e => e._claim?.original_text || '').join(' ')}`.toLowerCase();
    const textMatch = text.includes(query);
    const stateMatch = filterState === 'ALL' || source.entries.some(e => filterState === 'RETRIEVED' ? e.retrieval_status === 'CONTENT_RETRIEVED' : e.retrieval_status !== 'CONTENT_RETRIEVED');
    return textMatch && stateMatch;
  });
  const retrievedSources = data.sources.filter(source => source.entries.some(e => e.retrieval_status === 'CONTENT_RETRIEVED')).length;
  return `<div class="page-head"><div><div class="eyebrow"><span class="eyebrow-line"></span> SOURCE INTELLIGENCE</div><h1>Sources &amp; trust</h1><p class="lead">Inspect source references, page retrieval, and the claims each source was connected to. Source counts are descriptive and do not assign trust scores.</p></div><button class="button secondary" data-action="go-history">Analysis history →</button></div>
    ${sampleBanner(data.items)}
    <section class="stats-grid source-stats">${statCard('UNIQUE SOURCES', data.sources.length, '◈', 'blue', 'Distinct HTTPS URLs in saved claims')}${statCard('PAGES RETRIEVED', retrievedSources, '↗', 'green', 'Sources with readable page content')}${statCard('SOURCE REFERENCES', data.webEvidence.length, '▤', 'quiet', 'Evidence references across claims')}${statCard('NOT RETRIEVED', data.webEvidence.length - data.retrieved, '◌', 'amber', 'Includes snippets, blocks, or retrieval errors')}</section>
    <section class="panel source-table-panel"><div class="history-toolbar source-toolbar"><label class="search-box"><span>⌕</span><input id="source-search" type="search" placeholder="Search sources, domains, or claims…" value="${escapeHtml(filterText)}"></label><select id="source-filter" aria-label="Filter by page retrieval"><option value="ALL" ${filterState === 'ALL' ? 'selected' : ''}>All retrieval states</option><option value="RETRIEVED" ${filterState === 'RETRIEVED' ? 'selected' : ''}>Page retrieved</option><option value="OTHER" ${filterState === 'OTHER' ? 'selected' : ''}>Not retrieved</option></select></div>
    ${visible.length ? `<div class="source-table"><div class="source-table-head"><span>Source</span><span>Claims</span><span>Page retrieval</span><span>Latest analysis</span></div>${visible.map(source => `<details class="source-entry"><summary><span class="source-primary"><strong>${escapeHtml(source.title)}</strong><small>${escapeHtml(source.domain)} · ${escapeHtml(sourceRoleLabel(source.entries[0]))}</small></span><span>${source.entries.length}</span><span>${source.retrieved} / ${source.mentions} retrieved</span><span>${fmtDate(source.latest)}</span></summary><div class="source-detail"><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">Open source ↗</a><p class="source-role-note">Source role indicators use an explicit stored primary-source flag when present. Institutional-domain suffixes describe the URL only; they do not establish source quality or claim accuracy.</p><div class="source-claim-list">${source.entries.map(item => `<article><div>${statusBadge(item._claim?.final_status || 'UNVERIFIED')} <span class="retrieval-tag ${item.retrieval_status === 'CONTENT_RETRIEVED' ? 'retrieved' : 'snippet'}">${escapeHtml(String(item.retrieval_status || 'UNKNOWN').replaceAll('_',' ').toLowerCase())}</span><span class="source-kind-tag">${escapeHtml(sourceRoleLabel(item))}</span></div><p>${escapeHtml(item._claim?.original_text || 'Claim text unavailable')}</p><small>${escapeHtml(item._report?.title || 'Saved analysis')} · ${fmtDate(item._report?.created_at)}${item.publication_date ? ` · Published ${escapeHtml(item.publication_date)}` : ''}</small>${item.assessment_reason ? `<small class="source-assessment">${escapeHtml(item.assessment_reason)}</small>` : ''}</article>`).join('')}</div></div></details>`).join('')}</div>` : `<div class="empty-state compact"><div class="empty-illustration"><span>◈</span></div><h3>${data.sources.length ? 'No matching sources' : 'No saved source references yet'}</h3><p>${data.sources.length ? 'Try another search or retrieval filter.' : 'Saved reports with actual HTTPS evidence references will appear here. Search must be configured for web sources.'}</p>${data.sources.length ? '' : '<button class="button secondary" data-action="new-analysis">Start an analysis →</button>'}</div>`}</section>
    <div class="privacy-footnote"><span>◈</span> A retrieved page only means readable content was fetched; it does not by itself establish source quality or claim accuracy.</div>`;
}

function bindSources() {
  let timer;
  $('#source-search')?.addEventListener('input', event => { clearTimeout(timer); const q = event.target.value; const state = $('#source-filter').value; timer = setTimeout(() => { $('#view').innerHTML = renderSources(q,state); bindSources(); const input = $('#source-search'); input.focus(); input.setSelectionRange(q.length,q.length); }, 120); });
  $('#source-filter')?.addEventListener('change', event => { const q = $('#source-search').value; $('#view').innerHTML = renderSources(q,event.target.value); bindSources(); });
}

function normalizedClaim(text) { return String(text || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(); }
function polarityShape(text) {
  const expanded = String(text || '').toLowerCase().replace(/\b(?:isn't|aren't|wasn't|weren't|doesn't|didn't|won't|don't|can't)\b/g, ' not').replace(/\bcannot\b/g, ' not ');
  const normalized = normalizedClaim(expanded);
  const negative = /\b(?:not|never|no)\b/.test(normalized);
  const base = normalized.replace(/\b(?:not|never|no)\b/g, ' ').replace(/\b(?:is|are|was|were|does|did|do|can|will)\b/g, ' ').replace(/\bhas\b/g, 'have').replace(/\s+/g, ' ').trim();
  return { base, negative };
}

function renderComparison(leftId = '', rightId = '') {
  const items = reports();
  if (items.length < 2) return `<div class="page-head"><div><div class="eyebrow"><span class="eyebrow-line"></span> ANSWER COMPARISON</div><h1>Compare AI answers</h1><p class="lead">Compare two saved analyses. Analyze each answer separately, then inspect shared claims, differences, and evidence coverage.</p></div></div>${sampleBanner(items)}<section class="panel compare-empty"><div class="empty-state"><div class="empty-illustration"><span>⇄</span></div><h3>Two saved reports are needed</h3><p>Run an analysis for each answer. Agreement between models does not establish that a claim is true.</p><button class="button primary" data-action="new-analysis">Analyze an answer →</button></div></section>`;
  const a = items.find(item => item.id === leftId) || items[0];
  const b = items.find(item => item.id === rightId && item.id !== a.id) || items.find(item => item.id !== a.id) || items[1];
  const claimsA = (a.claims || []).filter(c => c.classification === 'FACTUAL');
  const claimsB = (b.claims || []).filter(c => c.classification === 'FACTUAL');
  const key = claim => normalizedClaim(claim.original_text);
  const byKeyA = new Map(claimsA.map(claim => [key(claim), claim]));
  const byKeyB = new Map(claimsB.map(claim => [key(claim), claim]));
  const shared = claimsA.filter(claim => byKeyB.has(key(claim)));
  const uniqueA = claimsA.filter(claim => !byKeyB.has(key(claim)));
  const uniqueB = claimsB.filter(claim => !byKeyA.has(key(claim)));
  const usedB = new Set();
  const possibleOpposites = [];
  for (const claimA of uniqueA) {
    const shapeA = polarityShape(claimA.original_text);
    const match = uniqueB.find(claimB => !usedB.has(claimB.claim_id) && polarityShape(claimB.original_text).base === shapeA.base && polarityShape(claimB.original_text).negative !== shapeA.negative);
    if (match) { usedB.add(match.claim_id); possibleOpposites.push([claimA, match]); }
  }
  const coverage = report => { const claims = (report.claims || []).filter(c => c.classification === 'FACTUAL'); const evaluated = claims.filter(c => ['SUPPORTED','CONTRADICTED'].includes(c.final_status)).length; return claims.length ? evaluated / claims.length * 100 : null; };
  const coverageA = coverage(a); const coverageB = coverage(b);
  const coverageMessage = coverageA == null || coverageB == null ? 'Coverage is not calculable for one or both reports.'
    : coverageA === coverageB ? 'Both reports have the same evidence coverage.'
    : `${escapeHtml(coverageA > coverageB ? (a.title || 'First analysis') : (b.title || 'Second analysis'))} has higher evidence coverage. This means more factual claims were evaluated; it does not mean the answer is more accurate.`;
  const reportOption = (report, selected) => `<option value="${escapeHtml(report.id)}" ${selected ? 'selected' : ''}>${isSampleReport(report) ? '[SAMPLE] ' : ''}${escapeHtml(report.title || 'Untitled analysis')} · ${escapeHtml(fmtDate(report.created_at))}</option>`;
  const claimLine = (claim, report) => `<div class="compare-claim"><p>${escapeHtml(claim.original_text)}</p><div>${statusBadge(claim.final_status)}<small>${escapeHtml(report.title || 'Analysis')}</small></div><small class="compare-reason">${escapeHtml(claim.reasoning || 'No explanation stored.')}</small></div>`;
  return `<div class="page-head"><div><div class="eyebrow"><span class="eyebrow-line"></span> ANSWER COMPARISON</div><h1>Compare AI answers</h1><p class="lead">Compare claim overlap and evidence coverage across two saved analysis reports.</p></div></div>
    ${sampleBanner(items)}
    <section class="panel compare-picker"><div class="field-grid"><div class="field"><label for="compare-left">First analysis</label><select id="compare-left">${items.map(item => reportOption(item,item.id === a.id)).join('')}</select></div><div class="field"><label for="compare-right">Second analysis</label><select id="compare-right">${items.map(item => reportOption(item,item.id === b.id)).join('')}</select></div></div><p class="compare-note">Claim overlap is based on normalized exact wording. Opposite-wording matches are review cues, not semantic proof. Multiple AI answers agreeing does not prove a claim.</p></section>
    <section class="compare-overview">${metricTile('SHARED CLAIMS', shared.length)}${metricTile('ONLY IN FIRST', uniqueA.length)}${metricTile('ONLY IN SECOND', uniqueB.length)}${metricTile('POSSIBLE OPPOSITE WORDING', possibleOpposites.length)}</section>
    <div class="compare-grid"><section class="panel compare-panel"><div class="eyebrow">EVIDENCE COVERAGE</div><h2>${escapeHtml(a.title || 'First analysis')}</h2><div class="compare-coverage">${pct(coverageA)}</div><p>${(a.claims || []).filter(c => ['SUPPORTED','CONTRADICTED'].includes(c.final_status)).length} of ${(a.claims || []).filter(c => c.classification === 'FACTUAL').length} factual claims evaluated</p></section><section class="panel compare-panel"><div class="eyebrow">EVIDENCE COVERAGE</div><h2>${escapeHtml(b.title || 'Second analysis')}</h2><div class="compare-coverage">${pct(coverageB)}</div><p>${(b.claims || []).filter(c => ['SUPPORTED','CONTRADICTED'].includes(c.final_status)).length} of ${(b.claims || []).filter(c => c.classification === 'FACTUAL').length} factual claims evaluated</p></section></div><p class="coverage-comparison-note">${coverageMessage}</p>
    <section class="panel compare-results"><div class="section-heading"><div><div class="eyebrow">CLAIMS SHARED BY BOTH</div><h2>Evidence status side by side</h2></div></div>${shared.length ? `<div class="compare-claim-list">${shared.map(claimA => { const claimB = byKeyB.get(key(claimA)); return `<article class="shared-claim"><h3>${escapeHtml(claimA.original_text)}</h3><div class="shared-status-grid">${claimLine(claimA,a)}${claimLine(claimB,b)}</div>${claimA.final_status !== claimB.final_status ? '<p class="status-difference">These reports assigned different statuses. Review their separate evidence snapshots.</p>' : ''}</article>`; }).join('')}</div>` : `<p class="compare-empty-note">No exact-wording shared factual claims were found.</p>`}</section>
    <div class="compare-grid"><section class="panel compare-results"><div class="eyebrow">POSSIBLE OPPOSITE WORDING</div><h2>Review possible disagreements</h2>${possibleOpposites.length ? possibleOpposites.map(([claimA,claimB]) => `<article class="shared-claim"><div class="shared-status-grid">${claimLine(claimA,a)}${claimLine(claimB,b)}</div><p class="status-difference">Similar normalized wording has opposite negation markers. Confirm the subject and meaning before treating this as a disagreement.</p></article>`).join('') : '<p class="compare-empty-note">No claims with matching wording and opposite negation were detected.</p>'}</section><section class="panel compare-results"><div class="eyebrow">UNIQUE FACTUAL CLAIMS</div><h2>Claims found in one answer</h2><div class="unique-claims"><div><strong>First answer</strong>${uniqueA.length ? uniqueA.slice(0,8).map(claim => claimLine(claim,a)).join('') : '<small>No unique factual claims.</small>'}</div><div><strong>Second answer</strong>${uniqueB.length ? uniqueB.slice(0,8).map(claim => claimLine(claim,b)).join('') : '<small>No unique factual claims.</small>'}</div></div></section></div>
    <div class="privacy-footnote"><span>◈</span> Evidence coverage measures evaluated claims, not answer accuracy. Each report keeps its own evidence snapshot.</div>`;
}

function bindComparison() {
  const update = () => { const a = $('#compare-left')?.value; const b = $('#compare-right')?.value; $('#view').innerHTML = renderComparison(a,b); bindComparison(); };
  $('#compare-left')?.addEventListener('change', update);
  $('#compare-right')?.addEventListener('change', update);
}

function renderResults(report) {
  const metrics = report.metrics || {};
  const totalClaims = metrics.total_claims ?? report.claims?.length ?? 0;
  const score = scoreMetric(metrics);
  const cards = (report.claims || []).map((claim, index) => { const risk = riskSignal(claim); return `<article class="claim-card" id="claim-${escapeHtml(claim.claim_id)}"><div class="claim-top"><div class="claim-number">${String(index+1).padStart(2,'0')}</div><div class="claim-main"><div class="claim-tags"><span class="type-tag">${escapeHtml(claim.claim_type || claim.classification)}</span>${statusBadge(claim.final_status)}${risk ? `<span class="risk-badge ${risk.tone}" title="${escapeHtml(risk.detail)}">${escapeHtml(risk.label)}</span>` : ''}</div><h3>${escapeHtml(claim.original_text)}</h3><p class="claim-reason">${escapeHtml(claim.reasoning || 'No additional reasoning available.')}</p></div><button class="claim-toggle" aria-expanded="false" aria-label="Show evidence and reasoning">⌄</button></div><div class="claim-details" hidden>
        ${renderReasoningTrace(claim)}
        ${risk ? `<div class="detail-note risk-explanation"><strong>Why this claim is flagged</strong><p>${escapeHtml(risk.detail)} ${claim.reasoning ? escapeHtml(claim.reasoning) : ''}</p></div>` : ''}
        ${claim.ambiguity_notes?.length ? `<div class="detail-note"><strong>Context needed</strong><p>${claim.ambiguity_notes.map(escapeHtml).join('<br>')}</p></div>` : ''}
        ${claim.logical_notes?.length ? `<div class="detail-note"><strong>Reasoning checks</strong><p>${claim.logical_notes.map(escapeHtml).join('<br>')}</p></div>` : ''}
        ${claim.arithmetic ? `<div class="math-check"><span class="math-symbol">∑</span><div><strong>Deterministic arithmetic check</strong><p>${escapeHtml(claim.arithmetic.expression)} = ${escapeHtml(claim.arithmetic.expected)}${claim.arithmetic.correct ? '' : ` · claim states ${escapeHtml(claim.arithmetic.stated)}`}</p><small>Checks the calculation only, not any real-world premises.</small></div></div>` : ''}
        ${claim.evidence?.length ? `<div class="evidence-heading">EVIDENCE <span>${claim.evidence.length} source${claim.evidence.length === 1 ? '' : 's'}</span></div><div class="evidence-list">${claim.evidence.map(renderEvidence).join('')}</div>` : `<div class="no-evidence"><span>◌</span><div><strong>No usable evidence was attached to this claim.</strong><p>${report.live_verification_available ? 'The search or comparison service may have returned no usable material.' : 'Configure the optional search and comparison keys to enable live evidence review.'}</p></div></div>`}
        ${claim.extraction_warnings?.length ? `<p class="detail-warning">${claim.extraction_warnings.map(escapeHtml).join(' ')}</p>` : ''}
      </div></article>`; }).join('');
  return `<div class="results-top"><button class="back-link" data-action="back-from-results">← Back</button><div class="result-actions"><button class="button secondary small-button" data-action="copy-report">⧉ Copy summary</button><button class="button primary small-button" data-action="export-pdf">↓ Export PDF</button></div></div>
    <section class="report-heading"><div><div class="eyebrow"><span class="eyebrow-line"></span> EVIDENCE REVIEW <span class="report-date">${fmtDate(report.created_at)}</span></div><h1>${escapeHtml(report.title || 'Analysis report')} ${isSampleReport(report) ? '<span class="sample-pill">DEMO FIXTURE</span>' : ''}</h1>${report.input?.question ? `<p class="report-question">Original question: ${escapeHtml(report.input.question)}</p>` : ''}</div><div class="report-state"><span class="report-dot"></span> Analysis complete</div></section>
    ${isSampleReport(report) ? sampleBanner([report]) : ''}
    ${report.warnings?.length ? `<div class="warning-banner"><span>i</span><div><strong>Some checks were unavailable</strong><p>${report.warnings.map(escapeHtml).join(' ')}</p></div></div>` : ''}
    <section class="score-grid corrected-score-grid"><article class="score-card main-score"><div class="score-label">EVIDENCE SUPPORT SCORE <span class="info-mark" title="Supported claims divided by supported plus contradicted claims.">i</span></div><div class="score-value score-text">${escapeHtml(score)}</div><div class="score-caption">Supported ÷ (supported + contradicted)</div></article><article class="score-card coverage-score"><div class="score-label">CLAIM COVERAGE</div><div class="score-value">${pct(metrics.coverage_percent)}</div><div class="score-caption">${prettyCount(metrics.evaluated_factual_claims)} evaluated factual claims ÷ ${prettyCount(metrics.factual_claims)} factual claims</div></article></section>
    <p class="score-disclaimer">This percentage measures the proportion of evaluated factual claims that received supporting evidence rather than contradictory evidence. It is NOT the probability that the entire answer is true, and it does not measure the model's confidence.</p>
    <details class="score-method"><summary>How is this score calculated?</summary><p><strong>Evidence Support Score</strong> = Supported Claims ÷ (Supported Claims + Contradicted Claims) × 100. Unverified claims, needs-context claims, opinions, predictions, and instructions are excluded.</p><p><strong>Claim coverage</strong> = Evaluated Factual Claims ÷ Total Extracted Factual Claims × 100. It is a separate metric from the Evidence Support Score.</p>${metrics.evidence_support_score_percent == null && metrics.evidence_support_percent == null ? '<p class="score-unavailable">Not enough evidence to calculate a score.</p>' : ''}</details>
    <section class="analysis-count-grid" aria-label="Analysis claim counts">${metricTile('TOTAL EXTRACTED CLAIMS', prettyCount(totalClaims))}${metricTile('TOTAL FACTUAL CLAIMS', prettyCount(metrics.factual_claims))}${metricTile('SUPPORTED CLAIMS', prettyCount(metrics.supported))}${metricTile('CONTRADICTED CLAIMS', prettyCount(metrics.contradicted))}${metricTile('UNVERIFIED CLAIMS', prettyCount(metrics.unverified))}${metricTile('NEEDS-CONTEXT CLAIMS', prettyCount(metrics.needs_context))}${metricTile('EXCLUDED NON-FACTUAL', prettyCount(metrics.excluded_claims))}${metricTile('EVALUATED FACTUAL', prettyCount(metrics.evaluated_factual_claims))}${metricTile('CLAIM COVERAGE', pct(metrics.coverage_percent))}</section>
    <section class="report-body"><details class="panel relationship-panel" open><summary><span><span class="eyebrow">SIGNATURE FEATURE</span><strong>TruthLens Claim Relationship Map</strong></span><span class="map-summary">${report.claim_relationship_map?.relationship_count ?? 0} detected links</span></summary><p class="map-description">Connections are derived from repeated wording, negation patterns, shared retrieved source URLs, and explicit inference language. They are potential relationships for review, not truth judgments.</p>${renderClaimRelationshipMap(report.claim_relationship_map, report.claims || [])}</details><div class="section-heading claims-heading"><div><div class="eyebrow">THE DETAILS</div><h2>Claim-by-claim review <span class="muted-count">${(report.claims || []).length}</span></h2></div><button class="text-button" data-action="toggle-claims">Expand all <span>⌄</span></button></div><div class="claim-list">${cards || '<div class="empty-state compact"><h3>No claims were extracted</h3></div>'}</div>
    <div class="limitations"><span class="limit-icon">◈</span><div><strong>How to read this report</strong><p>Statuses describe the evidence retrieved and reviewed for this analysis; they do not guarantee absolute truth. Search snippets alone are not treated as verified page content. Opinions and predictions are excluded from factual scoring. A missing source is not evidence that a claim is false.</p></div></div>
    <div class="report-bottom"><button class="button secondary" data-action="new-analysis">＋ Analyze another answer</button><button class="text-button" data-action="back-from-results">Return to dashboard →</button></div></section>`;
}

function renderEvidence(e) {
  const state = e.retrieval_status || 'SEARCH_RESULT_ONLY';
  const isRetrieved = state === 'CONTENT_RETRIEVED';
  const url = typeof e.url === 'string' && e.url.startsWith('https://') ? e.url : '';
  const excerpt = isRetrieved || e.is_sample_fixture ? e.excerpt : (e.snippet || e.retrieval_note || 'No source excerpt available.');
  const relation = String(e.relationship || 'source').toLowerCase();
  const relationLabel = relation === 'supports' ? 'Supporting clause' : relation === 'contradicts' ? 'Contradicting clause' : 'Source context';
  const clause = url ? `<a class="evidence-clause ${escapeHtml(relation)}" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" title="Open the original source context"><span>${relationLabel} ↗</span>${escapeHtml(excerpt)}</a>` : `<p class="evidence-clause ${escapeHtml(relation)}"><span>${relationLabel}</span>${escapeHtml(excerpt)}</p>`;
  const assessment = e.assessment_reason ? (url ? `<a class="evidence-relation evidence-relation-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(relation)} · ${escapeHtml(e.assessment_reason)} ↗</a>` : `<small class="evidence-relation">${escapeHtml(relation)} · ${escapeHtml(e.assessment_reason)}</small>`) : '';
  return `<article class="evidence-item"><div class="evidence-source-mark">↗</div><div class="evidence-copy"><div class="evidence-title-row">${url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(e.title || e.domain || 'Source')}</a>` : `<strong>${escapeHtml(e.title || e.domain || 'Source')}</strong>`}<span class="retrieval-tag ${isRetrieved ? 'retrieved' : 'snippet'}">${isRetrieved ? 'Page retrieved' : escapeHtml(state.replaceAll('_',' ').toLowerCase())}</span>${e.is_sample_fixture ? '<span class="source-kind-tag">Demo citation</span>' : e.citation_provided_by_user ? '<span class="source-kind-tag">User citation</span>' : ''}<span class="source-kind-tag">${escapeHtml(sourceRoleLabel(e))}</span></div><small class="evidence-domain">${escapeHtml(e.domain || 'Unknown domain')}${e.publication_date ? ` <span>·</span> ${escapeHtml(e.publication_date)}` : ''}</small>${clause}${assessment}</div></article>`;
}

function renderTrailEvidence(item) {
  const url = typeof item.url === 'string' && item.url.startsWith('https://') ? item.url : '';
  const excerpt = item.excerpt || item.snippet || item.retrieval_note || 'No excerpt is stored.';
  const relation = String(item.relationship || 'source').toLowerCase();
  const label = relation === 'supports' ? 'Supporting clause' : relation === 'contradicts' ? 'Contradicting clause' : 'Source context';
  const clause = url ? `<a class="trail-evidence-clause ${escapeHtml(relation)}" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" title="Open original source context"><span>${label} ↗</span>${escapeHtml(excerpt)}</a>` : `<p class="trail-evidence-clause ${escapeHtml(relation)}"><span>${label}</span>${escapeHtml(excerpt)}</p>`;
  return `<div><span class="retrieval-tag ${item.retrieval_status === 'CONTENT_RETRIEVED' ? 'retrieved' : 'snippet'}">${escapeHtml(String(item.retrieval_status || 'UNKNOWN').replaceAll('_',' ').toLowerCase())}</span>${item.is_sample_fixture ? '<span class="source-kind-tag">Demo citation</span>' : item.citation_provided_by_user ? '<span class="source-kind-tag">User citation</span>' : ''}${url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.title || item.domain || 'Source')} ↗</a>` : `<strong>${escapeHtml(item.title || 'Source')}</strong>`}<small>${escapeHtml(item.domain || 'No domain')} · ${escapeHtml(item.relationship || 'not assessed')}</small>${clause}</div>`;
}

function renderAboutEvidenceTrail() {
  const report = reports()[0];
  if (!report) return `<section class="panel about-evidence-trail"><div class="section-heading"><div><div class="eyebrow">LATEST SAVED REPORT</div><h2>Evidence trail</h2></div></div><div class="empty-state compact"><h3>No saved report yet</h3><p>Run an analysis or load the sample run to see claim statuses and citations here.</p><div class="welcome-actions"><button class="button secondary" data-action="new-analysis">Start an analysis →</button>${sampleButton()}</div></div></section>`;
  const claims = (report.claims || []).slice(0, 6);
  return `<section class="panel about-evidence-trail"><div class="section-heading"><div><div class="eyebrow">LATEST SAVED REPORT ${isSampleReport(report) ? '<span class="sample-pill">DEMO FIXTURE</span>' : ''}</div><h2>Evidence trail · ${escapeHtml(report.title || 'Untitled analysis')}</h2><p class="lead">${fmtDate(report.created_at)} · ${claims.length} of ${(report.claims || []).length} claims shown</p></div><button class="text-button" data-open-report="${escapeHtml(report.id)}">Open full report →</button></div>${claims.length ? `<div class="about-trail-list">${claims.map(claim => `<article class="about-trail-item"><div class="about-trail-head"><strong>${escapeHtml(claim.original_text)}</strong>${statusBadge(claim.final_status)}${riskSignal(claim) ? `<span class="risk-badge ${riskSignal(claim).tone}">${escapeHtml(riskSignal(claim).label)}</span>` : ''}</div><p>${escapeHtml(claim.reasoning || 'No explanation stored.')}</p>${claim.evidence?.length ? `<div class="about-trail-sources">${claim.evidence.map(renderTrailEvidence).join('')}</div>` : '<small class="about-trail-empty">No evidence was attached to this claim.</small>'}</article>`).join('')}</div>` : '<p class="about-trail-empty">No claims were stored in this report.</p>'}</section>`;
}

function renderReasoningTrace(claim) {
  const stages = Array.isArray(claim.reasoning_trace) ? claim.reasoning_trace : [];
  return `<details class="trace-details"><summary><span class="trace-spark">✳</span><span><strong>TRUTHLENS REASONING TRACE</strong><small>Concise decision record from observable analysis data</small></span></summary>${stages.length ? `<ol class="trace-timeline">${stages.map((item, index) => `<li class="trace-stage"><span class="trace-index">${String(index + 1).padStart(2,'0')}</span><div class="trace-stage-body"><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.summary)}</p>${item.details?.length ? `<ul>${item.details.map(detail => `<li>${escapeHtml(detail)}</li>`).join('')}</ul>` : ''}</div></li>`).join('')}</ol>` : '<p class="trace-empty">This saved report predates stored trace data.</p>'}<p class="trace-disclaimer">This trace shows evidence and deterministic checks used for the result; it does not expose or claim to reproduce hidden model reasoning.</p></details>`;
}

function renderClaimRelationshipMap(data, claims) {
  const nodes = data?.nodes?.length ? data.nodes : claims.map(claim => ({ claim_id: claim.claim_id, text: claim.original_text, status: claim.final_status }));
  const edges = data?.edges || [];
  if (!nodes.length) return '<p class="map-empty">No claims were available to map.</p>';
  const width = 930, rowHeight = 86, height = Math.max(90, Math.ceil(nodes.length / 2) * rowHeight + 10), nodeWidth = 420, nodeHeight = 60;
  const positions = new Map(nodes.map((node,index) => [node.claim_id, { x: 24 + (index % 2) * 458, y: 12 + Math.floor(index / 2) * rowHeight, cx: 24 + (index % 2) * 458 + nodeWidth/2, cy: 12 + Math.floor(index / 2) * rowHeight + nodeHeight/2 }]));
  const edgeSvg = edges.map(edge => {
    const from = positions.get(edge.from_claim_id), to = positions.get(edge.to_claim_id); if (!from || !to) return '';
    return `<line class="map-edge ${escapeHtml(edge.type)}" x1="${from.cx}" y1="${from.cy}" x2="${to.cx}" y2="${to.cy}"><title>${escapeHtml(edge.label)}</title></line>`;
  }).join('');
  const nodeSvg = nodes.map((node,index) => {
    const p = positions.get(node.claim_id); const text = String(node.text || '').length > 53 ? `${String(node.text).slice(0,50)}…` : node.text;
    return `<g class="map-node-svg" role="button" tabindex="0" data-focus-claim="${escapeHtml(node.claim_id)}" aria-label="Open claim ${index+1}: ${escapeHtml(node.text)}"><rect x="${p.x}" y="${p.y}" width="${nodeWidth}" height="${nodeHeight}" rx="9"></rect><text class="map-node-id" x="${p.x+14}" y="${p.y+19}">${escapeHtml(node.claim_id)} · ${escapeHtml(statusLabel(node.status))}</text><text class="map-node-text" x="${p.x+14}" y="${p.y+41}">${escapeHtml(text)}</text></g>`;
  }).join('');
  const message = edges.length ? '' : `<p class="map-empty">${escapeHtml(data?.empty_message || 'No duplicate, possible contradiction, shared-source, or related-claim relationship was established from these claims.')}</p>`;
  const relationList = edges.length ? `<ul class="map-relations">${edges.map(edge => `<li><button data-focus-claim="${escapeHtml(edge.from_claim_id)}">${escapeHtml(edge.from_claim_id)} ↔ ${escapeHtml(edge.to_claim_id)}: ${escapeHtml(edge.label)}${edge.evidence?.length ? ` (${edge.evidence.map(item=>typeof item==='string'?item:item.title).map(escapeHtml).join(', ')})` : ''}</button></li>`).join('')}</ul>` : '';
  return `<div class="relationship-map-wrap"><svg class="relationship-map" viewBox="0 0 ${width} ${height}" role="group" aria-label="Map of ${nodes.length} extracted claims and ${edges.length} data-derived relationships">${edgeSvg}${nodeSvg}</svg></div>${message}${relationList}<div class="map-legend"><span><i class="legend-line duplicate"></i>Duplicate</span><span><i class="legend-line potential-contradiction"></i>Potential contradiction</span><span><i class="legend-line shared-evidence"></i>Shared evidence</span><span><i class="legend-line related"></i>Related wording</span><span><i class="legend-line possible-dependency"></i>Possible dependency</span></div>`;
}

function renderBenchmarks() {
  if (!lastBenchmark) return `<div class="page-head"><div><div class="eyebrow"><span class="eyebrow-line"></span> CONTROLLED TESTING</div><h1>Benchmark lab</h1><p class="lead">Evaluate the engine against independently labeled, versioned evidence fixtures.</p></div></div><section class="benchmark-intro panel"><div class="bench-symbol">▥</div><div><h2>Run the controlled fixture set</h2><p>Every eligible example has a ground-truth label, rationale, and fixed evidence fixture. Excluded opinions, predictions, and instructions are counted separately. No live web search is used here.</p><div class="bench-meta"><span>◷ Versioned dataset</span><span>▤ Four status classes</span><span>◈ Fixed synthetic evidence</span></div><button class="button primary" data-action="run-benchmark" id="run-benchmark">Run benchmark <span class="button-arrow">↗</span></button></div></section><section class="benchmark-principles"><div><span>01</span><strong>Independent ground truth</strong><p>Labels and rationales are assigned in the fixture dataset, separately from predictions.</p></div><div><span>02</span><strong>Multiclass metrics</strong><p>One-versus-rest precision, recall, F1, macro scores, and a confusion matrix.</p></div><div><span>03</span><strong>Preliminary results</strong><p>A small fixture set checks software behavior; it does not estimate real-world accuracy.</p></div></section>`;
  const b = lastBenchmark;
  const m = b.metrics;
  return `<div class="page-head"><div><div class="eyebrow"><span class="eyebrow-line"></span> CONTROLLED TESTING</div><h1>Benchmark results</h1><p class="lead">${escapeHtml(b.dataset_name)} · ${escapeHtml(b.dataset_version)} · ${escapeHtml(b.dataset_date)}</p></div><button class="button secondary" data-action="run-benchmark">↻ Run again</button></div><div class="warning-banner benchmark-warning"><span>i</span><div><strong>Limited benchmark dataset — results are preliminary and not representative of real-world accuracy.</strong><p>${escapeHtml(b.description)}</p></div></div><section class="benchmark-metrics">${metricTile('DATASET SIZE', `${m.dataset_size} cases`)}${metricTile('EVALUATED', m.evaluated)}${metricTile('ACCURACY', pct(m.accuracy))}${metricTile('CORRECT', m.correct_predictions)}${metricTile('INCORRECT', m.incorrect_predictions)}${metricTile('EXCLUDED', m.excluded_examples)}${metricTile('MACRO PRECISION', pct(m.macro.precision))}${metricTile('MACRO RECALL', pct(m.macro.recall))}${metricTile('MACRO F1', pct(m.macro.f1))}</section><section class="panel benchmark-table-panel"><div class="section-heading"><div><div class="eyebrow">CASE RESULTS</div><h2>Ground truth and engine predictions</h2></div><span class="bench-caption">${m.correct_predictions} / ${m.evaluated} evaluated predictions correct</span></div><div class="benchmark-cases">${b.cases.map(c => `<article class="benchmark-case"><div class="case-pass ${c.pass===null?'neutral':c.pass?'pass':'fail'}">${c.pass===null?'—':c.pass?'✓':'×'}</div><div class="case-main"><strong>${escapeHtml(c.test_id)} · ${escapeHtml(c.original_claim)}</strong><small>${escapeHtml(c.claim_category)} · ${escapeHtml(c.ground_truth_rationale)}</small><small class="case-fixture">Expected relationship: ${escapeHtml(c.expected_evidence_relationship)}${c.evidence_fixture?.length ? ` · Fixture: ${c.evidence_fixture.map(f=>`${f.source_type}: ${f.excerpt}`).map(escapeHtml).join(' | ')}` : ' · No evidence fixture'}</small>${c.exclusion_reason ? `<small class="case-fixture">Excluded: ${escapeHtml(c.exclusion_reason)}</small>` : ''}${c.evaluation_eligibility && !c.pass ? `<small class="case-failure">Prediction explanation: ${escapeHtml(c.explanation)}</small>` : ''}</div><div class="case-outcomes"><span>Ground truth ${statusBadge(c.ground_truth_status)}</span><span>Prediction ${statusBadge(c.predicted_status)}</span></div></article>`).join('')}</div><div class="per-class-wrap"><h3>One-versus-rest class metrics <small>zero denominators are N/A; macro averages defined class metrics</small></h3>${renderClassMetrics(m.per_class)}</div><div class="matrix-wrap"><h3>Confusion matrix <small>rows = predicted · columns = ground truth</small></h3>${renderMatrix(m.confusion_matrix)}</div><details class="methodology-details"><summary>Benchmark methodology</summary><p>${escapeHtml(b.methodology)}</p><p>Ground-truth statuses: Supported means fixture evidence directly supports the claim; Contradicted means direct conflict; Unverified means insufficient evidence; Needs context means reliable evaluation requires additional context.</p><p>Excluded examples are reported separately and do not enter accuracy, precision, recall, F1, or the confusion matrix.</p></details></section>`;
}
function metricTile(label, value) { return `<article class="metric-tile"><span>${label}</span><strong>${value}</strong></article>`; }
function renderClassMetrics(perClass) { const labels = Object.keys(perClass || {}); return `<table class="matrix class-metrics"><thead><tr><th>Status</th><th>Precision</th><th>Recall</th><th>F1</th><th>Predicted</th><th>Ground truth</th></tr></thead><tbody>${labels.map(label=>`<tr><th>${escapeHtml(statusLabel(label))}</th><td>${pct(perClass[label].precision)}</td><td>${pct(perClass[label].recall)}</td><td>${pct(perClass[label].f1)}</td><td>${perClass[label].predicted}</td><td>${perClass[label].ground_truth}</td></tr>`).join('')}</tbody></table>`; }
function renderMatrix(matrix) { const labels = Object.keys(matrix); return `<table class="matrix"><thead><tr><th>Predicted ↓ / Ground truth →</th>${labels.map(l=>`<th>${escapeHtml(statusLabel(l))}</th>`).join('')}</tr></thead><tbody>${labels.map(row=>`<tr><th>${escapeHtml(statusLabel(row))}</th>${labels.map(col=>`<td>${matrix[row][col]}</td>`).join('')}</tr>`).join('')}</tbody></table>`; }

function renderAbout() {
  return `<div class="page-head"><div><div class="eyebrow"><span class="eyebrow-line"></span> ABOUT TRUTHLENS</div><h1>Evidence before certainty.</h1><p class="lead">An answer reliability tool that explains what it can verify—and what it can’t.</p></div></div><section class="about-hero panel"><div class="about-hero-copy"><div class="eyebrow">THE PROBLEM</div><h2>Fluent answers can still<br>miss the facts.</h2><p>TruthLens turns a generated answer into a set of inspectable claims. It connects evidence to each claim, shows how the source was retrieved, and keeps gaps visible.</p></div><div class="about-orbit"><span class="orbit-ring"></span><span class="orbit-center">◉</span><span class="orbit-dot">✓</span><span class="orbit-dot two">?</span></div></section><div class="about-grid"><article class="panel about-card"><div class="eyebrow">THE WORKFLOW</div><h2>From answer to evidence trail</h2><div class="workflow-list">${['Input and validation','Claim extraction','Arithmetic and context checks','Search and page retrieval','Evidence comparison','Status and deterministic scoring'].map((step,i)=>`<div class="workflow-item"><span>${String(i+1).padStart(2,'0')}</span><strong>${step}</strong><i>→</i></div>`).join('')}</div></article><article class="panel about-card"><div class="eyebrow">THE FOUR STATUSES</div><h2>What each label means</h2><div class="status-explain">${[['SUPPORTED','Relevant evidence directly supports the claim.'],['CONTRADICTED','Relevant evidence directly conflicts with the claim.'],['UNVERIFIED','Available evidence is not enough to decide.'],['NEEDS_CONTEXT','The statement needs a timeframe or clearer meaning.']].map(([s,t])=>`<div>${statusBadge(s)}<p>${t}</p></div>`).join('')}</div></article></div>${renderAboutEvidenceTrail()}<section class="responsible panel"><span class="responsible-icon">◈</span><div><div class="eyebrow">RESPONSIBLE USE</div><h2>Evidence is a window, not a verdict on truth.</h2><p>Sources can be incomplete, outdated, or wrong. Search ranking is not proof; a snippet is not a retrieved page. TruthLens avoids treating missing evidence as contradiction. Use the report to guide further checking, especially for important decisions.</p><div class="limitation-chips"><span>Not a guarantee of truth</span><span>No fabricated sources</span><span>Local history by default</span></div></div></section><div class="about-config"><h3>Optional service configuration</h3><p>Set <code>SEARCH_API_KEY</code> and <code>OPENAI_API_KEY</code> on the server to enable live search and evidence comparison. The API key values are never sent to your browser. User-cited pages can be fetched. Without both keys, automatic evidence comparison is unavailable and factual web claims stay Unverified; local arithmetic checks still work.</p></div>`;
}

function renderRoute() {
  const [routePart, queryString = ''] = location.hash.replace(/^#/, '').split('?');
  const route = routePart || 'dashboard'; const routeParams = new URLSearchParams(queryString); const view = $('#view');
  if (route.startsWith('report/')) {
    currentAnalysis = reports().find(r => r.id === route.slice(7)) || currentAnalysis;
    setActiveNav('results'); view.innerHTML = currentAnalysis ? renderResults(currentAnalysis) : `<div class="empty-state"><h3>Report not found</h3><button class="button secondary" data-action="go-history">Open history</button></div>`;
    return;
  }
  setActiveNav(route);
  const html = route === 'analyze' ? renderAnalyzer()
    : route === 'intelligence' ? renderIntelligence()
    : route === 'sources' ? renderSources(routeParams.get('query') || '')
    : route === 'compare' ? renderComparison()
    : route === 'history' ? renderHistory()
    : route === 'benchmarks' ? renderBenchmarks()
    : route === 'about' ? renderAbout()
    : renderDashboard();
  view.innerHTML = html;
  if (route === 'analyze') bindAnalyzer();
  if (route === 'sources') bindSources();
  if (route === 'compare') bindComparison();
  if (route === 'history') bindHistory();
  view.focus({ preventScroll: true });
}

function bindAnalyzer() {
  const form = $('#analysis-form'); const answer = $('#answer'); const counter = $('#char-count');
  answer?.addEventListener('input', () => counter.textContent = `${answer.value.length.toLocaleString()} / 24,000`);
  form?.addEventListener('invalid', event => { event.target.closest('details')?.setAttribute('open', ''); }, true);
  document.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => {
    document.querySelectorAll('[data-mode]').forEach(b => { b.classList.toggle('active', b === button); b.setAttribute('aria-pressed', String(b === button)); });
    $('#mode').value = button.dataset.mode;
  }));
  form?.addEventListener('submit', async event => {
    event.preventDefault();
    const error = $('#analysis-error'); error.textContent = '';
    if (!answer.value.trim()) { error.textContent = 'Paste an answer before starting the analysis.'; answer.focus(); return; }
    const submit = $('.analyze-button'); submit.disabled = true; submit.innerHTML = '<span class="spinner"></span> Reviewing claims and available evidence…';
    try {
      const payload = Object.fromEntries(new FormData(form).entries());
      payload.context = String(payload.target_sources || '').trim();
      delete payload.target_sources;
      const response = await fetch('/api/analyze', { method: 'POST', headers: { 'content-type':'application/json' }, body: JSON.stringify(payload) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Analysis request failed.');
      const current = reports(); saveReports([data, ...current.filter(r => r.id !== data.id)]); currentAnalysis = data;
      toast('Analysis complete. Report saved on this device.'); location.hash = `#report/${data.id}`; renderRoute();
    } catch (err) { error.textContent = err.message || 'Could not analyze this answer. Please try again.'; submit.disabled = false; submit.innerHTML = '<span>✳</span> Analyze answer <span class="button-arrow">↗</span>'; }
  });
}

async function loadSampleRun(button) {
  const previousLabel = button?.textContent;
  if (button) { button.disabled = true; button.textContent = 'Loading sample…'; }
  try {
    const response = await fetch('/sample-run.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('The sample fixture could not be loaded.');
    const fixture = await response.json();
    if (fixture.is_sample !== true || !Array.isArray(fixture.claims)) throw new Error('The sample fixture format is invalid.');
    const report = {
      ...fixture,
      id: 'sample-run-nasa-facts-v1',
      created_at: new Date().toISOString(),
      is_sample: true,
      metrics: computeSampleMetrics(fixture.claims)
    };
    const current = reports();
    saveReports([report, ...current.filter(item => item.id !== report.id)]);
    if (currentAnalysis?.id === report.id) currentAnalysis = report;
    toast('Sample run added to this browser. Fixture data is labeled in reports and totals.');
    renderRoute();
  } catch (error) {
    toast(error.message || 'The sample run could not be loaded.', true);
    if (button?.isConnected) { button.disabled = false; button.textContent = previousLabel || 'Load Sample Run'; }
  }
}

function bindHistory() {
  let timer;
  $('#history-search')?.addEventListener('input', event => { clearTimeout(timer); const q = event.target.value; const status = $('#history-filter').value; timer = setTimeout(() => { const el = $('#view'); el.innerHTML = renderHistory(q,status); bindHistory(); const input = $('#history-search'); input.focus(); input.setSelectionRange(q.length,q.length); }, 120); });
  $('#history-filter')?.addEventListener('change', event => { const q = $('#history-search').value; $('#view').innerHTML = renderHistory(q,event.target.value); bindHistory(); });
}

async function runBenchmarkAction(button) {
  if (button) { button.disabled = true; button.textContent = 'Running controlled cases…'; }
  try { const response = await fetch('/api/benchmarks/run',{method:'POST'}); const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Benchmark could not run.'); lastBenchmark = data; renderRoute(); }
  catch (e) { toast(e.message, true); if (button) { button.disabled=false; button.textContent='Run benchmark'; } }
}

function buildSummary(report) {
  const m = report.metrics || {};
  const lines = [`TruthLens AI — ${report.title || 'Analysis report'}`, `Date: ${fmtDate(report.created_at)}`, `Evidence Support Score: ${scoreMetric(m)}`, `Claim coverage: ${pct(m.coverage_percent)}`, `Total extracted: ${m.total_claims ?? report.claims?.length ?? 0} · Factual: ${m.factual_claims||0} · Supported: ${m.supported||0} · Contradicted: ${m.contradicted||0} · Unverified: ${m.unverified||0} · Needs context: ${m.needs_context||0} · Excluded: ${m.excluded_claims||0} · Evaluated factual: ${m.evaluated_factual_claims||0}`, `Score meaning: This percentage measures the proportion of evaluated factual claims that received supporting evidence rather than contradictory evidence. It is NOT the probability that the entire answer is true, and it does not measure the model's confidence.`, ''];
  if (report.input?.answer) lines.push('Original AI-generated answer:', report.input.answer, '');
  for (const c of report.claims || []) {
    lines.push(`[${statusLabel(c.final_status)}] ${c.original_text}`, c.reasoning || '');
    const signal = riskSignal(c); if (signal) lines.push(`Hallucination review signal: ${signal.label} — ${signal.detail}`);
    for (const item of c.reasoning_trace || []) lines.push(`  ${item.title}: ${item.summary}`);
    for (const e of c.evidence || []) lines.push(`  - ${e.title} (${e.domain}) ${e.url || ''} — ${e.retrieval_status}${e.relationship ? ` · ${e.relationship}` : ''}${e.publication_date ? ` · Published ${e.publication_date}` : ''}`, e.assessment_reason || '');
    lines.push('');
  }
  lines.push('Claim relationships:');
  const edges = report.claim_relationship_map?.edges || [];
  if (edges.length) edges.forEach(edge => lines.push(`- ${edge.from_claim_id} ↔ ${edge.to_claim_id}: ${edge.label}`));
  else lines.push(report.claim_relationship_map?.empty_message || 'No relationship map data was stored for this report.');
  lines.push('Statuses describe retrieved evidence and do not guarantee absolute truth.'); return lines.join('\n');
}

async function exportPdf() {
  if (!currentAnalysis) return;
  const button = $('[data-action="export-pdf"]'); const label = button?.textContent;
  if (button) { button.disabled = true; button.textContent = 'Preparing PDF…'; }
  try {
    const response = await fetch('/api/report/pdf', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(currentAnalysis) });
    if (!response.ok) throw new Error('PDF export failed.');
    const blob = await response.blob(); const objectUrl = URL.createObjectURL(blob); const link = document.createElement('a');
    link.href = objectUrl; link.download = 'truthlens-report.pdf'; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(objectUrl), 1000); toast('PDF report downloaded.');
  } catch (e) { toast(e.message || 'PDF export failed.', true); }
  finally { if (button?.isConnected) { button.disabled = false; button.textContent = label || '↓ Export PDF'; } }
}

function downloadCurrentReport(id) {
  const item = reports().find(r => r.id === id); if (!item) { toast('Report not found.', true); return; }
  currentAnalysis = item; location.hash = `#report/${id}`; renderRoute();
}

document.addEventListener('click', async event => {
  const route = event.target.closest('[data-route]'); if (route) { event.preventDefault(); if (route.dataset.sourceSearch) { location.hash = `#sources?query=${encodeURIComponent(route.dataset.sourceSearch)}`; renderRoute(); } else navigate(route.dataset.route); return; }
  const open = event.target.closest('[data-open-report]'); if (open) { downloadCurrentReport(open.dataset.openReport); return; }
  const del = event.target.closest('[data-delete-report]'); if (del) { const id = del.dataset.deleteReport; const report = reports().find(r => r.id === id); if (!report || !window.confirm(`Remove “${report.title || 'Untitled analysis'}” from this device?`)) return; saveReports(reports().filter(r => r.id !== id)); renderRoute(); toast('Report removed from this device.'); return; }
  const toggle = event.target.closest('.claim-toggle'); if (toggle) { const details = toggle.closest('.claim-card').querySelector('.claim-details'); details.hidden = !details.hidden; toggle.setAttribute('aria-expanded', String(!details.hidden)); toggle.textContent = details.hidden ? '⌄' : '⌃'; return; }
  const focusClaim = event.target.closest('[data-focus-claim]'); if (focusClaim) { const card = document.getElementById(`claim-${CSS.escape(focusClaim.dataset.focusClaim)}`); if (!card) return; const details = card.querySelector('.claim-details'); const button = card.querySelector('.claim-toggle'); details.hidden = false; button.setAttribute('aria-expanded','true'); button.textContent='⌃'; card.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }); button.focus({ preventScroll:true }); return; }
  const action = event.target.closest('[data-action]')?.dataset.action; if (!action) return;
  if (action === 'new-analysis') navigate('analyze');
  if (action === 'go-history') navigate('history');
  if (action === 'back-from-results') navigate('dashboard');
  if (action === 'load-sample-run') { await loadSampleRun(event.target.closest('[data-action]')); return; }
  if (action === 'remove-sample-run') {
    const samples = reports().filter(isSampleReport);
    if (!samples.length || !window.confirm('Remove the sample run from this browser? Your real analyses will stay saved.')) return;
    saveReports(reports().filter(item => !isSampleReport(item)));
    if (currentAnalysis && isSampleReport(currentAnalysis)) currentAnalysis = null;
    toast('Sample run removed from this browser.'); renderRoute(); return;
  }
  if (action === 'clear-history') { if (!reports().length || !window.confirm('Clear all saved TruthLens reports from this browser?')) return; saveReports([]); toast('Local report history cleared.'); renderRoute(); }
  if (action === 'copy-report') { try { await navigator.clipboard.writeText(buildSummary(currentAnalysis)); toast('Report summary copied.'); } catch { toast('Clipboard access was unavailable.', true); } }
  if (action === 'export-pdf') exportPdf();
  if (action === 'run-benchmark') runBenchmarkAction(event.target.closest('[data-action]'));
  if (action === 'toggle-claims') { const cards = [...document.querySelectorAll('.claim-details')]; const expand = cards.some(c => c.hidden); cards.forEach((c,i) => { c.hidden = !expand; const b = c.closest('.claim-card').querySelector('.claim-toggle'); b.setAttribute('aria-expanded',String(expand)); b.textContent=expand?'⌃':'⌄'; }); event.target.closest('[data-action]').innerHTML = expand ? 'Collapse all <span>⌃</span>' : 'Expand all <span>⌄</span>'; }
});

document.addEventListener('keydown', event => {
  const node = event.target.closest?.('.map-node-svg[role="button"]');
  if (node && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); node.click(); }
});

window.addEventListener('hashchange', renderRoute);
renderRoute();
fetch('/api/health').then(r => r.json()).then(data => {
  const el = $('#service-status'); if (!el) return;
  if (data.search_configured && data.comparison_configured) { el.textContent = 'Live verification ready'; el.previousElementSibling.className = 'status-dot live'; }
  else { el.textContent = 'Live services not configured'; el.previousElementSibling.className = 'status-dot'; }
}).catch(() => { const el=$('#service-status'); if (el) el.textContent='Server connection unavailable'; });
