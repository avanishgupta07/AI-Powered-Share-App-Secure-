# QuickSend AI
**Security-first document sharing and intelligence — runnable local engineering project**

QuickSend AI is a standalone reimplementation of the Quick-Send concept: upload a document, queue it for background processing, assess file and content risks, extract useful information, and generate revocable sharing links. It is built to demonstrate backend reliability and practical AI integration, not to claim production certification.

## Run locally (Windows, macOS, Linux)

1. Install **Node.js 24 LTS** (Node 22.13+ also supported; SQLite may print an experimental-feature warning on older releases).
2. Extract this ZIP, open the `QuickSend-AI` folder in VS Code, and open its terminal.
3. Check your Node version and start:

```sh
node --version
npm start
```

4. Visit **http://127.0.0.1:3000** in your browser. No dependency installation, API key, Docker or database setup is needed.
5. Stop with Ctrl+C. Data is persisted under `data/`; restart without deleting it to retain files.

`npm start` starts two Node processes: HTTP API and background worker. The default is loopback-only. If port 3000 is in use, copy `.env.example` to `.env` and set a different PORT. Windows PowerShell: `Copy-Item .env.example .env`. macOS/Linux: `cp .env.example .env`.

### First run demo

Upload files from `samples/`:
- `employee-policy.txt`: file report and local summary; ask **How much annual leave?**; create a link with an expiry, open it in another tab, download, then revoke it.
- `sales.csv`: computed column statistics (revenue mean: 150,000; 5 rows).
- `spam-demo.txt`: high content-risk score and blocked download.
- `inert-threat-marker.txt`: intentionally blocked by an inert demo marker (not malware).
- `sensitive-demo.txt`: potential email/PAN detection; not automatically blocked by PII findings.

The default **demo mode is NOT antivirus**. A demo-approved file has passed the implemented format checks and local content rules, but has not been scanned by a malware engine.

## What works

| Area | Implementation |
|---|---|
| Upload | Raw streamed body, 15 MB default cap, 100 MB workspace quota, size validation, SHA-256 fingerprint, allowlisted file extensions, private UUID object names |
| Queue | SQLite WAL, atomic claims, persisted jobs, leased ownership, automatic bounded retries/backoff, manual retry, independent worker process |
| Security | Format signatures, bounded DOCX reader, high-risk-content blocking, simple potential-PII counters, demo fixture, optional ClamAV INSTREAM |
| Intelligence | Local extractive summarization, keywords, CSV numeric statistics, lexical source retrieval, optional provider-generated summaries and grounded answers |
| Sharing | Random bearer links, hashed token storage, selected expiry, revocation, attachment-only downloads, optional summary sharing |
| Isolation | Independent browser workspaces with hashed random bearer tokens; owner checks on all private file endpoints |
| Monitoring | Status polling, audit events, queue health endpoint |
| Testing | Node built-in test runner, end-to-end integration tests, no test dependency installation |

### Supported file types

- TXT, Markdown, CSV and JSON: text extraction built-in.
- DOCX: bounded main document text extraction, no macros/embedded objects, no extraction to disk. Text formatting, headers and pictures are not fully represented.
- PDF: signature check and sharing work without Poppler. Text extraction requires `pdftotext` installed and on PATH, or set `PDFTOTEXT` to the executable path (first 40 pages only). Image-only or encrypted PDF content may not be extracted. OCR is not included.
- PNG / JPG / JPEG: signature check and sharing; image understanding/OCR not included.

## Enable real malware scanning (optional)
Set `SCAN_MODE=required` in `.env`, ensure a ClamAV daemon is running with its TCP INSTREAM service reachable, and set CLAM_HOST/CLAM_PORT. If the scanner is unavailable, files remain inaccessible and the worker retries. In required mode, previous demo-approved files cannot be shared or downloaded; upload again to get a real scan. Keep signatures up to date. A clean verdict is not a guarantee of safety.

A Docker setup is also provided:
```sh
docker compose up --build
```
Runs the demo with Poppler installed in the app image. To launch real ClamAV with Docker and switch the app to required mode, set `SCAN_MODE=required` in .env then run:
```sh
docker compose --profile security up --build
```
ClamAV may take a while to download signatures and start accepting scans. Retry failed jobs once the daemon is healthy. The Docker configuration is provided but was not executed in the build environment.

## Enable optional cloud AI

The dashboard already provides offline extractive summaries and source-based document retrieval. For generative summaries and question answering, configure an OpenAI-compatible Chat Completions endpoint:
```dotenv
AI_API_KEY=your-provider-api-key
AI_BASE_URL=https://api.openai.com/v1
AI_MODEL=your-supported-model-id
```
Restart the app and enable cloud AI **per upload**. Only enable for documents you are authorized to send to the provider. The provider receives excerpts (maximum 30,000 extracted characters for summary; four retrieved chunks for Q&A). Cloud Q&A also requires the explicit checkbox when asking. The worker skips cloud requests when potential sensitive information was detected, but this limited pattern detection cannot guarantee confidentiality. Provider errors fall back to local intelligence. API keys stay server-side. Never commit your .env.

The optional cloud provider integration was not live-tested with credentials. Local retrieval is keyword-based rather than embedding/vector-based RAG, and does not generate new text. A configured LLM uses retrieved excerpts as context, but source citations and generated claims still require verification.

## Design

```mermaid
flowchart LR
  UI[Browser dashboard] --> API[HTTP API]
  API --> Q[(SQLite durable queue)]
  API --> O[(Private object directory)]
  Q --> W[Independent worker]
  O --> W
  W --> V[Format validation]
  V --> C[Demo rules or ClamAV]
  C --> T[Text extraction and risk scoring]
  T -->|Blocked| B[Quarantined]
  T -->|Approved under policy| R[Ready to share]
  R --> I[Local intelligence and optional cloud AI]
  I --> Q
  API --> S[Revocable public link]
  S -->|Ready and not expired| O
```

Security state and intelligence state are separate; a provider failure does not downgrade malware approval. The initial queued response is HTTP 202: status polling tracks durable progress. See `docs/ARCHITECTURE.md` and `docs/API.md`.

## Run the tests

```sh
npm test
```

Integration tests use temporary storage and ephemeral localhost ports. The ClamAV clean-response test uses a protocol mock; it does not prove detection by a real scanner. The default tests need no external service. In the build environment all 10 automated tests passed on Node.js v24.24.0. Frontend JavaScript syntax and the served HTML were checked; interactive browser verification could not be completed because the installed Chromium launcher lacked its browser binary.

## Portfolio / interview walkthrough

1. Explain why file bytes are stored privately and metadata is stored separately.
2. Demonstrate asynchronous upload (HTTP 202), job claims, retries and failure recovery.
3. Explain why antivirus, phishing heuristics and PII rules serve different purposes.
4. Demonstrate local statistics for CSV, evidence retrieval, and optional AI; discuss hallucination and provider outages.
5. Demonstrate ownership checks, revocation, expiring links and audit logs.
6. Run the tests; explain why passing tests are evidence while scale targets are not measured throughput.

## Limitations and production extensions

- SQLite + local object storage works for a single host, not multi-host distributed deployment. Migrate to a managed database, Redis/BullMQ, and private S3-compatible storage for horizontal scaling.
- No username/account recovery, identity provider, multi-user administration, password-protected shares or MFA. The workspace token in browser localStorage acts as the owner credential; clearing browser storage loses access. The app does not claim encryption at rest; protect the host and sqlite file.
- Link expiry uses the server clock. A recipient can forward a link; revocation cannot undo already downloaded copies. The app is loopback-only by default; a localhost URL is usable on your computer, not as an internet share.
- Local content-risk heuristics are intentionally explainable, not a trained or calibrated classifier. They can miss spam/phishing and produce false positives. PII checks are incomplete. No claim of “spam free”.
- Format checks are limited, not a full content disarm and reconstruction solution. PDF parsers and malware scanning should run in isolated sandboxed workers in production; validate parser dependencies, resource limits and signatures.
- The risk analysis uses extracted text only, not embedded image/OCR content. No Office macro processing or archives other than bounded DOCX.
- Stored files have no automatic retention deletion; the owner can delete them from the dashboard. Crash during initial upload may leave an orphan object, and cleanup may fail; add scheduled reconciliation and retention for production.
- Rate limiting is in-process by IP/workspace; use distributed controls, HTTPS, stronger authentication, audit retention, quota enforcement across hosts, backups, key management, and a full security review before internet deployment.
- No actual cloud AI provider call, production-scale benchmark, security certification, or real ClamAV scan has been verified in this build.

This is an original standalone implementation based on the requested project concept, not a patch or fork of the existing GitHub repository. It does not modify or push your repository.
