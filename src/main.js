import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import cssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker';
import htmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';
import { loadFiles, saveFiles, getTheme, setThemePref, getSettings, saveSettings } from './store.js';
import { buildRun, runPython, preloadPython, pythonReady } from './runner.js';
import { makeLink, readLink } from './share.js';
import { exportZip, importZip } from './zip.js';
import { TEMPLATES } from './templates.js';

self.MonacoEnvironment = {
  getWorker(_, label) {
    if (label === 'json') return new jsonWorker();
    if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker();
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker();
    if (label === 'typescript' || label === 'javascript') return new tsWorker();
    return new editorWorker();
  },
};

const ts = monaco.languages.typescript;
ts.typescriptDefaults.setCompilerOptions({ target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext, allowNonTsExtensions: true });

const $ = (id) => document.getElementById(id);
const extOf = (n) => (n.includes('.') ? n.split('.').pop().toLowerCase() : '');
const dirOf = (n) => (n.includes('/') ? n.slice(0, n.lastIndexOf('/') + 1) : '');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const badPath = (n) => /\\|^\/|\/\/|\.\.|\/$/.test(n);

const files = loadFiles();
const settings = getSettings();
let open = Object.keys(files).slice(0, 2);
let active = open[0] || null;
let lastRun = null;
const models = {};
const views = {};
let saveTimer, runTimer;

const editor = monaco.editor.create($('ed'), {
  theme: 'vs-dark', automaticLayout: true, scrollBeyondLastLine: false,
  bracketPairColorization: { enabled: true }, model: null,
  detectIndentation: false, insertSpaces: true,
});

function applySettings() {
  editor.updateOptions({
    fontSize: settings.fontSize, tabSize: settings.tabSize,
    wordWrap: settings.wordWrap ? 'on' : 'off', minimap: { enabled: settings.minimap },
  });
}
applySettings();

const flash = (msg) => { $('sSave').textContent = msg; };
function persist() { flash(saveFiles(files) ? 'Saved' : 'Save failed: browser storage is full'); }

function getModel(name) {
  if (!models[name]) {
    const m = monaco.editor.createModel(files[name], undefined, monaco.Uri.file('/' + name));
    m.onDidChangeContent(() => {
      files[name] = m.getValue();
      flash('Saving…');
      clearTimeout(saveTimer);
      saveTimer = setTimeout(persist, 500);
      if (settings.autorun && lastRun && lastRun in files && extOf(lastRun) !== 'py' && $('panel').classList.contains('show')) {
        clearTimeout(runTimer);
        runTimer = setTimeout(() => run(lastRun), 700);
      }
    });
    models[name] = m;
  }
  return models[name];
}

function dropModel(name) {
  if (models[name]) { models[name].dispose(); delete models[name]; }
  delete views[name];
}

function resetProject(newFiles) {
  Object.keys(models).forEach(dropModel);
  Object.keys(files).forEach((k) => delete files[k]);
  Object.assign(files, newFiles);
  open = Object.keys(files).slice(0, 2);
  active = open[0] || null;
  lastRun = null;
  persist();
  render();
}

function mergeFiles(list) {
  for (const [k, v] of Object.entries(list)) { files[k] = v; dropModel(k); }
  persist();
  const first = Object.keys(list)[0];
  first ? openFile(first) : render();
}

function openFile(name) {
  if (!(name in files)) return;
  if (active && editor.getModel()) views[active] = editor.saveViewState();
  if (!open.includes(name)) open.push(name);
  active = name;
  render();
}

function closeTab(name) {
  const i = open.indexOf(name);
  if (i < 0) return;
  open.splice(i, 1);
  if (active === name) active = open[Math.min(i, open.length - 1)] || null;
  render();
}

function newFile() {
  const n = (prompt('File path (e.g. main.py or src/app.js):') || '').trim();
  if (!n) return;
  if (badPath(n)) return alert('Use a path like app.js or src/app.js.');
  if (n in files) return alert('A file with that name already exists.');
  files[n] = '';
  persist();
  openFile(n);
}

const under = (p) => Object.keys(files).filter((k) => k === p || k.startsWith(p + '/'));

function renamePath(old) {
  const n = (prompt('Rename to:', old) || '').trim();
  if (!n || n === old) return;
  if (badPath(n)) return alert('Use a path like app.js or src/app.js.');
  const moves = under(old);
  if (moves.some((k) => n + k.slice(old.length) in files)) return alert('A file with that name already exists.');
  for (const k of moves) {
    const nk = n + k.slice(old.length);
    files[nk] = files[k];
    delete files[k];
    dropModel(k);
    open = open.map((x) => (x === k ? nk : x));
    if (active === k) active = nk;
    if (lastRun === k) lastRun = nk;
  }
  persist();
  render();
}

function deletePath(p) {
  const hit = under(p);
  if (!confirm(`Delete ${p}${hit.length > 1 ? ` and ${hit.length} files inside it` : ''}? This can't be undone.`)) return;
  for (const k of hit) {
    delete files[k];
    dropModel(k);
    open = open.filter((x) => x !== k);
    if (active === k) active = open[0] || null;
  }
  persist();
  render();
}

// Folder tree: folders are implied by file paths (e.g. src/app.js).
const closed = new Set();

function buildTree(names) {
  const root = {};
  for (const n of names) {
    const parts = n.split('/');
    let c = root;
    for (const d of parts.slice(0, -1)) c = typeof c[d] === 'object' ? c[d] : (c[d] = {});
    c[parts.at(-1)] = n;
  }
  return root;
}

function el(cls, html, onclick, name) {
  const d = document.createElement('div');
  d.className = cls;
  d.tabIndex = 0;
  d.innerHTML = html;
  d.firstChild.textContent = name;
  d.onclick = onclick;
  d.onkeydown = (e) => { if (e.key === 'Enter') onclick(); };
  return d;
}

function treeRows(node, prefix, depth) {
  const isDir = (k) => typeof node[k] === 'object';
  const keys = Object.keys(node).sort((a, b) => isDir(a) !== isDir(b) ? (isDir(a) ? -1 : 1) : a.localeCompare(b));
  return keys.flatMap((k) => {
    const pad = 10 + depth * 14 + 'px';
    const btns = '<button aria-label="Rename">Rename</button><button aria-label="Delete">Delete</button>';
    const wire = (d, path) => {
      d.style.paddingLeft = pad;
      const [r, x] = d.querySelectorAll('button');
      r.onclick = (e) => { e.stopPropagation(); renamePath(path); };
      x.onclick = (e) => { e.stopPropagation(); deletePath(path); };
      return d;
    };
    if (!isDir(k)) {
      const path = node[k];
      return [wire(el('file' + (path === active ? ' on' : ''), '<span></span>' + btns, () => openFile(path), k), path)];
    }
    const path = prefix + k;
    const shut = closed.has(path);
    const d = wire(el('file', '<span></span>' + btns, () => { shut ? closed.delete(path) : closed.add(path); render(); }, (shut ? '▸ ' : '▾ ') + k), path);
    return [d, ...(shut ? [] : treeRows(node[k], path + '/', depth + 1))];
  });
}

function render() {
  const names = Object.keys(files).sort();
  $('count').textContent = names.length;
  $('files').replaceChildren(...treeRows(buildTree(names), '', 0));
  $('tabs').replaceChildren(...open.map((n) => {
    const t = el('tab' + (n === active ? ' on' : ''), '<span></span><button aria-label="Close tab">×</button>', () => openFile(n), n);
    t.querySelector('button').onclick = (e) => { e.stopPropagation(); closeTab(n); };
    return t;
  }));
  if (active) {
    const m = getModel(active);
    editor.setModel(m);
    if (views[active]) editor.restoreViewState(views[active]);
    editor.focus();
    $('sLang').textContent = m.getLanguageId();
    $('empty').style.display = 'none';
    if (extOf(active) === 'py') preloadPython();
  } else {
    editor.setModel(null);
    $('sLang').textContent = '';
    $('empty').style.display = 'grid';
  }
}

// ---------- Run ----------
function showPanel(mode, title) {
  $('panel').classList.add('show');
  $('ptitle').textContent = title;
  $('out').style.display = mode === 'frame' ? 'none' : 'block';
  $('frame').style.display = mode === 'frame' ? 'block' : 'none';
  $('pClear').style.display = mode === 'frame' ? 'none' : 'inline';
}

function showMessage(text) {
  showPanel('log', 'Output');
  const d = document.createElement('div');
  d.className = 'err';
  d.textContent = text;
  $('out').replaceChildren(d);
}

async function transpile(name) {
  const m = getModel(name);
  const worker = await (await ts.getTypeScriptWorker())(m.uri);
  const res = await worker.getEmitOutput(m.uri.toString());
  const js = res.outputFiles.find((f) => f.name.endsWith('.js'));
  if (!js) throw new Error('The compiler produced no output.');
  return js.text;
}

async function run(name = active) {
  if (!name || !(name in files)) return;
  persist();
  let target = name;
  if (extOf(name) === 'css' && dirOf(name) + 'index.html' in files) target = dirOf(name) + 'index.html';
  lastRun = target;
  let tsCode;
  if (extOf(target) === 'ts') {
    try { tsCode = await transpile(target); } catch (e) { return showMessage('TypeScript could not be compiled: ' + e.message); }
  }
  const r = buildRun(files, target, tsCode);
  if (r.mode === 'frame') {
    showPanel('frame', 'Preview: ' + target);
    $('frame').srcdoc = r.srcdoc;
  } else if (r.mode === 'log') {
    showPanel('log', 'Output: ' + target);
    $('out').textContent = '';
    $('frame').srcdoc = r.srcdoc;
  } else if (r.mode === 'python') {
    showPanel('log', 'Output: ' + target);
    $('out').textContent = '';
    $('frame').srcdoc = '';
    if (!pythonReady()) addLine('info', 'Starting Python. This only happens once per visit (about 10 MB).');
    runPython(r.code);
  } else {
    showMessage(`.${r.ext} files can't be run here. You can run HTML, CSS (through index.html), Markdown, JavaScript, TypeScript and Python.`);
  }
}

function addLine(type, text) {
  const line = document.createElement('div');
  if (type === 'error') line.className = 'err';
  line.textContent = text;
  $('out').append(line);
  $('out').scrollTop = $('out').scrollHeight;
}

window.addEventListener('message', (e) => {
  const d = e.data;
  if (d && d.wce) addLine(d.t, d.m);
});

// ---------- Go to file (Ctrl+P) ----------
let qsel = 0, qmatches = [];
function openQuick() { $('qo').classList.add('show'); $('qoIn').value = ''; quickFilter(); $('qoIn').focus(); }
function closeQuick() { $('qo').classList.remove('show'); editor.focus(); }
function quickFilter() {
  const q = $('qoIn').value.toLowerCase().replace(/\s+/g, '');
  qmatches = Object.keys(files).filter((n) => {
    let i = 0;
    for (const c of n.toLowerCase()) { if (c === q[i]) i++; if (i === q.length) return true; }
    return !q;
  }).sort((a, b) => a.length - b.length).slice(0, 12);
  qsel = 0;
  drawQuick();
}
function drawQuick() {
  $('qoList').replaceChildren(...qmatches.map((n, i) => {
    const d = document.createElement('div');
    d.className = 'qi' + (i === qsel ? ' on' : '');
    d.textContent = n;
    d.onclick = () => { closeQuick(); openFile(n); };
    return d;
  }));
}
$('qoIn').oninput = quickFilter;
$('qoIn').onkeydown = (e) => {
  if (e.key === 'Escape') closeQuick();
  else if (e.key === 'ArrowDown') { qsel = Math.min(qsel + 1, qmatches.length - 1); drawQuick(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { qsel = Math.max(qsel - 1, 0); drawQuick(); e.preventDefault(); }
  else if (e.key === 'Enter' && qmatches[qsel]) { const n = qmatches[qsel]; closeQuick(); openFile(n); }
};
$('qo').onclick = (e) => { if (e.target === $('qo')) closeQuick(); };

// ---------- Search in files ----------
function search() {
  const q = $('q').value.trim().toLowerCase();
  $('files').style.display = q ? 'none' : 'block';
  $('results').style.display = q ? 'block' : 'none';
  if (!q) return;
  const rows = [];
  for (const [name, text] of Object.entries(files)) {
    text.split('\n').forEach((line, i) => {
      if (rows.length < 200 && line.toLowerCase().includes(q)) rows.push({ name, ln: i + 1, line: line.trim().slice(0, 80) });
    });
  }
  const out = rows.map((r) => {
    const d = document.createElement('div');
    d.className = 'hit';
    d.tabIndex = 0;
    d.textContent = `${r.name}:${r.ln}  ${r.line}`;
    const go = () => { openFile(r.name); editor.revealLineInCenter(r.ln); editor.setPosition({ lineNumber: r.ln, column: 1 }); editor.focus(); };
    d.onclick = go;
    d.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    return d;
  });
  if (!out.length) { const d = document.createElement('div'); d.className = 'hit'; d.textContent = 'No matches.'; out.push(d); }
  $('results').replaceChildren(...out);
}
$('q').oninput = search;

// ---------- Project actions ----------
const download = (blob, name) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
};

async function addFiles(list) {
  const add = {};
  let skipped = 0;
  for (const f of list) {
    const text = f.size > 1_000_000 ? null : await f.text();
    if (text === null || text.includes('\u0000')) skipped++; else add[f.name] = text;
  }
  if (skipped) alert(`${skipped} file(s) were skipped because they are binary or larger than 1 MB.`);
  if (Object.keys(add).length) mergeFiles(add);
}

async function shareLink() {
  const link = await makeLink(files);
  if (link.length > 20000 && !confirm(`This link is long (${Math.round(link.length / 1000)} KB). Some apps may cut it off. Copy it anyway?`)) return;
  try { await navigator.clipboard.writeText(link); flash('Share link copied'); }
  catch { prompt('Copy this link:', link); }
}

function sanitize(obj) {
  const out = {};
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj).slice(0, 200)) if (typeof v === 'string' && !badPath(k)) out[k] = v;
  }
  return out;
}

const actions = {
  export: async () => download(await exportZip(files), 'project.zip'),
  import: () => $('zipIn').click(),
  share: shareLink,
  upload: () => $('upIn').click(),
  download: () => { if (active) download(new Blob([files[active]], { type: 'text/plain' }), active.split('/').pop()); },
};

$('menu').onchange = async (e) => {
  const v = e.target.value;
  e.target.value = '';
  if (v.startsWith('tpl:')) {
    if (confirm('Replace all files with this template? Export a zip first if you want to keep your current files.')) resetProject({ ...TEMPLATES[v.slice(4)] });
  } else if (actions[v]) await actions[v]();
};

$('zipIn').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const { files: incoming, skipped } = await importZip(f);
    const n = Object.keys(incoming).length;
    if (!n) return alert('No text files were found in that zip.');
    if (confirm(`Import ${n} file(s)${skipped ? ` (${skipped} binary or large files skipped)` : ''}? Files with the same path will be replaced.`)) mergeFiles(sanitize(incoming));
  } catch { alert('That zip file could not be read.'); }
};

$('upIn').onchange = (e) => { addFiles([...e.target.files]); e.target.value = ''; };
const side = document.querySelector('aside');
side.ondragover = (e) => e.preventDefault();
side.ondrop = (e) => { e.preventDefault(); addFiles([...e.dataTransfer.files]); };

// ---------- Settings, theme, buttons ----------
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  setThemePref(t);
  monaco.editor.setTheme(t === 'dark' ? 'vs-dark' : 'vs');
}

$('bSet').onclick = () => {
  $('sFont').value = settings.fontSize;
  $('sTab').value = settings.tabSize;
  $('sWrap').checked = settings.wordWrap;
  $('sMini').checked = settings.minimap;
  $('sAuto').checked = settings.autorun;
  $('dlg').showModal();
};
$('dlg').onclose = () => {
  Object.assign(settings, {
    fontSize: clamp(+$('sFont').value || 14, 10, 28), tabSize: clamp(+$('sTab').value || 2, 1, 8),
    wordWrap: $('sWrap').checked, minimap: $('sMini').checked, autorun: $('sAuto').checked,
  });
  saveSettings(settings);
  applySettings();
  editor.focus();
};

$('bNew').onclick = newFile;
$('bOpen').onclick = openQuick;
$('bFmt').onclick = () => { editor.focus(); const a = editor.getAction('editor.action.formatDocument'); a ? a.run() : flash('No formatter for this file type'); };
$('bRun').onclick = () => run();
$('bTheme').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
$('bCmd').onclick = () => { editor.focus(); editor.trigger('ui', 'editor.action.quickCommand'); };
$('pClose').onclick = () => { $('panel').classList.remove('show'); $('frame').srcdoc = ''; };
$('pClear').onclick = () => { $('out').textContent = ''; };

editor.onDidChangeCursorPosition((e) => { $('sPos').textContent = `Ln ${e.position.lineNumber}, Col ${e.position.column}`; });
editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, persist);
editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => run());
editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyP, openQuick);
editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyP, () => editor.trigger('ui', 'editor.action.quickCommand'));
window.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey)) return;
  if (e.key === 's') { e.preventDefault(); persist(); }
  if (e.key === 'p' && !e.shiftKey) { e.preventDefault(); openQuick(); }
});

setTheme(getTheme());
render();

// Open a project from a share link (#p=...)
(async () => {
  if (!location.hash.startsWith('#p=')) return;
  try {
    const incoming = sanitize(await readLink(location.hash.slice(3)));
    const n = Object.keys(incoming).length;
    if (n && confirm(`Open a shared project with ${n} file(s)? This replaces the files in your editor. Export a zip first if you want to keep them.`)) resetProject(incoming);
  } catch { alert('This share link could not be read.'); }
  history.replaceState(null, '', location.pathname + location.search);
})();
