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

// ---- Urutkan hasil pencarian: yang paling cocok dengan ketikan (judul + artis) naik ke atas ----
const STOP = new Set(['the', 'a', 'an', 'of', 'feat', 'ft', 'official', 'audio', 'lyrics', 'lyric', 'lirik', 'video', 'song', 'lagu']);
const BAD = ['remix', 'cover', 'karaoke', 'live', 'instrumental', 'slowed', 'sped', 'nightcore', 'acapella', 'a cappella', '8d', 'reverb', 'tribute', 'mashup'];
const toks = (x) => norm(x).split(' ').filter((t) => t && !STOP.has(t));

function rankByQuery(list, q, pick) {
  const nq = norm(q);
  const qt = [...new Set(toks(q))];
  if (!qt.length || !Array.isArray(list) || list.length < 2) return list;
  const scored = list.map((item, idx) => {
    const { title, artist, extra } = pick(item);
    const tt = toks(title);
    const at = toks(artist);
    const et = toks(extra);
    const all = new Set([...tt, ...at, ...et]);
    const covered = qt.filter((t) => all.has(t)).length;
    const titleHits = qt.filter((t) => tt.includes(t)).length;
    const artistHits = qt.filter((t) => at.includes(t)).length;
    const nt = norm(title);
    let score = (covered / qt.length) * 4;
    score += (titleHits / Math.max(1, tt.length)) * 2;
    if (artistHits > 0) score += 1;
    if (nt && nq.includes(nt)) score += 2; // judul lagu muncul utuh di ketikan
    const extraTitle = tt.filter((t) => !qt.includes(t)).length;
    score -= Math.min(extraTitle, 6) * 0.15;
    const raw = String(title || '').toLowerCase();
    if (BAD.some((w) => raw.includes(w) && !nq.includes(w))) score -= 1.5;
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

    // Prioritaskan yang paling cocok dengan yang dicari (judul + artis)
    songs = rankByQuery(songs, q, (s) => ({ title: s.name, artist: s.artist?.name, extra: s.album?.name }));
    albums = rankByQuery(albums, q, (a) => ({ title: a.name, artist: a.artist?.name }));

    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.status(200).json({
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
