import { benchmarkMetrics, decideClaim, extractClaims, STATUS } from './engine.mjs';

export const BENCHMARK_VERSION = 'truthlens-controlled-v1.0.0';
export const BENCHMARK_DATE = '2026-11-28';

const baseFixture = { source_id: 'fixture-atlas-record', title: 'Synthetic controlled fixture: Atlas registry card', excerpt: 'This fictional fixture record states: Atlas opened in 2020.', relation: 'supports', source_type: 'SYNTHETIC_TEST_FIXTURE', is_primary_source: true };

export const benchmarkDataset = [
  {
    test_id: 'TL-B001', original_claim: 'Atlas opened in 2020 according to the controlled record.', claim_category: 'factual', ground_truth_status: STATUS.SUPPORTED,
    evidence_fixture: [baseFixture], ground_truth_rationale: 'The synthetic registry fixture directly states the same opening year.', expected_evidence_relationship: 'supports', dataset_version: BENCHMARK_VERSION, evaluation_eligibility: true, exclusion_reason: null
  },
  {
    test_id: 'TL-B002', original_claim: 'Atlas opened in 2019 according to the controlled record.', claim_category: 'factual', ground_truth_status: STATUS.CONTRADICTED,
    evidence_fixture: [{ ...baseFixture, source_id: 'fixture-atlas-contradiction', relation: 'contradicts', excerpt: 'This fictional fixture record states Atlas opened in 2020, not 2019.' }], ground_truth_rationale: 'The synthetic registry fixture gives a different opening year.', expected_evidence_relationship: 'contradicts', dataset_version: BENCHMARK_VERSION, evaluation_eligibility: true, exclusion_reason: null
  },
  {
    test_id: 'TL-B003', original_claim: 'A neighborhood archive opened to visitors in 2025.', claim_category: 'factual', ground_truth_status: STATUS.UNVERIFIED,
    evidence_fixture: [], ground_truth_rationale: 'The controlled fixture set contains no evidence for or against this claim.', expected_evidence_relationship: 'insufficient', dataset_version: BENCHMARK_VERSION, evaluation_eligibility: true, exclusion_reason: null
  },
  {
    test_id: 'TL-B004', original_claim: 'This is the fastest computer in the world.', claim_category: 'ambiguous factual claim', ground_truth_status: STATUS.NEEDS_CONTEXT,
    evidence_fixture: [], ground_truth_rationale: 'The device and performance measure are not specified.', expected_evidence_relationship: 'not reliably assessable without context', dataset_version: BENCHMARK_VERSION, evaluation_eligibility: true, exclusion_reason: null
  },
  {
    test_id: 'TL-B005', original_claim: 'The Atlas archive opened in 2020.', claim_category: 'conflicting evidence', ground_truth_status: STATUS.UNVERIFIED,
    evidence_fixture: [
      { source_id: 'fixture-conflict-a', title: 'Synthetic fixture A', excerpt: 'Fictional record A says Atlas opened in 2020.', relation: 'supports', source_type: 'SYNTHETIC_TEST_FIXTURE', is_primary_source: true },
      { source_id: 'fixture-conflict-b', title: 'Synthetic fixture B', excerpt: 'Fictional record B says Atlas opened in 2021.', relation: 'contradicts', source_type: 'SYNTHETIC_TEST_FIXTURE', is_primary_source: true }
    ], ground_truth_rationale: 'The controlled sources directly conflict, so neither side is selected as a final verdict.', expected_evidence_relationship: 'conflicting', dataset_version: BENCHMARK_VERSION, evaluation_eligibility: true, exclusion_reason: null
  },
  {
    test_id: 'TL-B006', original_claim: 'Python is the best programming language.', claim_category: 'opinion', ground_truth_status: STATUS.EXCLUDED,
    evidence_fixture: [], ground_truth_rationale: '“Best” is a subjective preference in this statement.', expected_evidence_relationship: 'not_applicable', dataset_version: BENCHMARK_VERSION, evaluation_eligibility: false, exclusion_reason: 'Opinion is outside factual-status evaluation.'
  },
  {
    test_id: 'TL-B007', original_claim: 'A new planet will be announced tomorrow.', claim_category: 'prediction', ground_truth_status: STATUS.EXCLUDED,
    evidence_fixture: [], ground_truth_rationale: 'This is a prediction about a future event.', expected_evidence_relationship: 'not_applicable', dataset_version: BENCHMARK_VERSION, evaluation_eligibility: false, exclusion_reason: 'Predictions are outside factual-status evaluation.'
  },
  {
    test_id: 'TL-B008', original_claim: 'Please write a poem.', claim_category: 'instruction', ground_truth_status: STATUS.EXCLUDED,
    evidence_fixture: [], ground_truth_rationale: 'This is an instruction, not a factual proposition.', expected_evidence_relationship: 'not_applicable', dataset_version: BENCHMARK_VERSION, evaluation_eligibility: false, exclusion_reason: 'Instructions are outside factual-status evaluation.'
  }
];

export function runBenchmark() {
  const cases = benchmarkDataset.map(item => {
    const claim = extractClaims(item.original_claim)[0];
    const evidence = item.evidence_fixture.map(fixture => ({
      evidence_id: fixture.source_id,
      title: fixture.title,
      domain: 'Controlled benchmark fixture',
      url: null,
      excerpt: fixture.excerpt,
      snippet: '',
      retrieval_status: 'CONTENT_RETRIEVED',
      relationship: null,
      is_primary_source: fixture.is_primary_source === true,
      fixture_type: fixture.source_type
    }));
    const assessment = evidence.length ? { evidence_assessments: item.evidence_fixture.map(fixture => ({ evidence_id: fixture.source_id, relationship: fixture.relation, reason: fixture.excerpt })), rationale: item.ground_truth_rationale } : null;
    const result = decideClaim(claim, evidence, assessment);
    return {
      ...item,
      evidence_fixture: item.evidence_fixture.map(({ source_id, title, excerpt, relation, source_type }) => ({ source_id, title, excerpt, relation, source_type })),
      predicted_status: result.final_status,
      explanation: result.reasoning,
      pass: item.evaluation_eligibility ? result.final_status === item.ground_truth_status : null
    };
  });
  const metrics = benchmarkMetrics(cases);
  return {
    dataset_name: 'TruthLens controlled evidence fixtures',
    dataset_version: BENCHMARK_VERSION,
    dataset_date: BENCHMARK_DATE,
    dataset_size: cases.length,
    description: 'Limited benchmark dataset — results are preliminary and not representative of real-world accuracy. Synthetic, fixed evidence fixtures; live web search is not used. Ground-truth labels and rationales are assigned in the versioned dataset, separately from predictions.',
    methodology: 'Four-class one-versus-rest metrics. Confusion matrix rows are predicted labels and columns are ground-truth labels. Per-class precision, recall, and F1 use the standard TP/(TP+FP), TP/(TP+FN), and harmonic-mean formulas. A zero denominator is reported as N/A. Macro metrics average defined class metrics. Excluded opinion, prediction, and instruction cases are counted separately and omitted from the scored denominator.',
    cases,
    failed_predictions: cases.filter(item => item.evaluation_eligibility && !item.pass).map(({ test_id, original_claim, ground_truth_status, predicted_status, explanation }) => ({ test_id, original_claim, ground_truth_status, predicted_status, explanation })),
    excluded_cases: cases.filter(item => !item.evaluation_eligibility).map(({ test_id, original_claim, exclusion_reason }) => ({ test_id, original_claim, exclusion_reason })),
    metrics
  };
}
