// File storage. Files live in the browser's localStorage (about 5 MB total).
const KEY = 'wce:v2';

const DEFAULTS = {
  'index.html': '<!doctype html>\n<html>\n<body>\n  <h1>Hello</h1>\n  <script src="app.js"></script>\n</body>\n</html>\n',
  'app.js': 'const nums = [1, 2, 3, 4, 5];\nconsole.log("Squares:", nums.map(n => n * n));\n',
};

export function loadFiles() {
  try {
    const f = JSON.parse(localStorage.getItem(KEY));
    if (f && typeof f === 'object') return f;
  } catch {}
  return { ...DEFAULTS };
}

export function saveFiles(files) {
  try {
    localStorage.setItem(KEY, JSON.stringify(files));
    return true;
  } catch {
    return false;
  }
}

export const getTheme = () => localStorage.getItem('wce:theme') || 'dark';
export const setThemePref = (t) => localStorage.setItem('wce:theme', t);

const SK = 'wce:settings';
const DEFAULT_SETTINGS = { fontSize: 14, tabSize: 2, wordWrap: false, minimap: true, autorun: false };
export function getSettings() {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SK)) }; } catch { return { ...DEFAULT_SETTINGS }; }
}
export function saveSettings(s) { try { localStorage.setItem(SK, JSON.stringify(s)); } catch {} }
