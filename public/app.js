const $ = id => document.getElementById(id);
const el = (tag, text, cls) => { const n = document.createElement(tag); if (text !== undefined && text !== null) n.textContent = text; if (cls) n.className = cls; return n; };
const append = (parent, ...items) => { parent.append(...items); return parent; };
let token = null,
    cfg = {},
    files = [],
    selected = null,
    picked = null,
    busy = false,
    lastDetail = '',
    polling = false;
    cfg = {}, files = [], selected = null, picked = null, busy = false, lastDetail = '', polling = false;
const date = x => new Date(x).toLocaleString();
const bytes = x => x < 1024 ? x + ' B' : x < 1048576 ? (x / 1024).toFixed(1) + ' KB' : (x / 1048576).toFixed(1) + ' MB';
async function api(path, options = {}, auth = true) {
    const headers = { ...(options.headers || {}) };
    if (auth && token) headers.Authorization = 'Bearer ' + token;
    if (options.body && typeof options.body === 'string') headers['Content-Type'] = 'application/json';
    const r = await fetch(path, { ...options, headers });
    if (!r.ok) { let m = 'Request failed (' + r.status + ')'; try { m = (await r.json()).error || m; } catch { } throw Error(m); }
    return r.json();
}
async function session() {
  localStorage.removeItem('quicksend-workspace');

  token = (
    await api('/api/session', {
      method: 'POST'
    }, false)
  ).token;
}
const stateLabel = f => f.state === 'ready' && f.security?.verdict === 'demo-approved' ? 'Demo approved' : f.state === 'ready' ? 'Ready' : f.state === 'queued' ? 'Queued' : f.state === 'scanning' ? 'Scanning' : f.state === 'blocked' ? 'Blocked' : 'Failed';
const stateTag = f => el('span', stateLabel(f), 'tag ' + (f.state === 'ready' ? (f.security?.verdict === 'demo-approved' ? 'amber' : 'green') : ['queued', 'scanning'].includes(f.state) ? 'blue' : 'red'));
const isShareable = f => f.state === 'ready' && (cfg.scanMode === 'demo' || f.security?.malware?.status === 'no-threat-detected');
function select(f) { selected = f.id; lastDetail = ''; renderFiles(); renderDetail(); }
function renderFiles() {
    $('total').textContent = files.length; $('ready').textContent = files.filter(isShareable).length;
    $('pending').textContent = files.filter(f => ['queued', 'scanning'].includes(f.state) || f.intelligenceState === 'processing').length;
    $('blocked').textContent = files.filter(f => ['blocked', 'failed'].includes(f.state)).length; $('file-count').textContent = files.length + ' files';
    const parent = $('files'); parent.replaceChildren();
    if (!files.length) { parent.append(append(el('div', null, 'empty'), el('span', '▤', 'empty-icon'), el('h2', 'Your workspace is empty'), el('p', 'Upload a file to start its processing pipeline.'))); return; }
    for (const f of files) {
        const item = el('button', null, 'file-row' + (selected === f.id ? ' selected' : '')); item.type = 'button'; item.addEventListener('click', () => select(f));
        append(item, el('span', f.type.toUpperCase(), 'file-icon'), append(el('div'), el('span', f.name, 'file-name'), el('small', bytes(f.size) + ' · ' + new Date(f.createdAt).toLocaleDateString(), 'file-meta')), stateTag(f)); parent.append(item);
    }
}
function kv(p, k, v) { p.append(append(el('div', null, 'kv'), el('span', k), el('strong', String(v ?? '—')))); }
function section(p, title) { const s = append(el('section', null, 'detail-section'), el('h3', title)); p.append(s); return s; }
function button(label, callback, cls) { const b = el('button', label, cls); b.type = 'button'; b.addEventListener('click', callback); return b; }
function profile(parent, profile) {
    if (!profile) return;
    const s = section(parent, 'CSV data profile'); s.append(el('p', profile.note, 'subtle'));
    if (!profile.fields) return; kv(s, 'Rows analyzed', profile.rowsAnalyzed); kv(s, 'Columns', profile.columns);
    const table = el('table'), thead = el('thead'), head = el('tr');
    for (const h of ['Column', 'Missing', 'Unique', 'Min', 'Max', 'Mean']) head.append(el('th', h)); thead.append(head); table.append(thead);
    const tbody = el('tbody'); for (const f of profile.fields) { const r = el('tr'); for (const value of [f.name, f.missing, f.unique, f.min, f.max, f.mean === undefined ? undefined : Number(f.mean.toFixed(3))]) r.append(el('td', value === undefined ? '—' : String(value))); tbody.append(r); } table.append(tbody); s.append(append(el('div', null, 'table-scroll'), table));
}
async function download(f) { try { const r = await fetch('/api/files/' + f.id + '/download', { headers: { Authorization: 'Bearer ' + token } }); if (!r.ok) throw Error((await r.json()).error); const url = URL.createObjectURL(await r.blob()), a = el('a'); a.href = url; a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000); } catch (e) { alert(e.message); } }
async function renderShares(f, container) {
    try {
        const { shares } = await api('/api/files/' + f.id + '/shares');
        container.replaceChildren(); if (!shares.length) { container.append(el('p', 'No sharing links yet.', 'subtle')); return; }
        for (const sh of shares) {
            const expired = sh.expiresAt <= Date.now(), status = sh.revoked ? 'Revoked' : expired ? 'Expired' : 'Active';
            const r = append(el('div', null, 'share-row'), append(el('div'), el('strong', status + ' · ' + sh.downloads + ' download requests'), el('p', 'Expires ' + date(sh.expiresAt), 'subtle')));
            if (!sh.revoked && !expired) r.append(button('Revoke', async () => { try { await api('/api/files/' + f.id + '/shares/' + sh.id, { method: 'DELETE' }); await renderShares(f, container); await refresh(); } catch (e) { alert(e.message); } }, 'secondary'));
            container.append(r);
        }
    } catch (e) { container.textContent = e.message; }
}
function renderDetail() {
    const parent = $('detail'), f = files.find(x => x.id === selected);
    if (!f) { if (lastDetail === 'empty') return; lastDetail = 'empty'; parent.replaceChildren(append(el('div', null, 'empty'), el('span', '▤', 'empty-icon'), el('h2', 'No document selected'), el('p', 'Choose a file to view its security report, summary and sharing controls.'))); return; }
    const signature = JSON.stringify(f); if (lastDetail === signature) return; lastDetail = signature; parent.replaceChildren();
    append(parent, append(el('div', null, 'detail-head'), append(el('div'), el('h2', f.name), el('p', bytes(f.size) + ' · ' + f.type.toUpperCase(), 'subtle')), stateTag(f)));
    const sec = section(parent, 'Security report');
    if (!f.security) { sec.append(el('p', f.error || 'Queued for file validation and malware policy checks. Sharing is disabled until the security stage completes.', 'subtle')); }
    else {
        kv(sec, 'Policy verdict', f.security.verdict); kv(sec, 'File format', f.security.fileType);
        kv(sec, 'Malware', f.security.malware?.status + ' (' + (f.security.malware?.engine || 'none') + ')');
        if (f.security.spam) { kv(sec, 'Content risk', f.security.spam.level + (f.security.spam.score !== null ? ' · ' + f.security.spam.score + '/100' : '')); sec.append(el('p', f.security.spam.method, 'subtle')); if (f.security.spam.signals.length) sec.append(el('p', f.security.spam.signals.join(' · '), 'report')); }
        if (f.security.sensitive) { const counts = Object.entries(f.security.sensitive).filter(([, n]) => n); kv(sec, 'Potential sensitive items', counts.reduce((s, [, n]) => s + n, 0)); if (counts.length) sec.append(el('p', counts.map(([k, n]) => k + ': ' + n).join(' · '), 'report')); }
        if (f.security.reason) sec.append(el('p', f.security.reason, 'error'));
    }
    const detail = section(parent, 'Document intelligence'); kv(detail, 'Status', f.intelligenceState);
    if (f.summary) {
        const sm = f.summary; detail.append(el('p', sm.aiOverview || sm.overview, 'report')); detail.append(el('p', sm.aiOverview ? 'Cloud-generated summary; verify against source.' : sm.method === 'local-extractive' ? 'Local extractive summary (selected source passages).' : 'No extractable text.', 'subtle'));
        if (sm.aiStatus) detail.append(el('p', 'AI: ' + sm.aiStatus, 'subtle')); if (sm.note) detail.append(el('p', sm.note, 'subtle'));
        if (sm.keywords?.length) kv(detail, 'Keywords', sm.keywords.join(', '));
        profile(parent, sm.profile);
    } else detail.append(el('p', f.error || 'Summary will appear after the security checks.', 'subtle'));
    if (f.intelligenceState === 'complete' && isShareable(f)) {
        const ask = section(parent, 'Ask this document'); ask.append(el('p', 'Search source excerpts. Generative answers are optional when cloud AI is configured and allowed.', 'subtle'));
        const question = el('input'); question.type = 'text'; question.placeholder = 'e.g. What are the key findings?'; question.maxLength = 500;
        const result = el('div'), cloud = el('input'); cloud.type = 'checkbox'; cloud.disabled = !cfg.cloudAI;
        const go = button('Ask', async () => { go.disabled = true; result.textContent = 'Searching…'; try { const ans = await api('/api/files/' + f.id + '/ask', { method: 'POST', body: JSON.stringify({ question: question.value, useCloud: cloud.checked }) }); result.replaceChildren(el('p', ans.answer, 'report'), el('p', 'Method: ' + ans.method, 'subtle')); for (const ex of ans.sources) result.append(el('p', 'Excerpt ' + ex.id + ': ' + ex.text, 'report')); } catch (e) { result.textContent = e.message; } finally { go.disabled = false; } });
        ask.append(append(el('div', null, 'ask-row'), question, go), append(el('label', null, 'check'), cloud, el('span', 'Use cloud AI if authorized for this upload')), result);
    }
    const share = section(parent, 'Sharing & file actions'), actions = el('div', null, 'actions');
    if (isShareable(f)) {
        const expiry = el('select'); for (const [v, t] of [[1, '1 hour'], [24, '24 hours'], [168, '7 days']]) { const opt = el('option', t); opt.value = v; expiry.append(opt); } expiry.value = '24';
        const include = el('input'); include.type = 'checkbox'; const output = el('div'); const shares = el('div');
        const create = button('Create share link', async () => { create.disabled = true; try { const sh = await api('/api/files/' + f.id + '/shares', { method: 'POST', body: JSON.stringify({ hours: Number(expiry.value), includeSummary: include.checked }) }); const link = location.origin + '/share#' + sh.token; const inp = el('input'); inp.type = 'text'; inp.readOnly = true; inp.value = link; output.replaceChildren(el('p', 'Copy now; the access token is not stored in plaintext.', 'subtle'), append(el('div', null, 'link-row'), inp, button('Copy', async () => { try { await navigator.clipboard.writeText(link); } catch { inp.select(); } }, 'secondary'))); await renderShares(f, shares); await refresh(); } catch (e) { output.textContent = e.message; } finally { create.disabled = false; } });
        append(share, append(el('div', null, 'actions'), expiry, create), append(el('label', null, 'check'), include, el('span', 'Include summary for recipient')), output, shares); renderShares(f, shares);
        actions.append(button('Download file', () => download(f), 'secondary'));
    }
    if (f.state === 'failed' || f.intelligenceState === 'failed') actions.append(button('Retry job', async () => { try { await api('/api/files/' + f.id + '/retry', { method: 'POST' }); await refresh(); } catch (e) { alert(e.message); } }, 'secondary'));
    actions.append(button('Delete file', async () => { if (!confirm('Delete this file and revoke all its share links?')) return; try { await api('/api/files/' + f.id, { method: 'DELETE' }); selected = null; await refresh(); } catch (e) { alert(e.message); } }, 'danger'));
    share.append(actions); const integrity = section(parent, 'File fingerprint'); integrity.append(el('p', f.sha256, 'report'));
}
async function refresh() {
    if (polling) return; polling = true; try {
        const [data, activity] = await Promise.all([api('/api/files'), api('/api/audit')]); files = data.files;
        if (selected && !files.some(f => f.id === selected)) selected = null;
        renderFiles(); renderDetail(); const p = $('events'); p.replaceChildren();
        if (!activity.events.length) p.append(el('p', 'No events yet.', 'subtle'));
        for (const ev of activity.events) p.append(append(el('div', null, 'event'), el('span', ev.action + ' · ' + (files.find(f => f.id === ev.fileId)?.name || ev.fileId?.slice(0, 8) || '')), el('time', date(ev.createdAt))));
    } catch (e) { $('notice').textContent = e.message; $('notice').className = 'notice warn'; } finally { polling = false; }
}
function pick(file) { if (!file) return; picked = file; $('file-label').textContent = file.name + ' · ' + bytes(file.size); $('upload-btn').disabled = busy; $('upload-message').textContent = ''; }
$('file').addEventListener('change', () => pick($('file').files[0]));
for (const event of ['dragover', 'dragleave', 'drop']) $('dropzone').addEventListener(event, e => { e.preventDefault(); $('dropzone').classList.toggle('drag', event === 'dragover'); if (event === 'drop') pick(e.dataTransfer.files[0]); });
$('upload-btn').addEventListener('click', async () => {
    if (!picked || busy) return; busy = true; $('upload-btn').disabled = true; $('upload-progress').hidden = false; $('upload-message').textContent = 'Uploading into quarantine…';
    try {
        const f = await api('/api/files?name=' + encodeURIComponent(picked.name) + '&ai=' + ($('cloud').checked ? '1' : '0'), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: picked });
        selected = f.id; lastDetail = ''; picked = null; $('file').value = ''; $('file-label').textContent = 'Drag and drop your file here'; $('upload-message').textContent = 'Upload accepted. The background worker is processing your file.'; await refresh();
    } catch (e) { $('upload-message').textContent = e.message; } finally { busy = false; $('upload-progress').hidden = true; $('upload-btn').disabled = !picked; }
});
$('refresh').addEventListener('click', refresh);
try {
    cfg = await api('/api/config', {}, false); await session();
    $('notice').className = 'notice' + (cfg.scanMode === 'demo' ? ' warn' : '');
    $('notice').textContent = cfg.scanMode === 'demo' ? 'Demo scan mode — format checks and heuristic rules are active. No real malware scanner is running; demo approvals are unverified.' : 'Required scan mode — sharing is fail-closed unless ClamAV returns a clean verdict. No scanner guarantees safety.';
    $('format-label').textContent = cfg.formats.map(x => x.toUpperCase()).join(', ') + ' · ' + cfg.maxUploadMb + ' MB max';
    $('cloud').disabled = !cfg.cloudAI; $('cloud-note').textContent = cfg.cloudAI ? 'May send document excerpts to the configured provider. Only enable for non-confidential content.' : 'Cloud AI not configured; local intelligence is active.';
    await refresh(); setInterval(refresh, 2500);
} catch (e) { $('notice').textContent = e.message; $('notice').className = 'notice warn'; }
