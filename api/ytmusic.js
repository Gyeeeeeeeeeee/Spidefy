import YTMusic from 'ytmusic-api';

let ytm = null;
// Pilih thumbnail terbesar yang valid; seragamkan ukuran gambar Google (lh3) jadi 544px.
// Kalau tidak ada sama sekali, pakai thumbnail YouTube dari videoId.
const thumb = (t, videoId) => {
  const list = Array.isArray(t) ? t.filter((x) => x && typeof x.url === 'string' && x.url.startsWith('http')) : [];
  list.sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0));
  let url = list.length ? list[0].url : undefined;
  if (url && /googleusercontent\.com|ggpht\.com/.test(url)) url = url.replace(/=w\d+-h\d+/, '=w544-h544');
  if (!url && videoId) url = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  return url;
};

// Samakan teks untuk dibandingkan (buang tanda kurung seperti "(Remastered)")
const norm = (x) => String(x || '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

// ---- Urutkan hasil pencarian: yang paling cocok dengan ketikan (judul + artis ASLI) naik ke atas ----
const STOP = new Set(['the', 'a', 'an', 'of', 'feat', 'ft', 'official', 'audio', 'lyrics', 'lyric', 'lirik', 'video', 'song', 'lagu']);
// Versi tiruan (instrumental, tribute, 8-bit, dll) paling bawah; remix/live/cover tetap ada tapi di bawah versi asli
const FAKE = ['instrumental', 'karaoke', 'tribute', '8 bit', '8bit', 'lullaby', 'dreamers', 'string quartet', 'made famous', 'originally performed', 'backing track', 'minus one', 'rendition', 'piano version', 'music box'];
const ALT = ['remix', 'cover', 'live', 'slowed', 'sped', 'nightcore', 'acapella', 'a cappella', '8d', 'reverb', 'mashup', 'acoustic', 'extended'];
const toks = (x) => norm(x).split(' ').filter((t) => t && !STOP.has(t));
const flat = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const hasWord = (text, w) => ` ${text} `.includes(` ${w} `);

function rankByQuery(list, q, pick) {
  const nq = norm(q);
  const qt = [...new Set(toks(q))];
  if (!qt.length || !Array.isArray(list) || list.length < 2) return list;
  const scored = list.map((item, idx) => {
    const { title, artist, extra } = pick(item);
    const tt = toks(title);
    const at = toks(artist);
    const na = norm(artist);
    const nt = norm(title);
    const nx = norm(extra);
    const titleHits = qt.filter((t) => tt.includes(t)).length;
    let score = (titleHits / qt.length) * 3 + (titleHits / Math.max(1, tt.length)) * 2;
    if (nt && nq.includes(nt)) score += 2; // judul lagu muncul utuh di ketikan
    // Artis: nama artis utuh ada di ketikan = sangat kuat (Maroon 5 untuk "maroon 5 one more night")
    if (na && nq.includes(na)) {
      // Artis cocok. Kalau ketikan juga memuat judul, yang judulnya ikut cocok jauh di atas yang cuma artisnya sama.
      const restQ = qt.filter((t) => !at.includes(t));
      const titleCov = restQ.length ? restQ.filter((t) => tt.includes(t)).length / restQ.length : 1;
      score += restQ.length ? (titleCov >= 0.67 ? 9 : 2.5) : 5;
    } else if (at.some((t) => qt.includes(t))) score += 1.5;
    // Judul yang kelebihan kata (mis. "(Extended Mix)")
    score -= Math.min(tt.filter((t) => !qt.includes(t)).length, 6) * 0.15;
    // Versi tiruan: lihat judul, artis, dan album (mis. artis "Piano Dreamers", "White Knight Instrumental")
    // (pakai teks utuh, karena norm() membuang isi kurung seperti "(Remix)" atau "(Live)")
    const all = flat(`${title} ${artist} ${extra}`);
    const fq = flat(q);
    if (FAKE.some((w) => hasWord(all, w) && !hasWord(fq, w))) score -= 6;
    if (ALT.some((w) => hasWord(all, w) && !hasWord(fq, w))) score -= 1.5;
    return { item, score: score - idx * 0.01 };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.map((x) => x.item);
}

async function getJson(url, ms = 6000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

export default async function handler(req, res) {
  // Izinkan APK Android (asal localhost) memanggil API ini
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  try {
    if (!ytm) {
      ytm = new YTMusic();
      await ytm.initialize();
    }

    const sg = String(req.query.suggest || '').trim();
    if (sg) {
      const suggestions = await ytm.getSearchSuggestions(sg);
      res.status(200).json({ suggestions });
      return;
    }

    // Durasi resmi lagu dari iTunes (untuk mengecek apakah versi YouTube-nya benar). Tanpa API key.
    if (req.query.meta) {
      const title = String(req.query.title || '').trim();
      const artist = String(req.query.artist || '').trim();
      let durationSec = 0;
      if (title) {
        const d = await getJson(`https://itunes.apple.com/search?term=${encodeURIComponent(`${title} ${artist}`)}&entity=song&limit=8`);
        const nt = norm(title);
        const na = norm(artist);
        const list = d && Array.isArray(d.results) ? d.results : [];
        const hit = list.find(
          (r) => r.trackTimeMillis && norm(r.trackName) === nt && (!na || norm(r.artistName).includes(na) || na.includes(norm(r.artistName)))
        );
        if (hit) durationSec = Math.round(hit.trackTimeMillis / 1000);
      }
      res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=86400');
      res.status(200).json({ durationSec });
      return;
    }

    // Radio: lagu mirip dari Last.fm (butuh env LASTFM_API_KEY), lalu dicarikan di YouTube Music
    if (req.query.similar) {
      const key = process.env.LASTFM_API_KEY;
      if (!key) {
        res.status(200).json({ songs: [], error: 'no_lastfm_key' });
        return;
      }
      const title = String(req.query.title || '').trim();
      const artist = String(req.query.artist || '').trim();
      const d = await getJson(
        `https://ws.audioscrobbler.com/2.0/?method=track.getsimilar&artist=${encodeURIComponent(artist)}&track=${encodeURIComponent(title)}&api_key=${encodeURIComponent(key)}&format=json&limit=25&autocorrect=1`
      );
      const sim = d && d.similartracks && Array.isArray(d.similartracks.track) ? d.similartracks.track : [];
      const found = await Promise.all(
        sim.slice(0, 16).map(async (t) => {
          try {
            const r = await ytm.searchSongs(`${t.name} ${t.artist && t.artist.name ? t.artist.name : ''}`);
            return r && r[0] ? r[0] : null;
          } catch {
            return null;
          }
        })
      );
      res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=3600');
      res.status(200).json({
        songs: found.filter(Boolean).map((s) => ({
          videoId: s.videoId,
          title: s.name,
          artist: s.artist?.name,
          album: s.album?.name,
          durationSec: s.duration,
          cover: thumb(s.thumbnails, s.videoId),
        })),
      });
      return;
    }

    const q = String(req.query.q || '').trim() || 'lagu terbaru 2026';

    // Mode cadangan: cari versi lain dari sebuah lagu (video biasa + lagu) untuk yang diblokir YouTube
    if (req.query.alt) {
      const [songs, videos] = await Promise.all([ytm.searchSongs(q), ytm.searchVideos(q)]);
      res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
      res.status(200).json({
        alternatives: [...videos, ...songs].map((v) => ({
          videoId: v.videoId,
          title: v.name,
          artist: v.artist?.name,
          durationSec: v.duration,
        })),
      });
      return;
    }
    let [songs, albums, artists, playlists] = await Promise.all([
      ytm.searchSongs(q),
      ytm.searchAlbums(q),
      ytm.searchArtists(q),
      ytm.searchPlaylists(q),
    ]);

    // Kalau ketikan memuat nama artis, cari juga dengan susunan lain + ambil lagu-lagu artis itu,
    // supaya versi aslinya pasti ikut (pencarian biasa sering penuh versi instrumental / tribute)
    const dbg = { artist: null, fetched: 0, matched: 0, variants: 0, total: songs.length };
    try {
      const top = artists && artists[0];
      const artistTokens = top ? toks(top.name) : [];
      const rest = toks(q).filter((t) => !artistTokens.includes(t));
      if (top && artistTokens.length && rest.length && norm(q).includes(norm(top.name))) {
        dbg.artist = top.name;
        const safe = async (fn) => {
          try {
            return await fn();
          } catch {
            return [];
          }
        };
        const wait = (ms) => new Promise((resolve) => setTimeout(() => resolve([]), ms));
        const titlePart = rest.join(' ');
        const [fetched, v1, v2] = await Promise.all([
          top.artistId ? Promise.race([safe(() => ytm.getArtistSongs(top.artistId)), wait(2500)]) : [],
          Promise.race([safe(() => ytm.searchSongs(`${titlePart} ${top.name}`)), wait(3000)]),
          Promise.race([safe(() => ytm.searchSongs(`${top.name} ${titlePart}`)), wait(3000)]),
        ]);
        const fl = Array.isArray(fetched) ? fetched : [];
        const matched = fl.filter((s) => {
          const tt = toks(s.name);
          return rest.filter((t) => tt.includes(t)).length >= Math.ceil(rest.length * 0.67);
        });
        dbg.fetched = fl.length;
        dbg.matched = matched.length;
        dbg.variants = (Array.isArray(v1) ? v1.length : 0) + (Array.isArray(v2) ? v2.length : 0);
        const seenIds = new Set();
        songs = [...matched, ...(Array.isArray(v1) ? v1 : []), ...(Array.isArray(v2) ? v2 : []), ...songs].filter((s) => {
          if (!s || !s.videoId || seenIds.has(s.videoId)) return false;
          seenIds.add(s.videoId);
          return true;
        });
      }
    } catch {
      // abaikan, pakai hasil pencarian biasa
    }

    // Prioritaskan yang paling cocok dengan yang dicari (judul + artis)
    songs = rankByQuery(songs, q, (s) => ({ title: s.name, artist: s.artist?.name, extra: s.album?.name }));
    albums = rankByQuery(albums, q, (a) => ({ title: a.name, artist: a.artist?.name }));

    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
    res.status(200).json({
      rank: 4, // penanda versi pengurutan: kalau tidak ada di JSON, berarti server lama masih aktif
      dbg,
      songs: songs.map((s) => ({
        videoId: s.videoId,
        title: s.name,
        artist: s.artist?.name,
        album: s.album?.name,
        durationSec: s.duration,
        cover: thumb(s.thumbnails, s.videoId),
      })),
      albums: albums.map((a) => ({
        id: a.albumId,
        title: a.name,
        artist: a.artist?.name,
        year: a.year,
        cover: thumb(a.thumbnails),
      })),
      artists: artists.map((a) => ({
        id: a.artistId,
        name: a.name,
        cover: thumb(a.thumbnails),
      })),
      playlists: playlists.map((p) => ({
        id: p.playlistId,
        title: p.name,
        owner: p.artist?.name,
        cover: thumb(p.thumbnails),
      })),
    });
  } catch (err) {
    res.status(500).json({ error: 'ytmusic failed' });
  }
}
