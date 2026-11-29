// GitHub integration using a personal access token and the GitHub REST API (no backend needed).
const API = 'https://api.github.com';
const TKEY = 'wce:ghtoken';
const LKEY = 'wce:ghlink';

export const getToken = () => localStorage.getItem(TKEY) || '';
export const setToken = (t) => (t ? localStorage.setItem(TKEY, t) : localStorage.removeItem(TKEY));
export const getLink = () => { try { return JSON.parse(localStorage.getItem(LKEY)); } catch { return null; } };
export const setLink = (l) => { try { l ? localStorage.setItem(LKEY, JSON.stringify(l)) : localStorage.removeItem(LKEY); } catch {} };

const bp = (b) => b.split('/').map(encodeURIComponent).join('/');

async function gh(path, { method = 'GET', body, raw = false } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      Authorization: 'Bearer ' + getToken(),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = (await res.json()).message || msg; } catch {}
    const e = new Error(msg);
    e.status = res.status;
    throw e;
  }
  if (raw) return res.arrayBuffer();
  return res.status === 204 ? null : res.json();
}

export const whoami = () => gh('/user');

export async function listRepos() {
  const all = [];
  for (let page = 1; page <= 3; page++) {
    const batch = await gh(`/user/repos?per_page=100&sort=pushed&page=${page}`);
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all.map((r) => ({ full_name: r.full_name, default_branch: r.default_branch, private: r.private }));
}

const IGNORE = /(^|\/)(node_modules|\.git|dist|build|\.next|vendor)\//;
const BINARY = /\.(png|jpe?g|gif|webp|ico|bmp|pdf|zip|gz|tar|woff2?|ttf|otf|eot|mp[34]|mov|avi|wasm|exe|dll|so|dylib|pyc|class|jar|psd|sketch)$/i;
const MAX_FILES = 150;

// Downloads the text files of a branch.
export async function loadRepo(repo, branch, onProgress = () => {}) {
  const ref = await gh(`/repos/${repo}/git/ref/heads/${bp(branch)}`);
  const head = ref.object.sha;
  const commit = await gh(`/repos/${repo}/git/commits/${head}`);
  const tree = await gh(`/repos/${repo}/git/trees/${commit.tree.sha}?recursive=1`);
  const blobs = tree.tree.filter((t) => t.type === 'blob');
  const wanted = blobs.filter((t) => !IGNORE.test(t.path) && !BINARY.test(t.path) && t.size <= 1_000_000).slice(0, MAX_FILES);
  const files = {}, base = {};
  let done = 0;
  const queue = [...wanted];
  const dec = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (queue.length) {
      const t = queue.shift();
      try {
        const text = dec.decode(await gh(`/repos/${repo}/git/blobs/${t.sha}`, { raw: true }));
        if (!text.includes('\u0000')) { files[t.path] = text; base[t.path] = { sha: t.sha, mode: t.mode }; }
      } catch (e) { if (e.status === 401 || e.status === 403) throw e; }
      onProgress(++done, wanted.length);
    }
  }));
  return { files, base, head, skipped: blobs.length - Object.keys(files).length, truncated: tree.truncated };
}

async function blobSha(text) {
  const body = new TextEncoder().encode(text);
  const head = new TextEncoder().encode(`blob ${body.length}\0`);
  const all = new Uint8Array(head.length + body.length);
  all.set(head);
  all.set(body, head.length);
  const h = await crypto.subtle.digest('SHA-1', all);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Compares the editor's files with what was downloaded.
export async function computeChanges(files, base) {
  const out = [];
  for (const [path, content] of Object.entries(files)) {
    if (!(path in base)) out.push({ path, status: 'added', content });
    else if ((await blobSha(content)) !== base[path].sha) out.push({ path, status: 'modified', content });
  }
  for (const path of Object.keys(base)) if (!(path in files)) out.push({ path, status: 'deleted' });
  return out;
}

// Creates one commit with all changes. Pass newBranch to push to a new branch instead.
export async function commitChanges(link, changes, message, newBranch) {
  const { repo } = link;
  if (!newBranch) {
    const cur = await gh(`/repos/${repo}/git/ref/heads/${bp(link.branch)}`);
    if (cur.object.sha !== link.head) throw new Error('The branch changed on GitHub after you opened it. Commit to a new branch name, or use Pull (this replaces your local files).');
  }
  const parent = await gh(`/repos/${repo}/git/commits/${link.head}`);
  const base = { ...link.base };
  const entries = [];
  for (const c of changes) {
    if (c.status === 'deleted') {
      entries.push({ path: c.path, mode: base[c.path].mode, type: 'blob', sha: null });
      delete base[c.path];
    } else {
      const b = await gh(`/repos/${repo}/git/blobs`, { method: 'POST', body: { content: c.content, encoding: 'utf-8' } });
      const mode = base[c.path]?.mode || '100644';
      entries.push({ path: c.path, mode, type: 'blob', sha: b.sha });
      base[c.path] = { sha: b.sha, mode };
    }
  }
  const tree = await gh(`/repos/${repo}/git/trees`, { method: 'POST', body: { base_tree: parent.tree.sha, tree: entries } });
  const commit = await gh(`/repos/${repo}/git/commits`, { method: 'POST', body: { message, tree: tree.sha, parents: [link.head] } });
  const branch = newBranch || link.branch;
  if (newBranch) await gh(`/repos/${repo}/git/refs`, { method: 'POST', body: { ref: 'refs/heads/' + newBranch, sha: commit.sha } });
  else await gh(`/repos/${repo}/git/refs/heads/${bp(branch)}`, { method: 'PATCH', body: { sha: commit.sha } });
  return { sha: commit.sha, branch, base };
}
