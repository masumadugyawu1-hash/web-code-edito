import JSZip from 'jszip';

export async function exportZip(files) {
  const z = new JSZip();
  for (const [k, v] of Object.entries(files)) z.file(k, v);
  return z.generateAsync({ type: 'blob' });
}

// Returns { files, skipped } and ignores binary files (images etc.).
export async function importZip(file) {
  const z = await JSZip.loadAsync(file);
  const out = {};
  let skipped = 0;
  for (const [name, entry] of Object.entries(z.files)) {
    if (entry.dir || name.includes('..') || name.startsWith('/') || name.includes('__MACOSX') || name.includes('node_modules/') || name.includes('.git/')) continue;
    const bytes = await entry.async('uint8array');
    if (bytes.length > 1_000_000 || bytes.slice(0, 2000).includes(0)) { skipped++; continue; }
    out[name] = new TextDecoder().decode(bytes);
  }
  return { files: out, skipped };
}
