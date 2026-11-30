🔍 TruthLens AI

See the Evidence. Understand the Answer.

<p align="center">
  <img src="docs/images/truthlens-banner.png" alt="TruthLens AI — Evidence Verification Platform" width="100%" />
</p><p align="center">
  **An AI Hallucination Detection & Evidence Verification Platform**
</p><p align="center">
  <img src="https://img.shields.io/badge/AI-Evidence%20Verification-6C63FF?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Status-Active-success?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Node.js-20%2B-339933?style=for-the-badge&logo=node.js&logoColor=white" />
  <img src="https://img.shields.io/badge/License-Not%20Specified-lightgrey?style=for-the-badge" />
</p><p align="center">
  <a href="https://github.com/ombhemwala-afk/TruthLens-AI-Project-">GitHub Repository</a> •
  <a href="#-features">Features</a> •
  <a href="#-installation">Installation</a> •
  <a href="#-architecture">Architecture</a>
</p>---

📌 Overview

Artificial Intelligence can generate convincing answers that contain inaccurate facts, misleading statements, fabricated references, or unsupported information.

This problem is commonly known as AI Hallucination.

TruthLens AI addresses this challenge through an evidence-based verification workflow.

It transforms AI-generated answers into structured, explainable verification reports by extracting factual claims, retrieving external evidence, identifying contradictions, evaluating source relationships, and calculating transparent evidence metrics.

Instead of simply telling users whether an AI answer is right or wrong, TruthLens helps them understand:

- Which claims have supporting evidence?
- Which claims contradict retrieved evidence?
- Which claims remain unverified?
- Where is additional context required?
- What sources support the assessment?
- How much of the answer has actually been evaluated?

The core principle: Never manufacture evidence. Make uncertainty visible.

🎯 The Problem

AI-generated answers are increasingly used for research, education, software development, and everyday decision-making.

However, AI systems can:

- Present incorrect information confidently.
- Generate unsupported factual claims.
- Misrepresent dates, statistics, and events.
- Produce references that cannot be verified.
- Combine accurate and inaccurate information in one answer.

Traditional AI interfaces generally focus on generating answers rather than independently examining their supporting evidence.

💡 Our Solution

TruthLens AI introduces an evidence-first verification layer.

Users provide an AI-generated response, optionally with the original question and context. The platform analyzes factual claims, searches for external sources, evaluates retrieved evidence, and generates a transparent report.

The result is not another AI-generated answer. It is an evidence review that helps people make better-informed decisions.

---

✨ Features

1. AI Hallucination Detection

- Extract factual claims from AI-generated responses.
- Identify potentially unsupported or contradictory statements.
- Separate factual claims from opinions, predictions, and instructions.
- Highlight claims requiring additional context.

2. Evidence-Based Verification

Every factual claim receives an evidence assessment:

Status| Meaning
🟢 Supported| Retrieved evidence supports the claim
🔴 Contradicted| Retrieved evidence conflicts with the claim
🟡 Unverified| Sufficient evidence is unavailable
🟠 Needs Context| Additional context is required

3. Evidence Intelligence

- External source discovery.
- Direct source retrieval.
- Evidence excerpts and source references.
- Retrieval status tracking.
- Source-to-claim relationships.
- Identification of conflicting evidence.

4. Evidence Support Score

TruthLens calculates a transparent score using evaluated factual claims.

Evidence Support Score:

"S / (S + C) × 100"

Where:

- S = Supported claims
- C = Contradicted claims

Claim Coverage:

"(S + C) / (S + C + U + N) × 100"

Where:

- U = Unverified claims
- N = Needs Context claims

These metrics have different purposes.

The Evidence Support Score measures the supported share of evaluated claims. Claim Coverage measures how much of the factual content received a conclusive evidence assessment.

Important: Neither metric represents the probability that an entire AI answer is true.

5. Hallucination Intelligence Dashboard

- Claim analysis summaries.
- Contradiction indicators.
- Unverified claim monitoring.
- Evidence coverage visualization.
- Review flags and historical analytics.

6. Reasoning Trace

A structured, nine-stage trace explains the observable analysis process, from input and retrieval through assessment and final classification.

It provides decision transparency without exposing hidden model reasoning.

7. Claim Relationship Map

- Duplicate claim identification.
- Possible negation conflicts.
- Shared evidence references.
- Claim similarity indicators.
- Potential logical relationship review.

8. Compare Answers

Compare two saved analysis reports to identify:

- Shared factual claims.
- Unique claims.
- Differences in wording.
- Possible opposite-negation statements.
- Differences in evidence coverage.

Agreement between AI answers is not considered proof of accuracy.

9. Benchmark Lab

Evaluate the verification engine using a versioned benchmark dataset.

Metrics include:

- Accuracy.
- Precision.
- Recall.
- Confusion matrix.
- Four-class classification evaluation.

10. Reports and History

- Browser-based analysis history.
- PDF report generation.
- Individual report management.
- Copyable verification results.
- Sample analysis for demonstration.

---

🔄 How It Works

flowchart TD
    A["AI-Generated Answer"] --> B["Claim Extraction"]
    B --> C["Factual Claim Classification"]
    C --> D["External Evidence Search"]
    D --> E["Source Retrieval"]
    E --> F["Evidence Comparison"]
    F --> G["Deterministic Assessment"]
    G --> H["Evidence Support Score"]
    H --> I["Verification Report"]
    I --> J["Dashboard & PDF Export"]

    style A fill:#263449,color:#fff
    style I fill:#40377a,color:#fff
    style J fill:#176b55,color:#fff

Verification Pipeline

1. Input: Receive an AI-generated answer and optional original question.
2. Extraction: Identify individual factual claims.
3. Classification: Separate factual claims from non-factual content.
4. Retrieval: Search for relevant external sources.
5. Collection: Retrieve accessible source content and metadata.
6. Comparison: Evaluate the relationship between claims and retrieved evidence.
7. Assessment: Apply deterministic rules to assign claim statuses.
8. Scoring: Calculate evidence support and coverage metrics.
9. Reporting: Generate an explainable verification report.

---

🏗️ Architecture

TruthLens AI uses a lightweight application architecture with a browser-based frontend and a Node.js server.

flowchart TB
    U["User"] --> UI["Web Application"]
    UI --> API["Node.js Server"]
    API --> ENV["Environment Configuration"]

    API --> SEARCH["Brave Search API"]
    API --> AI["OpenAI API"]

    SEARCH --> RETRIEVE["Source Retrieval"]
    RETRIEVE --> AI

    AI --> ENGINE["Evidence Assessment Engine"]
    ENGINE --> REPORT["Analysis Report"]

    REPORT --> UI
    UI --> LOCAL["Browser Local Storage"]

Technology Stack

Component| Technology
Runtime| Node.js 20+
Server| Node.js
Application| JavaScript
AI integration| OpenAI API
Web search| Brave Search API
Environment configuration| dotenv
Data persistence| Browser localStorage
Testing| Node.js test workflow
Version control| Git and GitHub

---

📊 Verification Methodology

TruthLens does not treat every search result as proof.

Its verification methodology distinguishes between:

- Retrieved source content.
- Search-result snippets.
- Evidence that supports a claim.
- Evidence that contradicts a claim.
- Insufficient or unavailable evidence.

A claim can receive a conclusive Supported or Contradicted classification when the evidence meets the application's source-independence or primary-domain requirements.

Search snippets alone are not treated as retrieved source text.

If evidence cannot be retrieved or evaluated, the claim remains Unverified rather than receiving an invented verdict.

---

🖥️ Application Modules

Module| Purpose
Dashboard| Overall verification analytics
Analyze Answer| Analyze AI-generated responses
History| Browse saved reports
Benchmark Lab| Evaluate verification performance
Hallucination Intelligence| Review hallucination-related signals
Sources & Trust| Inspect evidence and retrieval information
Compare Answers| Compare saved analyses
Reasoning Trace| Understand observable decision stages
Claim Relationship Map| Explore claim relationships

---

🚀 Installation

Prerequisites

- Node.js 20 or newer.
- npm.
- Git.
- OpenAI API key.
- Brave Search API key for live external search.

1. Clone the repository

git clone https://github.com/ombhemwala-afk/TruthLens-AI-Project-.git

cd TruthLens-AI-Project-

2. Configure environment variables

Copy the example environment file:

Windows PowerShell:

Copy-Item .env.example .env

Linux / macOS:

cp .env.example .env

3. Add API configuration

Edit your local ".env" file:

OPENAI_API_KEY=your_openai_api_key
SEARCH_API_KEY=your_brave_search_api_key

OPENAI_MODEL=gpt-4o-mini

PORT=3000

Replace the placeholders with your own credentials.

Never commit your ".env" file or expose API keys in frontend code, screenshots, or public repositories.

4. Start the application

npm start

5. Open the application

http://127.0.0.1:3000

Note: No separate package installation is required for the current dependency-free application. The server loads environment configuration through dotenv.

---

🔌 API Documentation

TruthLens exposes REST API endpoints for its analysis and benchmark workflows.

Method| Endpoint| Description
GET| "/api/health"| Check server health
POST| "/api/analyze"| Analyze an AI-generated answer
GET| "/api/analyses"| Retrieve analysis history
GET| "/api/analyses/{id}"| Retrieve an individual analysis
DELETE| "/api/analyses/{id}"| Delete an analysis
POST| "/api/benchmarks/run"| Run benchmark evaluation
POST| "/api/report/pdf"| Generate a PDF report

---

🔐 Privacy and Security

TruthLens follows a privacy-conscious design.

- API credentials are stored in server-side environment variables.
- ".env" is excluded from Git.
- The server does not intentionally log API-key values.
- Saved reports are stored in the browser's localStorage.
- The server does not use a persistent application database in the current implementation.
- Analysis data held by the server is kept in process memory.

Security reminder: Do not submit confidential information or sensitive personal data to external AI or search services.

---

🧪 Testing

Run the core engine tests:

npm test

The project also includes a benchmark workflow for evaluating classification behavior.

The included benchmark uses synthetic fixtures. Its preliminary results should not be interpreted as independent real-world accuracy measurements.

---

⚠️ Limitations and Transparency

TruthLens AI is designed to support evidence review, not replace human judgment.

Current limitations include:

- Claim extraction uses deterministic heuristics rather than a general-purpose linguistic parser.
- External sources may block retrieval or become unavailable.
- AI-assisted evidence comparison can make mistakes.
- Search availability depends on external services and API configuration.
- Browser history is local to the current browser.
- The benchmark dataset is small and synthetic.
- Evidence Support Score is not an overall truth probability.

Users should inspect the original sources and evidence excerpts before relying on verification results.

---

🔮 Future Improvements

Potential development directions:

- Advanced semantic claim extraction.
- Expanded multilingual verification.
- More comprehensive source credibility evaluation.
- Larger independently labeled benchmark datasets.
- Improved contradiction detection.
- Advanced evidence provenance tracking.
- Collaborative verification workflows.
- More comprehensive API monitoring.
- Additional search and retrieval providers.

---

🎯 Project Vision

The long-term vision of TruthLens AI is to make AI-generated information more transparent, traceable, and independently reviewable.

As AI becomes increasingly integrated into everyday life, users need more than confident answers.

They need evidence, context, and the ability to understand uncertainty.

TruthLens AI aims to make evidence verification an essential layer of responsible AI usage.

---

📚 References and Resources

Project Resources

- "TruthLens AI — GitHub Repository" (https://github.com/ombhemwala-afk/TruthLens-AI-Project-)
- "GitHub Issues" (https://github.com/ombhemwala-afk/TruthLens-AI-Project-/issues)
- "GitHub Source Code" (https://github.com/ombhemwala-afk/TruthLens-AI-Project-/tree/main)
- "Project README" (https://github.com/ombhemwala-afk/TruthLens-AI-Project-/blob/main/README.md)

Technical Documentation

- "OpenAI API Documentation" (https://platform.openai.com/docs)
- "Brave Search API Documentation" (https://api.search.brave.com/app/documentation)
- "Node.js Documentation" (https://nodejs.org/docs/latest/api/)
- "npm Documentation" (https://docs.npmjs.com/)
- "dotenv Documentation" (https://github.com/motdotla/dotenv)
- "Git Documentation" (https://git-scm.com/doc)

---

🤝 Contributing

Contributions, suggestions, and bug reports are welcome.

1. Fork this repository.
2. Create a feature branch.
3. Implement your changes.
4. Test your implementation.
5. Submit a pull request.

Please ensure that new verification logic does not manufacture evidence or misrepresent uncertainty.

---

👨‍💻 Author

Om Bhemwala

B.Sc. Data Science Student | AI & Software Development Enthusiast

- GitHub: "@ombhemwala-afk" (https://github.com/ombhemwala-afk)
- Project: "TruthLens AI" (https://github.com/ombhemwala-afk/TruthLens-AI-Project-)

---

<p align="center">
  <strong>TRUTHLENS AI</strong>
  <br/>
  See the Evidence. Understand the Answer.
  <br/><br/>
  <em>Because AI-generated information deserves independent verification.</em>
</p>
