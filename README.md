# Web Code Editor

A browser-based code editor built on Monaco (the editor core of VS Code), bundled with Vite.
No backend, so it can be hosted free as a static site.

## Run locally
    npm install
    npm run dev

## Deploy on Render (free)
1. Push this folder to a GitHub repo.
2. Render > New > Static Site > connect the repo.
3. Build command: `npm install && npm run build`
4. Publish directory: `dist`
(Or use New > Blueprint, which reads `render.yaml`.)

## Structure
- `src/main.js`  editor, tabs, file explorer, UI
- `src/store.js` file persistence (localStorage)
- `src/runner.js` sandboxed HTML/JS runner
- `src/style.css` styles

## Features
- Monaco editor (the VS Code editor core): highlighting, autocomplete, multi-cursor, find/replace, minimap, F1 command palette.
- Folders: name a file `src/app.js` and the folder appears in the explorer.
- Go to file (Ctrl+P), search across all files, tabs, drag-and-drop upload.
- Run HTML (with linked CSS/JS), Markdown preview, JavaScript, TypeScript and Python (Pyodide, loaded from a CDN).
- Format document (HTML, CSS, JSON, JS, TS).
- Export or import the whole project as a zip, copy a share link that contains the project, start from templates.
- Settings: font size, tab size, word wrap, minimap, auto re-run while typing. Light and dark themes.

## GitHub
Click **GitHub**, paste a fine-grained personal access token (Contents: Read and write), pick a repository,
and open it. Edit files, then **Commit and push** (to the same branch, or type a new branch name).
The token is stored only in your browser and is never visible to code you run in the editor.
Only text files under 1 MB are loaded (up to 150 files); binary files are left untouched on GitHub.

## Limits
Files are saved in the browser (about 5 MB), not on a server. Empty folders are not kept (a folder exists while it has files). A real terminal, other languages
and VS Code extensions need a backend and are not included.
