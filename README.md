# TruthLens AI

A small, dependency-free evidence review app built from the supplied TruthLens brief. It is a runnable starting point, not an extension of an existing repository: this workspace contained no app or `TruthLens_AI_Project_Blueprint.md`.

## Run locally

Requires Node.js 20 or newer. No package installation is needed.

```powershell
Copy-Item .env.example .env
# Edit .env and replace both placeholders with your own server-side API keys.
npm start
```

Open <http://127.0.0.1:3000>.

## Optional live services

The server loads `.env` with `dotenv` before reading configuration. Create the local file by copying `.env.example`, then replace the placeholder values with your actual keys. Never commit `.env`; it is ignored by Git. The server prints only whether each integration is configured, never the key values.

- `SEARCH_API_KEY`: Brave Search API subscription token. Searches claims and attempts to retrieve public HTTPS pages.
- `OPENAI_API_KEY`: server-side key used to compare retrieved page text against the supplied claims.
- `OPENAI_MODEL`: optional model override; defaults to `gpt-4o-mini`.
- `PORT`: optional local port; defaults to `3000`.

Without both search and comparison keys, external factual claims stay **Unverified**. The app does not create sample sources or pretend a search occurred. Deterministic arithmetic checks still run locally. Search snippets are kept distinct from retrieved page text, and only retrieved text can support an evidence comparison. A final support or contradiction status also requires evidence from two independent domains or one source on a primary domain (`.gov`, `.edu`, `.mil`, or `.int`). Detailed mode retrieves more candidate pages per claim than Standard mode.

## Monitoring views

- **Dashboard** summarizes claims, source references, review flags, and coverage from reports saved in this browser.
- **Hallucination Intelligence** groups contradicted, unverified, context-dependent, and conflicting-evidence signals from saved claims. These are review cues, not a probability that an answer is hallucinated.
- **Sources & Trust** lists actual HTTPS evidence references, retrieval states, dates, and related claims. It does not assign arbitrary source trust scores.
- **Compare Answers** compares two saved reports, showing exact-wording overlap, unique factual claims, possible opposite-negation wording, and evidence coverage. Agreement between AI answers is not treated as proof.

The original analysis, history, benchmark, reasoning trace, relationship map, and PDF export remain part of the same application.

## Client demo run

Select **Load Sample Run** on the Dashboard to add a versioned, pre-analyzed Mars example to this browser's saved reports. It includes three claims, citations, evidence excerpts, statuses, and review flags. The KPI values are calculated from the fixture's claim statuses when it is loaded; they are not fixed dashboard totals. Reloading replaces only the sample report, and **Remove sample run** deletes the fixture without deleting real reports.

The sample is clearly marked anywhere its claims or sources appear. Its citations and excerpts are prepared fixture content: the sample does not fetch NASA pages or run the live comparison service. Use **Manual analysis** to see live processing of a new answer.

## Manual citations and scoring

Manual analysis extracts HTTPS or HTTP URLs from the pasted answer and can also use URLs in the question or context fields. It checks up to eight direct citations per report, with no more than four attached to one claim. Each URL passes the existing HTTPS, DNS, public-address, redirect, response-size, and timeout checks before page text is retrieved. Direct citations can be fetched without a search key. Search and comparison still need the optional service keys described above.

Claim splitting and context checks are deterministic heuristics. The evidence comparison service proposes source-to-claim relationships from retrieved text; the local engine then applies deterministic rules to choose Supported, Contradicted, Unverified, or Needs context and calculates the Evidence Support Score and claim coverage. Missing comparison evidence remains Unverified. These labels are evidence review results, not guarantees about truth.

## Data handling

Saved reports and the demo fixture use this browser's `localStorage`; this app does not have a server database. The server keeps live reports only in process memory for its API session and does not write submitted answers to a database or file. API keys remain in the server environment. `DELETE /api/analyses/{id}` deletes the in-memory copy; the History page also supports local deletion and clearing.

## Current scope and limits

- Claim extraction is deterministic and heuristic; it handles sentences and clear contrast clauses, but it is not a general-purpose linguistic parser.
- The Evidence Support Score is the supported share of evaluated factual claims; it is not an answer truth probability or model confidence. Claim coverage is a separate metric.
- The versioned benchmark contains eight synthetic fixtures, including all four statuses and excluded non-factual cases. It uses four-class one-versus-rest metrics; its preliminary scores are not a real-world accuracy estimate.
- Each analyzed claim includes a nine-stage Reasoning Trace built from observable input, retrieval, assessment, logic, and decision fields. It does not expose hidden model reasoning.
- The Claim Relationship Map marks duplicates, possible negation conflicts, shared retrieved URLs, lexical overlap, and explicit inference wording. These are review cues, not verified logical dependencies.
- Search can be unavailable, sources can block retrieval, and the optional model can misread evidence. Inspect source links and excerpts yourself.
- Arithmetic rules cover a limited set of explicit addition, subtraction, multiplication, and division patterns.
- History is local to one browser. The server has no database or user accounts.
- Rate limiting is an in-memory per-IP limit suited to a local MVP, not a production deployment.

## API

- `GET /api/health`
- `POST /api/analyze`
- `GET /api/analyses`
- `GET /api/analyses/{analysis_id}`
- `DELETE /api/analyses/{analysis_id}`
- `POST /api/benchmarks/run`
- `POST /api/report/pdf`

Run the core engine tests with `npm test`.
