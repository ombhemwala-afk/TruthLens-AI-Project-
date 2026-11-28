import test from 'node:test';
import assert from 'node:assert/strict';
import { benchmarkMetrics, checkArithmetic, computeMetrics, decideClaim, extractClaims, STATUS } from '../src/engine.mjs';
import { buildPdf } from '../src/pdf.mjs';
import { benchmarkDataset, BENCHMARK_VERSION, runBenchmark } from '../src/benchmark.mjs';
import { addReasoningTraces, buildClaimRelationships } from '../src/trace.mjs';

const claimsWithStatuses = statuses => statuses.map((status, index) => ({ claim_id: `t${index}`, classification: 'FACTUAL', final_status: status }));
const benchmarkCase = (expected_status, predicted_status, evaluation_eligible = true) => ({ expected_status, predicted_status, evaluation_eligible });

test('extracts claim classes and preserves claim text', () => {
  const claims = extractClaims('Earth revolves around the Sun. Python is the best language. A new planet will be announced tomorrow. Please write a poem.');
  assert.deepEqual(claims.map(c => c.classification), ['FACTUAL','OPINION','PREDICTION','INSTRUCTION']);
  assert.equal(claims[0].original_text, 'Earth revolves around the Sun.');
  assert.equal(claims[1].final_status, STATUS.EXCLUDED);
});

test('splits clear contrast clauses and extracts numbers', () => {
  const claims = extractClaims('The first value is 3, whereas the second value is 8.');
  assert.equal(claims.length, 2);
  assert.deepEqual(claims[0].numbers, ['3']);
});

test('flags causal language and broad absolutes for review', () => {
  const claim = extractClaims('This always causes the result, therefore it proves the theory.')[0];
  assert.ok(claim.logical_notes.some(note => note.includes('causation')));
  assert.ok(claim.logical_notes.some(note => note.includes('premise')));
  assert.ok(claim.logical_notes.some(note => note.includes('Absolute')));
});

test('checks arithmetic deterministically, including mismatch and zero division', () => {
  assert.equal(checkArithmetic('The sum of 25 and 35 is 70').correct, false);
  assert.equal(checkArithmetic('25 + 35 = 60').correct, true);
  assert.equal(checkArithmetic('1 / 0 = 0'), null);
  assert.equal(decideClaim(extractClaims('The sum of 25 and 35 is 70')[0], []).final_status, STATUS.CONTRADICTED);
  assert.equal(decideClaim(extractClaims('25 + 35 = 60')[0], []).final_status, STATUS.SUPPORTED);
});

test('Evidence Support Score is 80% for eight supported and two contradicted', () => {
  const m = computeMetrics(claimsWithStatuses([...Array(8).fill(STATUS.SUPPORTED), ...Array(2).fill(STATUS.CONTRADICTED)]));
  assert.equal(m.evidence_support_score_percent, 80);
  assert.equal(m.evaluated_factual_claims, 10);
});

test('unverified and excluded claims stay out of the score; coverage is separate', () => {
  const claims = [
    ...claimsWithStatuses([...Array(4).fill(STATUS.SUPPORTED), ...Array(2).fill(STATUS.CONTRADICTED), ...Array(3).fill(STATUS.UNVERIFIED)]),
    { classification: 'OPINION', final_status: STATUS.EXCLUDED },
    { classification: 'PREDICTION', final_status: STATUS.EXCLUDED }
  ];
  const m = computeMetrics(claims);
  assert.equal(m.evidence_support_score_percent, 66.67);
  assert.equal(m.coverage_percent, 66.67);
  assert.equal(m.total_claims, 11);
  assert.equal(m.factual_claims, 9);
  assert.equal(m.excluded_claims, 2);
  assert.equal(m.unverified, 3);
});

test('zero denominator has no score and zero coverage is explicit', () => {
  const claims = claimsWithStatuses([STATUS.UNVERIFIED, STATUS.NEEDS_CONTEXT]);
  const m = computeMetrics(claims);
  assert.equal(m.evidence_support_score_percent, null);
  assert.equal(m.coverage_percent, 0);
  assert.equal(computeMetrics(claimsWithStatuses([STATUS.CONTRADICTED, STATUS.CONTRADICTED])).evidence_support_score_percent, 0);
  assert.equal(computeMetrics([]).coverage_percent, null);
});

test('ambiguity and missing evidence do not become contradictions', () => {
  const ambiguous = extractClaims('This is the fastest computer in the world.')[0];
  assert.equal(decideClaim(ambiguous, []).final_status, STATUS.NEEDS_CONTEXT);
  const ordinary = extractClaims('A comet passed Earth in 2024.')[0];
  assert.equal(decideClaim(ordinary, []).final_status, STATUS.UNVERIFIED);
});

test('assessment cannot cite snippets or unknown evidence IDs', () => {
  const claim = extractClaims('A comet passed Earth in 2024.')[0];
  const snippet = { evidence_id: 'e1', retrieval_status: 'SEARCH_RESULT_ONLY', domain: 'example.org', url: 'https://example.org/a' };
  const result = decideClaim(claim, [snippet], { evidence_assessments: [{ evidence_id: 'e1', relationship: 'supports' }, { evidence_id: 'invented', relationship: 'supports' }] });
  assert.equal(result.final_status, STATUS.UNVERIFIED);
});

test('conflicting source relations remain unverified', () => {
  const claim = extractClaims('A comet passed Earth in 2024.')[0];
  const evidence = [
    { evidence_id: 'a', retrieval_status: 'CONTENT_RETRIEVED', domain: 'nasa.gov', url: 'https://nasa.gov/a' },
    { evidence_id: 'b', retrieval_status: 'CONTENT_RETRIEVED', domain: 'esa.int', url: 'https://esa.int/b' }
  ];
  const result = decideClaim(claim, evidence, { evidence_assessments: [
    { evidence_id: 'a', relationship: 'supports' }, { evidence_id: 'b', relationship: 'contradicts' }
  ] });
  assert.equal(result.final_status, STATUS.UNVERIFIED);
});

test('support verdict needs independent retrieved sources or a primary source', () => {
  const claim = extractClaims('A comet passed Earth in 2024.')[0];
  const assessmentFor = evidence => ({ evidence_assessments: evidence.map(e => ({ evidence_id: e.evidence_id, relationship: 'supports' })) });
  const oneWeak = [{ evidence_id: 'a', retrieval_status: 'CONTENT_RETRIEVED', domain: 'news.test', url: 'https://news.test/a' }];
  assert.equal(decideClaim(claim, oneWeak, assessmentFor(oneWeak)).final_status, STATUS.UNVERIFIED);
  const samePublisher = [
    { evidence_id: 'a', retrieval_status: 'CONTENT_RETRIEVED', domain: 'www.example.org', url: 'https://www.example.org/a' },
    { evidence_id: 'b', retrieval_status: 'CONTENT_RETRIEVED', domain: 'science.example.org', url: 'https://science.example.org/b' }
  ];
  assert.equal(decideClaim(claim, samePublisher, assessmentFor(samePublisher)).final_status, STATUS.UNVERIFIED);
  const independent = [
    { evidence_id: 'a', retrieval_status: 'CONTENT_RETRIEVED', domain: 'nasa.gov', url: 'https://nasa.gov/a' },
    { evidence_id: 'b', retrieval_status: 'CONTENT_RETRIEVED', domain: 'esa.int', url: 'https://esa.int/b' }
  ];
  assert.equal(decideClaim(claim, independent, assessmentFor(independent)).final_status, STATUS.SUPPORTED);
});

test('benchmark covers all four labels and keeps exclusions outside evaluation', () => {
  const result = runBenchmark();
  assert.equal(result.dataset_version, BENCHMARK_VERSION);
  assert.equal(result.cases.length, benchmarkDataset.length);
  assert.deepEqual(new Set(result.cases.filter(c => c.evaluation_eligibility).map(c => c.ground_truth_status)), new Set([STATUS.SUPPORTED, STATUS.CONTRADICTED, STATUS.UNVERIFIED, STATUS.NEEDS_CONTEXT]));
  assert.ok(result.cases.every(c => c.test_id && c.original_claim && c.claim_category && c.ground_truth_status && Array.isArray(c.evidence_fixture) && c.ground_truth_rationale && c.expected_evidence_relationship && c.dataset_version && typeof c.evaluation_eligibility === 'boolean'));
  assert.equal(result.metrics.excluded_examples, 3);
  assert.equal(result.metrics.evaluated, 5);
  assert.equal(result.metrics.accuracy, 100, 'controlled fixture accuracy is reported only with the limited-dataset warning');
  assert.ok(result.cases.filter(c => c.evaluation_eligibility).every(c => c.pass));
});

test('multiclass confusion matrix and one-versus-rest metrics match fixed cells', () => {
  const cases = [
    benchmarkCase(STATUS.SUPPORTED, STATUS.SUPPORTED), benchmarkCase(STATUS.CONTRADICTED, STATUS.SUPPORTED),
    benchmarkCase(STATUS.SUPPORTED, STATUS.CONTRADICTED), benchmarkCase(STATUS.CONTRADICTED, STATUS.CONTRADICTED),
    benchmarkCase(STATUS.UNVERIFIED, STATUS.UNVERIFIED), benchmarkCase(STATUS.NEEDS_CONTEXT, STATUS.UNVERIFIED),
    benchmarkCase(STATUS.UNVERIFIED, STATUS.NEEDS_CONTEXT), benchmarkCase(STATUS.NEEDS_CONTEXT, STATUS.NEEDS_CONTEXT),
    benchmarkCase(STATUS.EXCLUDED, STATUS.EXCLUDED, false)
  ];
  const metrics = benchmarkMetrics(cases);
  assert.equal(metrics.accuracy, 50);
  assert.equal(metrics.correct_predictions, 4);
  assert.equal(metrics.incorrect_predictions, 4);
  assert.equal(metrics.excluded_examples, 1);
  assert.deepEqual(metrics.confusion_matrix, {
    SUPPORTED: { SUPPORTED: 1, CONTRADICTED: 1, UNVERIFIED: 0, NEEDS_CONTEXT: 0 },
    CONTRADICTED: { SUPPORTED: 1, CONTRADICTED: 1, UNVERIFIED: 0, NEEDS_CONTEXT: 0 },
    UNVERIFIED: { SUPPORTED: 0, CONTRADICTED: 0, UNVERIFIED: 1, NEEDS_CONTEXT: 1 },
    NEEDS_CONTEXT: { SUPPORTED: 0, CONTRADICTED: 0, UNVERIFIED: 1, NEEDS_CONTEXT: 1 }
  });
  for (const status of [STATUS.SUPPORTED, STATUS.CONTRADICTED, STATUS.UNVERIFIED, STATUS.NEEDS_CONTEXT]) {
    assert.equal(metrics.per_class[status].precision, 50);
    assert.equal(metrics.per_class[status].recall, 50);
    assert.equal(metrics.per_class[status].f1, 50);
  }
  assert.deepEqual(metrics.macro, { precision: 50, recall: 50, f1: 50 });
});

test('benchmark metric zero denominators are reported as null', () => {
  const metrics = benchmarkMetrics([benchmarkCase(STATUS.UNVERIFIED, STATUS.UNVERIFIED)]);
  assert.equal(metrics.per_class.SUPPORTED.precision, null);
  assert.equal(metrics.per_class.SUPPORTED.recall, null);
  assert.equal(metrics.per_class.SUPPORTED.f1, null);
});

test('reasoning trace is backed by claim fields and has all nine observable stages', () => {
  const claim = decideClaim(extractClaims('The sum of 25 and 35 is 70.')[0], []);
  const [traced] = addReasoningTraces([claim]);
  assert.equal(traced.reasoning_trace.length, 9);
  assert.equal(traced.reasoning_trace[0].summary, claim.original_text);
  assert.match(traced.reasoning_trace[3].summary, /1 evidence item/);
  assert.match(traced.reasoning_trace[6].details[0], /25 \+ 35 = 60/);
  assert.ok(traced.reasoning_trace[7].summary.includes(claim.final_status));
  assert.ok(traced.reasoning_trace[8].details.some(detail => detail.includes('arithmetic')));
});

test('claim relationship map detects duplicates, negation conflicts, shared sources, and dependencies', () => {
  const claims = extractClaims('The archive is open. The archive is not open. The archive is open. The archive opened in 2020. The archive succeeded because the archive opened in 2020.');
  claims[0].evidence = [{ url: 'https://example.org/source', title: 'Example source' }];
  claims[3].evidence = [{ url: 'https://example.org/source', title: 'Example source' }];
  const map = buildClaimRelationships(claims);
  assert.ok(map.edges.some(edge => edge.type === 'duplicate'));
  assert.ok(map.edges.some(edge => edge.type === 'potential-contradiction'));
  assert.ok(map.edges.some(edge => edge.type === 'shared-evidence'));
  assert.ok(map.edges.some(edge => edge.type === 'possible-dependency'));
  assert.equal(map.nodes.length, claims.length);
});

test('relationship map explains when no links were found', () => {
  const map = buildClaimRelationships(extractClaims('Mars has two moons. The Pacific is an ocean.'));
  assert.equal(map.edges.length, 0);
  assert.match(map.empty_message, /No .* relationship was established/);
});

test('PDF report export produces a multi-page PDF with report content', () => {
  const report = {
    title: 'Sample report', created_at: '2026-11-28T10:00:00.000Z',
    metrics: { evidence_support_score_percent: 50, coverage_percent: 50, total_claims: 55, factual_claims: 55, evaluated_factual_claims: 2, excluded_claims: 0, supported: 1, contradicted: 1, unverified: 0, needs_context: 0 },
    claim_relationship_map: { edges: [{ from_claim_id: 'c001', to_claim_id: 'c002', label: 'Potential contradiction' }] },
    claims: Array.from({ length: 55 }, (_, i) => ({ final_status: STATUS.UNVERIFIED, original_text: `Claim ${i+1} has no evidence.`, reasoning: 'No retrieved evidence was available.' }))
  };
  const pdf = buildPdf(report);
  const text = pdf.toString('ascii');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.includes('Sample report'));
  assert.ok(text.includes('xref'));
  assert.ok(text.endsWith('%%EOF'));
  assert.ok(text.includes('EVIDENCE SUPPORT SCORE DISCLAIMER'));
  assert.ok(text.includes('NOT the probability that the entire answer is true'));
  assert.ok(text.includes('Potential contradiction'));
  assert.ok((text.match(/\/Type \/Page /g) || []).length > 1);
});
