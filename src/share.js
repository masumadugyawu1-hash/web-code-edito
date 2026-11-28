// Share a whole project as a link: files are gzipped and stored in the URL after the #.
async function pipe(stream, bytes) {
  const w = stream.writable.getWriter();
  w.write(bytes);
  w.close();
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}
const toB64 = (u8) => { let s = ''; u8.forEach((b) => (s += String.fromCharCode(b))); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromB64 = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); };

export async function makeLink(files) {
  const zipped = await pipe(new CompressionStream('gzip'), new TextEncoder().encode(JSON.stringify(files)));
  return location.origin + location.pathname + '#p=' + toB64(zipped);
}
export async function readLink(encoded) {
  const raw = await pipe(new DecompressionStream('gzip'), fromB64(encoded));
  return JSON.parse(new TextDecoder().decode(raw));
}
