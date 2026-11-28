const stage = (id, title, summary, details = []) => ({ id, title, summary, details });

export function addReasoningTraces(claims) {
  return claims.map(claim => {
    const evidence = claim.evidence ?? [];
    const sourceDetails = evidence.map(item => `${item.title || item.domain || item.evidence_id}: ${item.retrieval_status}`);
    const relationshipDetails = evidence.map(item => `${item.title || item.domain || item.evidence_id}: ${item.relationship || 'no relationship established'}${item.assessment_reason ? ` — ${item.assessment_reason}` : ''}`);
    const logicalDetails = [
      ...(claim.ambiguity_notes ?? []),
      ...(claim.logical_notes ?? []),
      ...(claim.arithmetic ? [`Arithmetic: ${claim.arithmetic.expression} = ${claim.arithmetic.expected}; the claim states ${claim.arithmetic.stated}.`] : []),
      ...(evidence.some(item => item.relationship === 'supports') && evidence.some(item => item.relationship === 'contradicts') ? ['Retrieved evidence includes both supporting and contradictory relationships.'] : [])
    ];
    const limitations = [];
    if (claim.final_status === 'UNVERIFIED') limitations.push('The available evidence is not sufficient for a supported or contradicted result.');
    if (claim.final_status === 'NEEDS_CONTEXT') limitations.push('A timeframe, definition, or subject detail could change how this claim is evaluated.');
    if (evidence.some(item => item.retrieval_status === 'SEARCH_RESULT_ONLY')) limitations.push('Search snippets are leads, not verified page content.');
    if (!evidence.length && claim.classification === 'FACTUAL' && !claim.arithmetic) limitations.push('No usable source evidence was attached to this claim.');
    if (claim.arithmetic) limitations.push('The arithmetic check does not validate real-world premises.');
    limitations.push('Different or newer sources could change this evidence snapshot.');
    const trace = [
      stage('understanding', 'Claim understanding', claim.original_text, ['Exact claim text retained from the submitted answer.']),
      stage('classification', 'Claim classification', claim.classification === 'FACTUAL' ? 'Factual claim; included in factual coverage.' : `${claim.classification.toLowerCase()} statement; excluded from factual scoring.`, [`Classification: ${claim.classification}.`]),
      stage('decomposition', 'Claim decomposition', 'This record represents one extracted claim.', [`Claim ID: ${claim.claim_id}.`, ...(claim.extraction_warnings ?? [])]),
      stage('collection', 'Evidence collection', evidence.length ? `${evidence.length} evidence item${evidence.length === 1 ? '' : 's'} attached.` : 'No evidence item was returned.', evidence.map(item => `${item.evidence_id}: ${item.title || item.domain || 'Untitled source'}`)),
      stage('inspection', 'Source inspection', evidence.length ? 'Retrieval state is recorded per source.' : 'No sources were available to inspect.', sourceDetails),
      stage('relationship', 'Evidence relationship', evidence.some(item => item.relationship) ? 'Relationships below come from the evidence assessment or deterministic arithmetic check.' : 'No source relationship was established.', relationshipDetails),
      stage('logic', 'Logical validation', logicalDetails.length ? 'Review flags derived from the claim and evidence record.' : 'No deterministic ambiguity or arithmetic warning was flagged.', logicalDetails),
      stage('decision', 'Final decision', `${claim.final_status}: ${claim.reasoning || 'No additional rationale was recorded.'}`, [`Recommended status: ${claim.recommended_status || 'not separately assigned'}.`]),
      stage('limitations', 'Limitations', limitations.join(' '), limitations)
    ];
    return { ...claim, reasoning_trace: trace };
  });
}

const stopWords = new Set('a an the and or but is are was were be been being to of in on for from with as at by this that it they we i you he she'.split(' '));
function terms(text) { return new Set(String(text ?? '').toLowerCase().match(/[a-z0-9]{3,}/g)?.filter(token => !stopWords.has(token)) ?? []); }
function normalized(text) { return String(text ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(); }
function negationInfo(text) {
  const value = normalized(text);
  const hasNegation = /\b(?:not|never|no|cannot|cant|isnt|arent|wasnt|werent|doesnt|didnt|wont|dont)\b/.test(value);
  const positive = value.replace(/\b(?:does not|did not|is not|are not|was not|were not|do not|can not|not|never|no|cannot|cant|isnt|arent|wasnt|werent|doesnt|didnt|wont|dont)\b/g, ' ').replace(/\b(?:is|are|was|were|does|did|do)\b/g, ' ').replace(/\s+/g, ' ').trim();
  return { hasNegation, positive };
}
function canonicalUrl(value) {
  try { const url = new URL(value); url.hash = ''; return url.href.toLowerCase(); } catch { return ''; }
}

export function buildClaimRelationships(claims) {
  const nodes = claims.map(claim => ({ claim_id: claim.claim_id, text: claim.original_text, status: claim.final_status }));
  const edges = [];
  const add = (from, to, type, label, evidence = []) => edges.push({ from_claim_id: from, to_claim_id: to, type, label, evidence });
  for (let i = 0; i < claims.length; i++) {
    for (let j = i + 1; j < claims.length; j++) {
      const left = claims[i], right = claims[j];
      const leftText = normalized(left.original_text), rightText = normalized(right.original_text);
      if (leftText && leftText === rightText) add(left.claim_id, right.claim_id, 'duplicate', 'Duplicate claim');
      else {
        const a = negationInfo(left.original_text), b = negationInfo(right.original_text);
        if (a.hasNegation !== b.hasNegation && a.positive.length > 0 && a.positive === b.positive) add(left.claim_id, right.claim_id, 'potential-contradiction', 'Potential contradiction from opposite wording');
      }
      const leftSources = new Map((left.evidence ?? []).map(item => [canonicalUrl(item.url), item]).filter(([url]) => url));
      const shared = (right.evidence ?? []).filter(item => leftSources.has(canonicalUrl(item.url)));
      if (shared.length) add(left.claim_id, right.claim_id, 'shared-evidence', `Share ${shared.length} source${shared.length === 1 ? '' : 's'}`, shared.map(item => ({ title: item.title, url: item.url })));
      const lTerms = terms(left.original_text), rTerms = terms(right.original_text);
      const overlap = [...lTerms].filter(term => rTerms.has(term));
      const unionSize = new Set([...lTerms, ...rTerms]).size;
      const similarity = unionSize ? overlap.length / unionSize : 0;
      if (similarity >= 0.35 && overlap.length >= 2 && leftText !== rightText) add(left.claim_id, right.claim_id, 'related', 'Related wording', overlap);
      const inference = /\b(?:because|therefore|thus|hence|as a result|consequently)\b/i.test(right.original_text);
      if (inference && overlap.length) add(left.claim_id, right.claim_id, 'possible-dependency', 'Possible dependency signaled by inference wording', overlap);
    }
  }
  return { nodes, edges, relationship_count: edges.length, empty_message: edges.length ? null : 'No duplicate, possible contradiction, shared-source, or related-claim relationship was established from the extracted claims.' };
}
