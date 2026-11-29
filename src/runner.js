// Runs HTML, CSS (via index.html), Markdown, JavaScript, TypeScript and Python in a sandboxed iframe.
import { marked } from 'marked';
const esc = (s) => s.replace(/<\/script/gi, '<\\/script');

// Resolve a relative path (like "../js/app.js") against the folder of the current file.
function resolve(base, rel) {
  if (/^([a-z]+:)?\/\//i.test(rel) || rel.startsWith('data:')) return null;
  const parts = (rel.startsWith('/') ? rel.slice(1) : base + rel).split('/');
  const out = [];
  for (const p of parts) {
    if (p === '.' || p === '') continue;
    if (p === '..') out.pop(); else out.push(p);
  }
  return out.join('/');
}

function inlineAssets(html, files, base) {
  const get = (rel) => { const k = resolve(base, rel); return k !== null && files[k] !== undefined ? files[k] : undefined; };
  return html
    .replace(/<script\s+src="([^"]+)"\s*>\s*<\/script>/g, (m, s) =>
      get(s) !== undefined ? `<script>${esc(get(s))}</script>` : m)
    .replace(/<link\s+[^>]*href="([^"]+\.css)"[^>]*>/g, (m, s) =>
      get(s) !== undefined ? `<style>${get(s)}</style>` : m);
}

const CONSOLE_HOOK = `<script>
const send=(t,a)=>parent.postMessage({wce:1,t,m:a.map(x=>{try{return typeof x==='string'?x:JSON.stringify(x,null,1)}catch(e){return String(x)}}).join(' ')},'*');
['log','info','warn','error'].forEach(k=>console[k]=(...a)=>send(k,a));
addEventListener('error',e=>send('error',[e.message]));
addEventListener('unhandledrejection',e=>send('error',['Unhandled: '+e.reason]));
</script>`;

// Python runs in one hidden iframe that stays loaded, so only the first run is slow.
const PY_HOST = `<script src="https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js"></script>
<script>
const send=(t,m)=>parent.postMessage({wce:1,t,m},'*');
let py;
(async()=>{
  py=await loadPyodide();
  py.setStdout({batched:s=>send('log',s)});
  py.setStderr({batched:s=>send('error',s)});
  parent.postMessage({wcePyReady:1},'*');
})().catch(e=>parent.postMessage({wcePyFail:String(e)},'*'));
addEventListener('message',async e=>{
  if(!e.data||!e.data.wcePy)return;
  try{
    await py.loadPackagesFromImports(e.data.code);
    const g=py.globals.get('dict')();
    await py.runPythonAsync(e.data.code,{globals:g});
    g.destroy();
  }catch(err){send('error',String(err.message||err))}
});
<\/script>`;

let pyFrame = null, pyIsReady = false;
const pyQueue = [];

window.addEventListener('message', (e) => {
  const d = e.data;
  if (!d) return;
  if (d.wcePyReady) { pyIsReady = true; pyQueue.splice(0).forEach(post); }
  if (d.wcePyFail) { pyFrame?.remove(); pyFrame = null; window.postMessage({ wce: 1, t: 'error', m: 'Python could not load: ' + d.wcePyFail + '. Check your internet connection and try again.' }, '*'); }
});

const post = (code) => pyFrame.contentWindow.postMessage({ wcePy: 1, code }, '*');
export const pythonReady = () => pyIsReady;

export function preloadPython() {
  if (pyFrame) return;
  pyFrame = document.createElement('iframe');
  pyFrame.setAttribute('sandbox', 'allow-scripts');
  pyFrame.title = 'Python runtime';
  pyFrame.style.display = 'none';
  pyFrame.srcdoc = PY_HOST;
  document.body.append(pyFrame);
}

export function runPython(code) {
  preloadPython();
  pyIsReady ? post(code) : pyQueue.push(code);
}

function mdDoc(src) {
  return `<style>body{font:15px/1.6 system-ui,sans-serif;max-width:760px;margin:24px auto;padding:0 16px;color:#222}pre,code{background:#f1f3f5;border-radius:4px}pre{padding:10px;overflow:auto}code{padding:1px 4px}pre code{padding:0}img{max-width:100%}</style>${marked.parse(src)}`;
}

// tsCode is the already-compiled JavaScript for .ts files.
export function buildRun(files, name, tsCode) {
  const ext = name.split('.').pop().toLowerCase();
  const base = name.includes('/') ? name.slice(0, name.lastIndexOf('/') + 1) : '';
  if (ext === 'html' || ext === 'htm') return { mode: 'frame', srcdoc: inlineAssets(files[name], files, base), ext };
  if (ext === 'js' || ext === 'mjs') return { mode: 'log', srcdoc: `${CONSOLE_HOOK}<script>${esc(files[name])}</script>`, ext };
  if (ext === 'ts') return { mode: 'log', srcdoc: `${CONSOLE_HOOK}<script type="module">${esc(tsCode || '')}</script>`, ext };
  if (ext === 'md' || ext === 'markdown') return { mode: 'frame', srcdoc: mdDoc(files[name]), ext };
  if (ext === 'py') return { mode: 'python', code: files[name], ext };
  return { mode: 'unsupported', ext };
}
