# API reference

Base URL: http://127.0.0.1:3000. JSON except file upload and downloads.

Private endpoints require `Authorization: Bearer <workspace token>`. The UI creates a workspace by POSTing to /api/session and retains its owner token locally. Do not share the owner token.

| Method | Route | Result |
|---|---|---|
| GET | /health | Queue state counts and scan mode; intended for local checks |
| GET | /api/config | Supported upload types, limit, cloud availability |
| POST | /api/session | 201 {token} |
| POST | /api/files?name=report.txt&ai=0 | 202 file metadata; raw bytes, Content-Type application/octet-stream, Content-Length |
| GET | /api/files | Owner files (most recent 200) |
| GET | /api/files/:id | Owner file metadata + report and summary |
| GET | /api/files/:id/download | Owner binary attachment if eligible |
| POST | /api/files/:id/shares | 201 {id,token,expiresAt}; body {hours:1,includeSummary:false}; hours 1/24/168 |
| GET | /api/files/:id/shares | Share records, no plaintext token |
| DELETE | /api/files/:id/shares/:shareId | Revoke link |
| POST | /api/files/:id/ask | {question:"...",useCloud:false}; answer + retrieved excerpts |
| POST | /api/files/:id/retry | 202 requeue failed stage |
| DELETE | /api/files/:id | Remove metadata, revoke associated links, attempt object removal |
| GET | /api/audit | Latest 40 owner audit events |
| GET | /api/public/:token | Public shared metadata; summary only if opted in |
| GET | /api/public/:token/download | Public attachment if link and file state allow |

Errors contain {"error":"message"} and use 400/401/403/404/409/410/411/413/415/429/500 as applicable. Public shares are bearer capabilities. The UI constructs links in the form `/share#TOKEN`; it does not place credentials in the page URL query string. The recipient page calls the relevant public API with the token.

The UI's download count is a count of authorized public download requests, not confirmed completed downloads. All endpoint identifiers are scoped to authenticated owners except the public share routes.

## cURL example (bash)

```sh
curl -X POST http://127.0.0.1:3000/api/session
# Copy the returned token.
TOKEN='paste-token-here'
curl -X POST 'http://127.0.0.1:3000/api/files?name=employee-policy.txt&ai=0' \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/octet-stream' \
  --data-binary @samples/employee-policy.txt
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:3000/api/files
```
On Windows PowerShell use curl.exe and adapt the token variable syntax, or use the browser interface.

## V2 response fields
The health response also identifies `database` (sqlite/postgres) and `storage` (local/supabase). Owner file metadata includes `storageBackend`. Public share downloads always go through the authorization and integrity-checked API rather than bypassing it via a public bucket.
