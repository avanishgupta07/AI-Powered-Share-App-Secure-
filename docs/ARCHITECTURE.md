# Engineering architecture and trade-offs

## Why an independent worker?
File extraction and scanner network I/O are not performed in the upload HTTP request. Upload streams bytes into a UUID-named private object, checks declared length and quota, calculates SHA-256, then commits metadata with state queued. Worker leases are persisted in SQLite. Atomic UPDATE RETURNING claims one job, and a claim ID fences stale worker updates. Jobs retry up to 3 attempts after failures; expired leases can be reclaimed. A crash before metadata insert can leave an orphan object, which is an explicit TODO for a production reconciler.

## State machine

```text
queued -> scanning -> ready
          |           + intelligence: processing -> complete | unavailable | failed
          + blocked (invalid type / detected threat / high-risk text)
          + queued (transient failure)
          + failed (attempts exhausted)
```

Only ready is eligible for downloads, and required scanner mode also checks the persisted ClamAV verdict. The intelligence stage can fail while file security remains approved. Owner deletion removes metadata and share rows, stops future access, and attempts to delete the object. Neither the worker nor API serves the data directory as static files.

## Security threat model
Assume users can upload misleading names/content, recipients can forward bearer links, jobs can crash, parsers may fail, and extracted text can contain prompt injections. Do not assume a document is trustworthy because an LLM analyzed it. File format checks, signature scanner integration, risk scoring, access authorization, upload and archive caps, no inline HTML serving, and explicit cloud opt-in reduce risks. No external URL from documents is fetched; the LLM has no tools. PII detection is not comprehensive. Run parsers in restricted containers before hostile public deployment.

## Persistence
SQLite WAL allows simultaneous reads and worker/API updates on one host. sessions store hashes of 256-bit random tokens; files store owner ID, hash, state, lease and reports; shares store hashed expiring capabilities and revocation; audit stores owner/action and timestamp. Raw files are separate from database metadata. Summaries and extracted text are retained in database until owner deletion; use encrypted storage and appropriate retention policies for confidential data.

## Scale roadmap
1. Replace private local objects with private S3-compatible bucket, presigned multipart uploads, lifecycle policies, object version checks and cleanup.
2. Replace SQLite queue with durable broker (BullMQ/Redis or equivalent) plus transactional outbox, idempotent job stages and dead-letter handling.
3. Split parser and scanner into sandboxed, non-root workers; configure bounded CPU/memory/time/concurrency.
4. Add calibrated spam/phishing classifier evaluated with labeled non-sensitive examples; report precision, recall, false positives and threshold trade-offs.
5. Add embedding/vector retrieval with metadata and access isolation; evaluate retrieval recall and factuality, and implement AI cost budget and privacy review.
6. Add identity provider, HTTPS, distributed quotas, metrics/tracing, security review, integration and load tests against intended deployment.

## V2 cloud adapter update
DB_MODE=postgres uses an asynchronous connection pool and a private quicksend schema. The original SQLite path remains as an offline fallback. PostgreSQL worker claims use SKIP LOCKED; owner-level locking protects upload quota updates. STORAGE_MODE=supabase uses a private bucket; file metadata keeps storage_backend to distinguish previous local objects from new cloud objects. Cloud download/processing verifies stored SHA-256 and byte length; temporary staging is removed when possible. The database still owns the durable queue; Redis is a future enhancement.
