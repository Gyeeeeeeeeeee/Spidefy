import { toSong, API_BASE } from './reco.js';

// Playlist dibungkus jadi kode teks (dikompres kalau browser mendukung) supaya bisa dibagikan lewat link.
const b64u = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64u = (str) => {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
};
async function pipe(bytes, stream) {
  const w = stream.writable.getWriter();
  w.write(bytes);
  w.close();
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

export async function encodePlaylist(pl) {
  const data = {
    v: 1,
    n: pl.name,
    d: pl.desc || '',
    t: (pl.tracks || []).map((t) => [t.videoId || t.id, t.title, t.artist, Math.round(Number(t.durationSec) || 0)]),
  };
  const raw = new TextEncoder().encode(JSON.stringify(data));
  if (typeof CompressionStream === 'function') {
    try {
      return 'z' + b64u(await pipe(raw, new CompressionStream('deflate-raw')));
    } catch {
      // pakai tanpa kompres
    }
  }
  return 'p' + b64u(raw);
}

export async function decodePlaylist(input) {
  let code = String(input || '').trim();
  const m = code.match(/pl=([A-Za-z0-9_-]+)/);
  if (m) code = m[1];
  code = code.replace(/\s+/g, '');
  if (code.length < 8) return null;
  try {
    const bytes = unb64u(code.slice(1));
    const raw = code[0] === 'z' ? await pipe(bytes, new DecompressionStream('deflate-raw')) : bytes;
    const d = JSON.parse(new TextDecoder().decode(raw));
    if (!d || !Array.isArray(d.t)) return null;
    const tracks = d.t
      .map((r) => (Array.isArray(r) ? toSong({ videoId: r[0], title: r[1], artist: r[2], durationSec: r[3] }) : null))
      .filter(Boolean);
    if (!tracks.length) return null;
    return { name: String(d.n || 'Playlist teman').slice(0, 60), desc: String(d.d || '').slice(0, 200), tracks };
  } catch {
    return null;
  }
}

export function shareLink(code) {
  const base = API_BASE || `${window.location.origin}${window.location.pathname}`;
  return `${base}#pl=${code}`;
}
