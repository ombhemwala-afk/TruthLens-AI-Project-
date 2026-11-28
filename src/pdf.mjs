function ascii(value) {
  return String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, '-').replace(/[^\x20-\x7E]/g, '?');
}
function pdfEscape(value) { return ascii(value).replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)'); }
function wrap(value, width = 88) {
  const words = ascii(value).split(/\s+/); const lines = []; let line = '';
  for (const word of words) {
    if ((line + ' ' + word).trim().length > width && line) { lines.push(line); line = word; }
    else line = (line + ' ' + word).trim();
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

function reviewSignal(claim) {
  if (claim.classification !== 'FACTUAL') return null;
  if (claim.final_status === 'CONTRADICTED') return 'Contradictory evidence was assessed for this claim.';
  if (claim.final_status === 'NEEDS_CONTEXT') return 'The claim needs a clearer subject, timeframe, or definition.';
  if (claim.final_status === 'UNVERIFIED') {
    const evidence = claim.evidence ?? [];
    const hasBothSides = evidence.some(item => item.relationship === 'supports') && evidence.some(item => item.relationship === 'contradicts');
    return hasBothSides ? 'Retrieved evidence was assessed on both sides.' : evidence.length ? 'Available evidence was not enough for a supported or contradicted result.' : 'No usable evidence was attached to this factual claim.';
  }
  return null;
}

export function reportText(report) {
  const lines = ['TRUTHLENS AI — EVIDENCE REPORT', `Analysis: ${report.title || 'Untitled'}`, `Date: ${report.created_at || new Date().toISOString()}`];
  if (report.input?.question) lines.push(`Question: ${report.input.question}`);
  const metrics = report.metrics ?? {};
  const score = metrics.evidence_support_score_percent ?? metrics.evidence_support_percent ?? null;
  lines.push('', 'SUMMARY', `Evidence Support Score: ${score == null ? 'Not enough evidence to calculate a score.' : score + '%'}`, 'This is the proportion of evaluated factual claims with supporting rather than contradictory evidence. It is NOT the probability that the entire answer is true, and it does not measure the model\'s confidence.', `Claim coverage: ${metrics.coverage_percent == null ? 'Not enough factual claims to calculate coverage.' : metrics.coverage_percent + '%'}`, `Total extracted claims: ${metrics.total_claims ?? report.claims?.length ?? 0}`, `Total factual claims: ${metrics.factual_claims ?? 0}`, `Supported claims: ${metrics.supported ?? 0}`, `Contradicted claims: ${metrics.contradicted ?? 0}`, `Unverified claims: ${metrics.unverified ?? 0}`, `Needs-context claims: ${metrics.needs_context ?? 0}`, `Excluded non-factual claims: ${metrics.excluded_claims ?? 0}`, `Evaluated factual claims: ${metrics.evaluated_factual_claims ?? ((metrics.supported ?? 0) + (metrics.contradicted ?? 0))}`);
  if (report.input?.answer) lines.push('', 'ORIGINAL AI-GENERATED ANSWER', report.input.answer);
  lines.push('', 'CLAIMS');
  for (const c of report.claims ?? []) {
    lines.push('', `[${c.final_status}] ${c.original_text}`, c.reasoning || 'No additional reasoning available.');
    const signal = reviewSignal(c);
    if (signal) lines.push(`Hallucination review signal: ${signal}`);
    for (const note of c.ambiguity_notes ?? []) lines.push(`Context note: ${note}`);
    for (const note of c.logical_notes ?? []) lines.push(`Reasoning check: ${note}`);
    for (const item of c.reasoning_trace ?? []) lines.push(`Reasoning trace — ${item.title}: ${item.summary}`);
    for (const e of c.evidence ?? []) lines.push(`- ${e.title} (${e.domain || 'local'}) — ${e.retrieval_status}${e.relationship ? ` — ${e.relationship}` : ''}${e.publication_date ? ` — Published ${e.publication_date}` : ''}${e.is_primary_source ? ' — Primary-source flag' : ''}${e.url ? ` — ${e.url}` : ''}`, e.assessment_reason || '', e.excerpt || e.snippet || '');
  }
  lines.push('', 'CLAIM RELATIONSHIPS');
  const relationships = report.claim_relationship_map;
  if (relationships?.edges?.length) {
    for (const edge of relationships.edges) lines.push(`${edge.from_claim_id} ↔ ${edge.to_claim_id}: ${edge.label}${edge.evidence?.length ? ` (${edge.evidence.map(item => typeof item === 'string' ? item : item.title).join(', ')})` : ''}`);
  } else lines.push(relationships?.empty_message || 'No relationship map was available for this saved report.');
  lines.push('', 'EVIDENCE SUPPORT SCORE DISCLAIMER', 'This percentage measures the proportion of evaluated factual claims that received supporting evidence rather than contradictory evidence. It is NOT the probability that the entire answer is true, and it does not measure the model\'s confidence.', 'Formula: Supported Claims / (Supported Claims + Contradicted Claims) × 100. Unverified, needs-context, opinion, prediction, and instruction claims are excluded.', 'Coverage formula: Evaluated Factual Claims / Total Extracted Factual Claims × 100.', '', 'LIMITATIONS', 'Statuses describe the evidence retrieved and inspected for this analysis. They are not a guarantee of absolute truth. Search snippets are not treated as retrieved page content. Arithmetic checks validate calculations only.');
  return lines.flatMap(line => wrap(line));
}

export function buildPdf(report) {
  const lines = reportText(report); const pages = [];
  for (let i = 0; i < lines.length; i += 48) pages.push(lines.slice(i, i + 48));
  if (!pages.length) pages.push(['TRUTHLENS AI — EVIDENCE REPORT']);
  const objects = [];
  const add = value => { objects.push(value); return objects.length; };
  const catalogId = add('');
  const pagesId = add('');
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds = [];
  for (const pageLines of pages) {
    const commands = ['BT', '/F1 9 Tf', '48 748 Td', '12 TL'];
    for (const line of pageLines) commands.push(`(${pdfEscape(line)}) Tj`, 'T*');
    commands.push('ET');
    const stream = commands.join('\n');
    const contentId = add(`<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream`);
    const pageId = add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  }
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((obj, index) => { offsets.push(Buffer.byteLength(pdf, 'ascii')); pdf += `${index + 1} 0 obj\n${obj}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'ascii');
}
