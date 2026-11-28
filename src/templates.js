export const TEMPLATES = {
  web: {
    'index.html': '<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <title>My page</title>\n  <link rel="stylesheet" href="style.css">\n</head>\n<body>\n  <h1>Hello, world</h1>\n  <button id="btn">Click me</button>\n  <p id="out"></p>\n  <script src="script.js"></script>\n</body>\n</html>\n',
    'style.css': 'body {\n  font-family: system-ui, sans-serif;\n  max-width: 40rem;\n  margin: 3rem auto;\n}\nbutton {\n  padding: 0.5rem 1rem;\n}\n',
    'script.js': 'let count = 0;\ndocument.getElementById("btn").addEventListener("click", () => {\n  count++;\n  document.getElementById("out").textContent = `Clicked ${count} times`;\n});\n',
  },
  python: {
    'main.py': 'from collections import Counter\n\ndef word_counts(text):\n    return Counter(text.lower().split())\n\nprint(word_counts("the quick brown fox jumps over the lazy dog the end"))\n',
  },
  ts: {
    'main.ts': 'interface User {\n  name: string;\n  age: number;\n}\n\nconst users: User[] = [\n  { name: "Ada", age: 36 },\n  { name: "Linus", age: 55 },\n];\n\nconsole.log(users.map((u) => `${u.name} is ${u.age}`));\n',
  },
  notes: {
    'README.md': '# My notes\n\nWrite **Markdown** here, then press Run to preview it.\n\n- Lists work\n- So do `code snippets`\n\n```js\nconsole.log("hello");\n```\n',
  },
};
