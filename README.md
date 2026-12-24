# QuickSend AI V2
Security-first document sharing and document intelligence — complete source project.

## Existing QuickSend-AI repository: upgrade instructions
Stop the running app. Commit your existing safe changes or make a backup, then copy the **contents** of this folder into your existing QuickSend-AI repository and replace matching source/configuration files. Do not delete or replace your existing **.git, .env, certs/, data/**. This archive contains no credentials, no existing documents, no node_modules or .git directory. It preserves the original application and integrates both prior PostgreSQL and private Supabase Storage upgrades.

Run `npm install` (this updates the local package lock). Keep your previously configured DATABASE_URL, CA certificate and AI credentials. Execute migrations/002_storage.sql in the Supabase SQL Editor if you have already completed 001_quicksend.sql. For a new project execute both scripts in order. Both are non-destructive, but do not migrate existing SQLite rows.

For cloud storage, create a private Supabase Storage bucket named quicksend-files with a 15 MB limit, and add the following to your existing .env:
```dotenv
DB_MODE=postgres
STORAGE_MODE=supabase
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_SECRET_KEY=your-server-only-secret-key
SUPABASE_BUCKET=quicksend-files
```
Your previously verified PostgreSQL pool requires a DATABASE_URL and verified Supabase CA (certs/supabase.crt or the optional DATABASE_CA_BASE64). Keep all secrets server-side; never publish your .env. The URL for storage is the project HTTPS URL, not the PostgreSQL host.

Run:
```bash
npm start
```
Visit http://127.0.0.1:3000/health. It should report database postgres and storage supabase in cloud mode. Upload samples/employee-policy.txt, verify its summary, download, share and revoke. In Supabase verify a UUID-named file appears in quicksend-files/objects and query:
```sql
SELECT id,name,storage_backend,state,intelligence_state
FROM quicksend.files
ORDER BY created_at DESC LIMIT 10;
```
Stop/restart app and retest the new cloud file. Old local records remain local; re-upload test files if you want cloud persistence. The system verifies object length and SHA-256 before processing or returning bytes.

## Fresh local installation (Windows, macOS, Linux)
Requires Node.js 24 recommended (22.13+ supported). Extract the project and open its folder.
```bash
npm install
npm start
```
Open http://127.0.0.1:3000. Defaults to SQLite and local storage without cloud credentials or Docker. Copy .env.example to .env if you need custom settings. Data is persisted locally under data/. npm start runs the API and independent worker. Stop with Ctrl+C.

## Architecture
```mermaid
flowchart LR
 UI[Browser dashboard] --> API[Node API]
 API --> DB[(PostgreSQL or SQLite)]
 API --> STORE[(Private Supabase or local objects)]
 DB --> WORKER[Independent durable job worker]
 STORE --> WORKER
 WORKER --> SCAN[Validation and content risk]
 SCAN --> INTEL[Document intelligence]
 INTEL --> AI[Optional Groq-compatible cloud AI]
 INTEL --> DB
 API --> SHARE[Expiring revocable sharing]
```

## What works
- Asynchronous upload returns HTTP 202. Durable queue claims, claim fencing, retries, lease expiry, independent worker, status polling. PostgreSQL mode uses row locking to serialize owner quota checks and SKIP LOCKED for job claims.
- Private UUID objects, streamed upload staging, file size caps, SHA-256 integrity checks, content-type validation, bounded DOCX extraction, high-risk heuristic phishing/spam blocking, sensitive information counters.
- Optional ClamAV INSTREAM when SCAN_MODE=required; demo mode is NOT antivirus. Required mode fails closed on scanner error.
- Local extractive summary, keywords, CSV statistics, keyword evidence retrieval, optional cloud LLM summary and grounded answers (when authorized per file).
- Owner isolation by browser workspace bearer token, expiring/revocable capability links, file deletion, audit and health. Existing workspace token is stored in browser localStorage; no account recovery or real identity provider.
- Dual database and storage backends, verified TLS, private cloud bucket check, API-proxied owner/shared downloads, no publicly accessible storage objects.

## Tests
```bash
npm test
```
Includes 10 original tests and 4 storage adapter tests. Tests explicitly select SQLite/local modes and temporary storage rather than cloud credentials. You can also run:
```bash
DB_MODE=sqlite STORAGE_MODE=local npm test
```
The command above uses Git Bash or a Unix shell. All 14 tests passed in the build environment. Cloud storage tests mock the provider; verify your real Supabase integration using the instructions above. Cloud LLM and actual ClamAV detection were not live-tested in this environment.

## Sample documents
- employee-policy.txt: summary and questions about leave.
- sales.csv: numeric statistics, 5 records.
- spam-demo.txt: high-risk heuristics.
- inert-threat-marker.txt: safe text test marker, not malware.
- sensitive-demo.txt: potential PII detection.

## Optional features and deployment
PDF summaries require pdftotext (Poppler; first 40 pages only; no OCR). DOCX scans main text only. PNG and JPG are shareable but not OCR-enabled. Groq or another OpenAI-compatible provider can be configured via AI_API_KEY, AI_BASE_URL, AI_MODEL. The user must opt in per upload, and cloud Q&A requires a separate checkbox. PII-like findings skip the cloud request but do not guarantee privacy. Cloud requests are bounded and fall back to local retrieval/summary on provider failures.

Docker compose and CI config included. Docker and live hosting are not verified in this build. In cloud Docker mode pass DATABASE_CA_BASE64; local certs are intentionally ignored by Docker. In required ClamAV mode start the security profile with `docker compose --profile security up --build` after setting SCAN_MODE=required. Signature availability may take time.

The project uses a database-backed async job queue, not Redis/BullMQ. Redis, pgvector/embedding-based RAG, OAuth, redaction, OCR, global upload quotas and multi-host production-grade isolation remain future work. Do not claim these are implemented.

## Free deployment considerations
Render's free instance may sleep and has ephemeral local disk. Cloud modes persist metadata and newly uploaded file bytes remotely, but job processing pauses while the instance is stopped. Render's public URL is accessible by anyone who knows it. The app is deliberately loopback-bound by default; **before** unrestricted public deployment add authentication/access restrictions, global quotas, real scanner and provider budgets, worker sandboxing and a security review. Use a restricted tester demo and synthetic documents only. Keep access credentials in server environment settings. To set CA in a cloud host, base64-encode the public CA certificate on your PC and set DATABASE_CA_BASE64 as an environment value; do not disable TLS verification.

## Known limitations
Storage adapter uses bounded buffered transfers (max 25 MB), not resumable multipart upload. Uploads, deletes and database transactions can fail independently; a crash or uncertain response can leave orphan files, so add reconciliation/retention. Delete revokes access immediately and logs a warning if physical cleanup fails; it cannot undo downloaded copies. Share links are bearer capabilities. Demo approval is not malware validation, and heuristic text risk is not a calibrated classifier. Document parsing and LLM outputs may be incomplete or inaccurate. Production hardening and actual benchmarks are not supplied.

Original standalone implementation based on Quick-Send project concept; not a fork or a push to GitHub.
