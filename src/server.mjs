import http from 'node:http';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { config } from './config.mjs';
import {
  storageMode,
  beginUpload,
  persistUpload,
  readObject,
  removeObject
} from './storage.mjs';
import {
  db, uuid, token, hash, log, view, json
} from './db.mjs';
import { extensions } from './extract.mjs';
import {
  answerQuestion,
  cloudEnabled
} from './intelligence.mjs';

const root = fileURLToPath(
  new URL('../public/', import.meta.url)
);
// ...............................................................BLOCK Point //////////////////////
// const inviteCode = process.env.DEMO_ACCESS_CODE || '';

// if (
//   (process.env.RENDER === 'true' || inviteCode) &&
//   inviteCode.length < 32
// ) {
//   throw new Error(
//     'DEMO_ACCESS_CODE must be at least 32 characters'
//   );
// }

// Error handling

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const check = (ok, status, message) => {
  if (!ok) throw new ApiError(status, message);
};

// Security headers

const headers = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'Cache-Control': 'no-store',
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=()'
};

function send(res, status, data, extra = {}) {
  if (res.headersSent || res.destroyed) return;

  res.writeHead(status, {
    ...headers,
    'Content-Type': 'application/json; charset=utf-8',
    ...extra
  });

  res.end(JSON.stringify(data));
}

async function body(req) {
  let b = [];
  let n = 0;

  for await (const c of req) {
    n += c.length;

    check(n <= 16384, 413, 'Request body too large');

    b.push(c);
  }

  try {
    const value = JSON.parse(
      Buffer.concat(b).toString('utf8') || '{}'
    );

    if (
      !value ||
      Array.isArray(value) ||
      typeof value !== 'object'
    ) {
      throw Error();
    }

    return value;

  } catch {
    throw new ApiError(400, 'Invalid JSON');
  }
}

// Authentication

async function owner(req) {
  const t = req.headers.authorization
    ?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];

  check(t, 401, 'A valid workspace token is required');

  const result = await db.prepare(
    'SELECT id FROM {{sessions}} WHERE token_hash=?'
  ).get(hash(t));

  check(result, 401, 'Workspace token not recognized');

  return result.id;
}

const owned = async (id, who) => {
  const f = await db.prepare(
    'SELECT * FROM {{files}} WHERE id=? AND owner=?'
  ).get(id, who);

  check(f, 404, 'File not found');

  return f;
};

const canShare = f =>
  f.state === 'ready' &&
  (
    config.scanMode === 'demo' ||
    json(f.scan_report)?.malware?.status === 'no-threat-detected'
  );

const requireReady = f =>
  check(
    canShare(f),
    409,
    'File is not approved for sharing under the current scan policy'
  );

// Rate limiting

const buckets = new Map();

function limit(key, max, window = 60000) {
  const now = Date.now();
  const item = buckets.get(key);

  if (item && item.until > now) {

    if (item.n >= max) {
      throw new ApiError(
        429,
        'Too many requests; try again shortly'
      );
    }

    item.n++;

  } else {

    if (buckets.size > 10000) {
      buckets.clear();
    }

    buckets.set(key, {
      n: 1,
      until: now + window
    });
  }
}

const cleanup = setInterval(() => {
  const now = Date.now();

  for (const [key, value] of buckets) {
    if (value.until < now) {
      buckets.delete(key);
    }
  }
}, 60000);

cleanup.unref();

// File upload

async function upload(req, res, who, url) {
  limit('upload:' + who, 20);

  const raw = url.searchParams.get('name') || '';
  const name = raw.normalize('NFC').trim();

  check(
    name.length > 0 &&
    name.length <= 180 &&
    !/[\x00-\x1f\x7f/\\]/.test(name),
    400,
    'Invalid filename'
  );

  const ext = name.split('.').pop().toLowerCase();

  check(
    extensions.has(ext) && name.includes('.'),
    415,
    'Supported formats: TXT, MD, CSV, JSON, PDF, DOCX, PNG, JPG'
  );

  check(
    req.headers['content-type'] === 'application/octet-stream',
    415,
    'Send raw file bytes as application/octet-stream'
  );

  const size = Number(req.headers['content-length']);

  check(
    Number.isSafeInteger(size) && size > 0,
    411,
    'Content-Length must be provided'
  );

  check(
    size <= config.maxBytes,
    413,
    'File exceeds upload limit'
  );

  const current = (
    await db.prepare(
      'SELECT COALESCE(SUM(size),0) AS total FROM {{files}} WHERE owner=?'
    ).get(who)
  ).total;

  check(
    current + size <= 100 * 1024 * 1024,
    413,
    'Workspace file quota (100 MB) exceeded'
  );

  const id = uuid();
  const stage = await beginUpload(id);

  let bytes = 0;
  let handle;
  let stored = false;
  let committed = false;

  const digest = crypto.createHash('sha256');

  try {
    handle = await fsp.open(
      stage.filePath,
      'wx',
      0o600
    );

    for await (const chunk of req) {
      bytes += chunk.length;

      check(
        bytes <= size && bytes <= config.maxBytes,
        413,
        'Upload exceeded declared length'
      );

      digest.update(chunk);

      await handle.writeFile(chunk);
    }

    check(
      bytes === size,
      400,
      'Incomplete upload'
    );

    await handle.sync();
    await handle.close();

    handle = null;

    if (stage.backend === 'supabase') {
      await persistUpload(id, stage);
      stored = true;
    }

    const now = Date.now();

    const f = await db.transaction(async tx => {

      if (db.mode === 'postgres') {
        await tx.prepare(
          'SELECT id FROM {{sessions}} WHERE id=? FOR UPDATE'
        ).get(who);
      }

      const { total } = await tx.prepare(
        'SELECT COALESCE(SUM(size),0) AS total FROM {{files}} WHERE owner=?'
      ).get(who);

      check(
        total + bytes <= 100 * 1024 * 1024,
        413,
        'Workspace quota exceeded'
      );

      await tx.prepare(`
        INSERT INTO {{files}} (
          id, owner, name, size, sha256,
          ext, storage_backend, ai_opt_in,
          created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        who,
        name,
        bytes,
        digest.digest('hex'),
        ext,
        stage.backend,
        url.searchParams.get('ai') === '1' ? 1 : 0,
        now,
        now
      );

      await tx.prepare(`
        INSERT INTO {{audit}} (
          owner, file_id, action, created_at
        )
        VALUES (?, ?, ?, ?)
      `).run(
        who,
        id,
        'upload:queued',
        now
      );

      return tx.prepare(
        'SELECT * FROM {{files}} WHERE id=?'
      ).get(id);
    });

    committed = true;

    send(res, 202, view(f));

  } catch (e) {

    if (handle) {
      await handle.close().catch(() => {});
    }

    if (
      !committed &&
      (stage.backend === 'local' || stored)
    ) {
      await removeObject(id, stage.backend)
        .catch(() => {
          console.error(
            '[api] orphan object may need reconciliation'
          );
        });
    }

    throw e;

  } finally {

    await stage.cleanup().catch(() => {
      console.error(
        '[api] temporary upload cleanup failed'
      );
    });
  }
}

// File download

async function download(res, f) {
  requireReady(f);

  let data;

  try {
    data = await readObject(f);

  } catch {
    throw new ApiError(
      410,
      'File missing or integrity verification failed'
    );
  }

  const name = encodeURIComponent(f.name)
    .replace(
      /['()*]/g,
      c => '%' + c.charCodeAt(0).toString(16).toUpperCase()
    );

  res.writeHead(200, {
    ...headers,
    'Content-Type': 'application/octet-stream',
    'Content-Length': data.length,
    'Content-Disposition':
      "attachment; filename*=UTF-8''" + name
  });

  res.end(data);
}

// Share link validation

async function shareLookup(t) {
  check(
    /^[A-Za-z0-9_-]{43}$/.test(t),
    404,
    'Share not found or expired'
  );

  const share = await db.prepare(`
    SELECT * FROM {{shares}}
    WHERE token_hash=?
      AND revoked=0
      AND expires_at>?
  `).get(hash(t), Date.now());

  check(
    share,
    404,
    'Share not found or expired'
  );

  const f = await db.prepare(
    'SELECT * FROM {{files}} WHERE id=?'
  ).get(share.file_id);

  check(f, 404, 'Share unavailable');

  requireReady(f);

  return { share, f };
}

// Main API router

async function route(req, res) {
  const url = new URL(
    req.url,
    'http://localhost'
  );

  const p = url.pathname;
  const m = req.method;
  const ip = req.socket.remoteAddress;

  limit('ip:' + ip, 240);

  if (
    req.headers.origin &&
    req.headers.origin !== ('http://' + req.headers.host) &&
    req.headers.origin !== ('https://' + req.headers.host)
  ) {
    throw new ApiError(
      403,
      'Cross-origin request denied'
    );
  }

  // Health check

  if (m === 'GET' && p === '/health') {

    const counts = await db.prepare(`
      SELECT state, COUNT(*) AS count
      FROM {{files}}
      GROUP BY state
    `).all();

    return send(res, 200, {
      status: 'ok',
      database: db.mode,
      storage: storageMode,
      scanMode: config.scanMode,
      queue: Object.fromEntries(
        counts.map(x => [x.state, x.count])
      )
    });
  }

  // Application configuration

  if (m === 'GET' && p === '/api/config') {

    return send(res, 200, {
      scanMode: config.scanMode,
      maxUploadMb: config.maxBytes / 1024 / 1024,
      cloudAI: cloudEnabled(),


  ////////////////////////////////////////// BLOCK Code ///////
    //  inviteRequired: Boolean(inviteCode),
     inviteRequired: false,

      formats: [...extensions]
    });
  }

  // Create workspace session

  if (m === 'POST' && p === '/api/session') {

    limit('sessions:' + ip, 15);


//////////////////////////////Block Code ////////////////////////////////
    // if (inviteCode) {

    //   const b = await body(req);

    //   check(
    //     typeof b.inviteCode === 'string' &&
    //     crypto.timingSafeEqual(
    //       Buffer.from(hash(b.inviteCode), 'hex'),
    //       Buffer.from(hash(inviteCode), 'hex')
    //     ),
    //     403,
    //     'Invalid demo access code'
    //   );
    // }

    const t = token();
    const id = uuid();

    await db.prepare(
      'INSERT INTO {{sessions}} VALUES(?,?,?)'
    ).run(
      id,
      hash(t),
      Date.now()
    );

    return send(res, 201, {
      token: t
    });
  }

  // Public sharing endpoints

  const pub = p.match(
    /^\/api\/public\/([A-Za-z0-9_-]+)(\/download)?$/
  );

  if (m === 'GET' && pub) {

    const { share, f } = await shareLookup(pub[1]);

    if (pub[2]) {

      await db.prepare(`
        UPDATE {{shares}}
        SET downloads=downloads+1
        WHERE id=?
      `).run(share.id);

      await log(
        f.owner,
        f.id,
        'share:download-request'
      );

      return download(res, f);
    }

    return send(res, 200, {
      name: f.name,
      size: f.size,
      type: f.ext,
      expiresAt: share.expires_at,
      security: {
        verdict: json(f.scan_report)?.verdict,
        malware: json(f.scan_report)?.malware
      },
      summary: share.include_summary
        ? json(f.summary)
        : null
    });
  }

  // Protected endpoints

  if (p.startsWith('/api/')) {

    const who = await owner(req);

    // List workspace files

    if (m === 'GET' && p === '/api/files') {

      const files = await db.prepare(`
        SELECT * FROM {{files}}
        WHERE owner=?
        ORDER BY created_at DESC
        LIMIT 200
      `).all(who);

      return send(res, 200, {
        files: files.map(view)
      });
    }

    // Audit history

    if (m === 'GET' && p === '/api/audit') {

      const events = await db.prepare(`
        SELECT
          file_id AS "fileId",
          action,
          created_at AS "createdAt"
        FROM {{audit}}
        WHERE owner=?
        ORDER BY id DESC
        LIMIT 40
      `).all(who);

      return send(res, 200, { events });
    }

    // Upload file

    if (m === 'POST' && p === '/api/files') {
      return upload(req, res, who, url);
    }

    const match = p.match(
      /^\/api\/files\/([a-f0-9-]{36})(?:\/(download|shares|ask|retry))?(?:\/([a-f0-9-]{36}))?$/
    );

    if (match) {

      const [, id, action, shareId] = match;

      const f = await owned(id, who);

      // File information

      if (m === 'GET' && !action) {

        return send(
          res,
          200,
          view(f)
        );
      }

      // Download owned file

      if (m === 'GET' && action === 'download') {

        await log(
          who,
          id,
          'owner:download-request'
        );

        return download(res, f);
      }

      // List sharing links

      if (
        m === 'GET' &&
        action === 'shares' &&
        !shareId
      ) {

        const shares = await db.prepare(`
          SELECT
            id,
            expires_at AS "expiresAt",
            include_summary AS "includeSummary",
            revoked,
            downloads,
            created_at AS "createdAt"
          FROM {{shares}}
          WHERE file_id=?
          ORDER BY created_at DESC
        `).all(id);

        return send(res, 200, { shares });
      }

      // Create sharing link

      if (
        m === 'POST' &&
        action === 'shares' &&
        !shareId
      ) {

        requireReady(f);

        const b = await body(req);
        const hours = Number(b.hours ?? 24);

        check(
          [1, 24, 168].includes(hours),
          400,
          'Expiry must be 1, 24 or 168 hours'
        );

        const t = token();
        const sid = uuid();
        const now = Date.now();

        await db.prepare(`
          INSERT INTO {{shares}} (
            id,
            file_id,
            token_hash,
            expires_at,
            include_summary,
            created_at
          )
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(
          sid,
          id,
          hash(t),
          now + hours * 3600000,
          b.includeSummary === true ? 1 : 0,
          now
        );

        await log(
          who,
          id,
          'share:created'
        );

        return send(res, 201, {
          id: sid,
          token: t,
          expiresAt: now + hours * 3600000
        });
      }

      // Revoke sharing link

      if (
        m === 'DELETE' &&
        action === 'shares' &&
        shareId
      ) {

        const result = await db.prepare(`
          UPDATE {{shares}}
          SET revoked=1
          WHERE id=? AND file_id=?
        `).run(shareId, id);

        check(
          result.changes,
          404,
          'Share not found'
        );

        await log(
          who,
          id,
          'share:revoked'
        );

        return send(res, 200, { ok: true });
      }

      // Ask AI about document

      if (m === 'POST' && action === 'ask') {

        requireReady(f);

        limit('ask:' + who, 12);

        const b = await body(req);

        check(
          typeof b.question === 'string' &&
          b.question.trim().length >= 3 &&
          b.question.length <= 500,
          400,
          'Question must be 3–500 characters'
        );

        check(
          f.intelligence_state === 'complete' &&
          f.document_text,
          409,
          'Document text is unavailable'
        );

        const sensitive = Object.values(
          json(f.scan_report)?.sensitive || {}
        ).some(n => n > 0);

        const answer = await answerQuestion(
          f.document_text,
          b.question.trim(),
          f.ai_opt_in === 1 &&
          !sensitive &&
          b.useCloud === true
        );

        return send(res, 200, answer);
      }

      // Retry failed processing job

      if (m === 'POST' && action === 'retry') {

        check(
          f.state === 'failed' ||
          (
            f.state === 'ready' &&
            f.intelligence_state === 'failed'
          ),
          409,
          'Only failed jobs can be retried'
        );

        const isReady = f.state === 'ready';

        await db.prepare(`
          UPDATE {{files}}
          SET
            state=?,
            intelligence_state=?,
            attempts=0,
            next_run=0,
            lease_until=0,
            claim_id=NULL,
            error=NULL,
            updated_at=?
          WHERE id=?
        `).run(
          isReady ? 'ready' : 'queued',
          isReady ? 'processing' : 'pending',
          Date.now(),
          id
        );

        await log(
          who,
          id,
          'job:manual-retry'
        );

        return send(
          res,
          202,
          view(await owned(id, who))
        );
      }

      // Delete file

      if (m === 'DELETE' && !action) {

        await db.prepare(`
          DELETE FROM {{files}}
          WHERE id=? AND owner=?
        `).run(id, who);

        await log(
          who,
          id,
          'file:deleted'
        );

        try {
          await removeObject(
            id,
            f.storage_backend
          );

        } catch {

          await log(
            who,
            id,
            'storage:delete-failed'
          );

          return send(res, 200, {
            ok: true,
            warning:
              'Access revoked; object cleanup needs attention'
          });
        }

        return send(res, 200, {
          ok: true
        });
      }
    }

    throw new ApiError(
      404,
      'Endpoint not found'
    );
  }

  // Static frontend

  const staticFiles = {
    '/': 'index.html',
    '/share': 'share.html',
    '/style.css': 'style.css',
    '/app.js': 'app.js',
    '/share.js': 'share.js'
  };

  if (m === 'GET' && staticFiles[p]) {

    const file = staticFiles[p];

    const type = file.endsWith('.css')
      ? 'text/css'
      : file.endsWith('.js')
        ? 'text/javascript'
        : 'text/html';

    res.writeHead(200, {
      ...headers,
      'Content-Type': type + '; charset=utf-8'
    });

    return res.end(
      await fsp.readFile(
        path.join(root, file)
      )
    );
  }

  throw new ApiError(
    404,
    'Not found'
  );
}

// HTTP server

const server = http.createServer((req, res) => {

  const start = Date.now();

  res.on('finish', () => {

    if (
      req.url.startsWith('/api/') &&
      res.statusCode >= 500
    ) {
      console.error(
        '[api]',
        req.method,
        res.statusCode,
        Date.now() - start + 'ms'
      );
    }
  });

  route(req, res).catch(e => {

    if (!e.status) {
      console.error(
        '[api]',
        e.code || e.name
      );
    }

    send(
      res,
      e.status || 500,
      {
        error: e.status
          ? e.message
          : 'Internal server error'
      }
    );
  });
});

server.requestTimeout = 120000;
server.headersTimeout = 15000;

server.listen(
  config.port,
  config.host,
  () => {
    console.log(
      '[api] http://' +
      config.host +
      ':' +
      config.port
    );
  }
);

// Graceful shutdown

function close() {

  server.close(async () => {

    await db.close();

    process.exit(0);
  });

  setTimeout(
    () => process.exit(1),
    5000
  ).unref();
}

process.on('SIGINT', close);
process.on('SIGTERM', close);