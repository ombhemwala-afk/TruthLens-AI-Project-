import { randomUUID } from 'node:crypto';

export const STATUS = Object.freeze({
  SUPPORTED: 'SUPPORTED', CONTRADICTED: 'CONTRADICTED',
  UNVERIFIED: 'UNVERIFIED', NEEDS_CONTEXT: 'NEEDS_CONTEXT',
  EXCLUDED: 'EXCLUDED'
});

const opinionPattern = /\b(i think|in my opinion|best|worst|beautiful|boring|more fun|should|prefer|amazing|awful)\b/i;
const predictionPattern = /\b(will|might|may|could|going to|tomorrow|next (?:week|month|year)|by \d{4})\b/i;
const instructionPattern = /^(?:please\s+)?(?:do|make|write|create|use|try|consider|remember|avoid|never|always|imagine|let's)\b/i;
const ambiguityPattern = /\b(this|that|it|they|he|she|fastest|largest|best|biggest|most popular|currently|recently|soon|many|several|better)\b/i;
const configuredSecret = value => {
  const normalized = String(value ?? '').trim();
  return Boolean(normalized) && !/^your_.+_here$/i.test(normalized);
};

function cleanSentence(s) { return s.trim().replace(/^(?:[-*•]\s*|\d+[.)]\s*)/, '').trim(); }
function splitAtomic(text) {
  const sentences = text.replace(/\r/g, '').split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9"'])/u);
  const output = [];
  for (const sentence of sentences) {
    // Split only clear contrast clauses; preserve the exact input fragment otherwise.
    const parts = sentence.split(/\s*;\s*|,\s+(?=but\b|whereas\b|while\b)/i);
    for (const part of parts) { const c = cleanSentence(part); if (c) output.push(c); }
  }
  return output.slice(0, 30);
}

function classify(text) {
  if (instructionPattern.test(text)) return 'INSTRUCTION';
  if (opinionPattern.test(text)) return 'OPINION';
  if (predictionPattern.test(text)) return 'PREDICTION';
  return 'FACTUAL';
}

function parseNumber(n) { return Number(String(n).replaceAll(',', '')); }

export function checkArithmetic(text) {
  const patterns = [
    { re: /(?:sum of\s+)([\d,]+(?:\.\d+)?)\s+and\s+([\d,]+(?:\.\d+)?)\s+(?:is|equals|=)\s+([\d,]+(?:\.\d+)?)/i, op: (a,b) => a+b, symbol: '+' },
    { re: /([\d,]+(?:\.\d+)?)\s*\+\s*([\d,]+(?:\.\d+)?)\s*=\s*([\d,]+(?:\.\d+)?)/, op: (a,b) => a+b, symbol: '+' },
    { re: /([\d,]+(?:\.\d+)?)\s+plus\s+([\d,]+(?:\.\d+)?)\s+(?:is|equals)\s+([\d,]+(?:\.\d+)?)/i, op: (a,b) => a+b, symbol: '+' },
    { re: /(?:difference between\s+)([\d,]+(?:\.\d+)?)\s+and\s+([\d,]+(?:\.\d+)?)\s+(?:is|equals)\s+([\d,]+(?:\.\d+)?)/i, op: (a,b) => Math.abs(a-b), symbol: '−' },
    { re: /([\d,]+(?:\.\d+)?)\s*-\s*([\d,]+(?:\.\d+)?)\s*=\s*([\d,]+(?:\.\d+)?)/, op: (a,b) => a-b, symbol: '−' },
    { re: /([\d,]+(?:\.\d+)?)\s+(?:times|multiplied by)\s+([\d,]+(?:\.\d+)?)\s+(?:is|equals)\s+([\d,]+(?:\.\d+)?)/i, op: (a,b) => a*b, symbol: '×' },
    { re: /([\d,]+(?:\.\d+)?)\s*\*\s*([\d,]+(?:\.\d+)?)\s*=\s*([\d,]+(?:\.\d+)?)/, op: (a,b) => a*b, symbol: '×' },
    { re: /([\d,]+(?:\.\d+)?)\s*\/\s*([\d,]+(?:\.\d+)?)\s*=\s*([\d,]+(?:\.\d+)?)/, op: (a,b) => a/b, symbol: '÷' }
  ];
  for (const p of patterns) {
    const m = text.match(p.re);
    if (!m) continue;
    const a = parseNumber(m[1]), b = parseNumber(m[2]), stated = parseNumber(m[3]);
    if (![a,b,stated].every(Number.isFinite) || (p.symbol === '÷' && b === 0)) return null;
    const expected = p.op(a,b);
    return { expression: `${a} ${p.symbol} ${b}`, expected, stated, correct: Math.abs(expected-stated) < 1e-9 };
  }
  return null;
}

export function extractClaims(answer) {
  const citationUrls = [];
  const tokenized = String(answer ?? '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi, (_, _label, url) => {
      const index = citationUrls.push(url) - 1;
      return ` TLURL${index} `;
    })
    .replace(/https?:\/\/[^\s<>"')\]]+/gi, raw => {
      const url = raw.replace(/[.,!?;:]+$/, '');
      const suffix = raw.slice(url.length);
      const index = citationUrls.push(url) - 1;
      return ` TLURL${index} ${suffix}`;
    });
  const fragments = splitAtomic(tokenized).map(fragment => {
    const indices = [...fragment.matchAll(/\bTLURL(\d+)\b/g)].map(match => Number(match[1]));
    return {
      originalText: fragment.replace(/\bTLURL\d+\b/g, ' ').replace(/\s+/g, ' ').trim().replace(/\s+([.!?])/g, '$1'),
      citation_urls: [...new Set(indices.map(index => citationUrls[index]).filter(Boolean))]
    };
  }).filter(fragment => fragment.originalText && !/^(?:sources?|citations?|references?)\s*:?$/i.test(fragment.originalText));
  return fragments.map(({ originalText, citation_urls }, i) => {
    const classification = classify(originalText);
    const arithmetic = classification === 'FACTUAL' ? checkArithmetic(originalText) : null;
    const ambiguityNotes = classification === 'FACTUAL' && ambiguityPattern.test(originalText)
      ? ['The statement may need a defined subject, comparison, timeframe, or other context.'] : [];
    const entities = [...new Set((originalText.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*/g) ?? []).filter(x => x.length > 1))];
    const dates = originalText.match(/\b(?:\d{4}-\d{2}-\d{2}|(?:19|20)\d{2}|today|yesterday|tomorrow|next week|next month)\b/gi) ?? [];
    const numbers = originalText.match(/\b\d[\d,]*(?:\.\d+)?%?\b/g) ?? [];
    const logicalNotes = [];
    if (/\b(?:causes?|caused|leads? to|results? in|proves? that)\b/i.test(originalText)) logicalNotes.push('Causal wording needs evidence that distinguishes causation from correlation.');
    if (/\b(?:therefore|thus|hence|because|since)\b/i.test(originalText)) logicalNotes.push('Check whether the stated premise actually supports the conclusion.');
    if (/\b(?:all|every|always|never|none)\b/i.test(originalText)) logicalNotes.push('Absolute wording may be broader than the available evidence.');
    return {
      claim_id: `c${String(i+1).padStart(3, '0')}`,
      original_text: originalText,
      citation_urls,
      claim_type: arithmetic ? 'ARITHMETIC' : classification,
      classification,
      entities, dates, numbers,
      ambiguity_notes: ambiguityNotes,
      logical_notes: logicalNotes,
      extraction_warnings: [],
      arithmetic,
      evidence: [],
      reasoning: '',
      recommended_status: null,
      final_status: classification === 'FACTUAL' ? STATUS.UNVERIFIED : STATUS.EXCLUDED
    };
  });
}

export function computeMetrics(claims) {
  const factual = claims.filter(c => c.classification === 'FACTUAL');
  const opinions = claims.filter(c => c.classification === 'OPINION').length;
  const predictions = claims.filter(c => c.classification === 'PREDICTION').length;
  const instructions = claims.filter(c => c.classification === 'INSTRUCTION').length;
  const count = status => factual.filter(c => c.final_status === status).length;
  const supported = count(STATUS.SUPPORTED), contradicted = count(STATUS.CONTRADICTED);
  const unverified = count(STATUS.UNVERIFIED), needsContext = count(STATUS.NEEDS_CONTEXT);
  const evaluated = supported + contradicted;
  return {
    total_claims: claims.length,
    factual_claims: factual.length,
    excluded_claims: opinions + predictions + instructions,
    opinion_claims: opinions,
    prediction_claims: predictions,
    instruction_claims: instructions,
    supported, contradicted, unverified, needs_context: needsContext,
    evaluated_factual_claims: evaluated,
    evidence_support_score_percent: evaluated ? round2(supported / evaluated * 100) : null,
    coverage_percent: factual.length ? round2(evaluated / factual.length * 100) : null
  };
}

export function benchmarkMetrics(cases) {
  const expectedStatus = c => c.expected_status ?? c.ground_truth_status ?? c.expected;
  const eligible = cases.filter(c => c.evaluation_eligible !== false && c.evaluation_eligibility !== false && expectedStatus(c) !== STATUS.EXCLUDED);
  const labels = [STATUS.SUPPORTED, STATUS.CONTRADICTED, STATUS.UNVERIFIED, STATUS.NEEDS_CONTEXT];
  const matrix = Object.fromEntries(labels.map(predicted => [predicted, Object.fromEntries(labels.map(expected => [expected, 0]))]));
  for (const c of eligible) {
    const predicted = c.predicted_status ?? c.actual;
    const expected = expectedStatus(c);
    if (matrix[predicted]?.[expected] !== undefined) matrix[predicted][expected]++;
  }
  let correct = 0;
  for (const status of labels) correct += matrix[status][status];
  const perClass = Object.fromEntries(labels.map(status => {
    const tp = matrix[status][status];
    const predicted = labels.reduce((n, expected) => n + matrix[status][expected], 0);
    const groundTruth = labels.reduce((n, prediction) => n + matrix[prediction][status], 0);
    const precision = predicted ? round2(tp / predicted * 100) : null;
    const recall = groundTruth ? round2(tp / groundTruth * 100) : null;
    const f1 = precision != null && recall != null && precision + recall > 0 ? round2(2 * precision * recall / (precision + recall)) : precision === 0 || recall === 0 ? 0 : null;
    return [status, { precision, recall, f1, predicted, ground_truth: groundTruth }];
  }));
  const macro = Object.fromEntries(['precision','recall','f1'].map(metric => {
    const values = Object.values(perClass).map(row => row[metric]).filter(value => value != null);
    return [metric, values.length ? round2(values.reduce((a,b) => a+b,0) / values.length) : null];
  }));
  const excluded = cases.filter(c => c.evaluation_eligible === false || c.evaluation_eligibility === false || expectedStatus(c) === STATUS.EXCLUDED).length;
  return {
    dataset_size: cases.length,
    evaluated: eligible.length,
    correct_predictions: correct,
    incorrect_predictions: eligible.length - correct,
    excluded_examples: excluded,
    accuracy: eligible.length ? round2(correct/eligible.length*100) : null,
    per_class: perClass,
    macro,
    confusion_matrix: matrix
  };
}

export function decideClaim(claim, evidence, assessment, assessmentError = null) {
  if (claim.classification !== 'FACTUAL') return { ...claim, final_status: STATUS.EXCLUDED, reasoning: 'Opinion, prediction, and instruction statements are not scored as ordinary factual claims.' };
  if (claim.arithmetic) {
    const { expression, expected, stated, correct } = claim.arithmetic;
    const result = { evidence_id: `calc-${claim.claim_id}`, title: 'Local arithmetic check', domain: 'TruthLens calculation', url: null, snippet: '', excerpt: `${expression} = ${expected}; the claim states ${stated}.`, retrieval_status: 'LOCAL_CALCULATION', relationship: correct ? 'supports' : 'contradicts', publication_date: null, retrieved_at: new Date().toISOString() };
    const status = correct ? STATUS.SUPPORTED : STATUS.CONTRADICTED;
    return { ...claim, evidence: [result], recommended_status: status, final_status: status, reasoning: `A deterministic calculation gives ${expression} = ${expected}. This checks the arithmetic stated in the claim only; it does not validate any real-world premises.` };
  }
  const addNotes = message => claim.logical_notes?.length ? `${message} Review note: ${claim.logical_notes.join(' ')}` : message;
  if (claim.ambiguity_notes.length) return { ...claim, evidence, recommended_status: STATUS.NEEDS_CONTEXT, final_status: STATUS.NEEDS_CONTEXT, reasoning: addNotes('The claim is underspecified, so a fair evidence comparison needs more context.') };
  if (assessmentError) return { ...claim, evidence, reasoning: addNotes(assessmentError) };
  if (!assessment) return { ...claim, evidence, reasoning: addNotes('No evidence assessment was available. Search results alone do not establish a verdict.') };

  const byId = new Map(evidence.map(e => [e.evidence_id, e]));
  const valid = [];
  for (const item of assessment.evidence_assessments ?? []) {
    const ev = byId.get(item.evidence_id);
    if (!ev || ev.retrieval_status !== 'CONTENT_RETRIEVED') continue;
    if (!['supports','contradicts','neither'].includes(item.relationship)) continue;
    ev.relationship = item.relationship;
    ev.assessment_reason = String(item.reason ?? '').slice(0, 240);
    valid.push(ev);
  }
  const supporting = valid.filter(e => e.relationship === 'supports');
  const contradicting = valid.filter(e => e.relationship === 'contradicts');
  const rationale = String(assessment.summary ?? assessment.rationale ?? '').slice(0, 320);
  const recommended = supporting.length && contradicting.length ? STATUS.UNVERIFIED
    : supporting.length ? STATUS.SUPPORTED
    : contradicting.length ? STATUS.CONTRADICTED
    : STATUS.UNVERIFIED;
  let finalStatus = STATUS.UNVERIFIED;
  let reasoning = rationale || 'Retrieved material did not provide a clear, cited basis for a verdict.';
  if (supporting.length && contradicting.length) {
    reasoning = `Credible retrieved sources were assessed on both sides. The conflict is disclosed rather than collapsed into a single verdict. ${reasoning}`;
  } else {
    const chosen = supporting.length ? supporting : contradicting;
    const domainKey = host => {
      const labels = host.toLowerCase().replace(/^www\./, '').split('.');
      const secondLevelSuffixes = new Set(['co.uk','org.uk','ac.uk','gov.uk','com.au','net.au','org.au','co.nz','com.br','com.mx','co.in','com.in','co.jp']);
      const lastTwo = labels.slice(-2).join('.');
      return labels.slice(-(secondLevelSuffixes.has(lastTwo) ? 3 : 2)).join('.');
    };
    const domains = new Set(chosen.filter(e => e.domain).map(e => domainKey(e.domain)));
    const hasPrimary = chosen.some(e => e.is_primary_source || (e.url && /(?:^|\.)(?:gov|edu|mil|int)(?:\.|$)/i.test(new URL(e.url).hostname)));
    const enoughIndependentEvidence = domains.size >= 2 || (hasPrimary && domains.size >= 1);
    if (chosen.length && enoughIndependentEvidence) finalStatus = recommended;
    else if (chosen.length) reasoning = `A source was cited, but independent confirmation or a clearly primary source was not available, so the claim remains Unverified. ${reasoning}`;
    else if (evidence.some(e => e.retrieval_status === 'SEARCH_RESULT_ONLY')) reasoning = `Only search-result snippets were available; they are not treated as verified page content. ${reasoning}`;
  }
  return { ...claim, evidence, recommended_status: recommended, final_status: finalStatus, reasoning: addNotes(reasoning) };
}

function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }

export function createAnalysis(input, claims, warnings = []) {
  const metrics = computeMetrics(claims);
  return {
    id: randomUUID(), created_at: new Date().toISOString(),
    title: (input.question || claims.find(c => c.classification === 'FACTUAL')?.original_text || 'Untitled analysis').slice(0, 90),
    input: { question: input.question || '', context: input.context || '', answer: input.answer, provider: input.provider || 'Unspecified', mode: input.mode || 'standard' },
    claims, metrics, warnings,
    live_verification_available: configuredSecret(process.env.SEARCH_API_KEY) && configuredSecret(process.env.OPENAI_API_KEY)
  };
}
