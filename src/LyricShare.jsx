import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Share2, Check } from 'lucide-react';

const W = 1080;
const H = 1350;

function wrapText(ctx, text, maxW) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const out = [];
  let cur = '';
  words.forEach((w) => {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width > maxW && cur) {
      out.push(cur);
      cur = w;
    } else {
      cur = test;
    }
  });
  if (cur) out.push(cur);
  return out;
}

function draw(canvas, { lines, title, artist, c1 }) {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, c1);
  g.addColorStop(0.6, '#14141c');
  g.addColorStop(1, '#0b0b10');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // garis jaring tipis di sudut
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 3;
  for (let i = 1; i <= 5; i += 1) {
    ctx.beginPath();
    ctx.arc(0, 0, i * 120, 0, Math.PI / 2);
    ctx.stroke();
  }
  for (let a = 0; a <= 6; a += 1) {
    const ang = (a / 6) * (Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(ang) * 620, Math.sin(ang) * 620);
    ctx.stroke();
  }

  const maxW = W - 180;
  let size = 76;
  let wrapped = [];
  const font = (s) => `800 ${s}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  for (; size >= 40; size -= 4) {
    ctx.font = font(size);
    wrapped = lines.flatMap((l) => wrapText(ctx, l, maxW));
    if (wrapped.length * size * 1.28 <= 820) break;
  }
  const lh = size * 1.28;
  const total = wrapped.length * lh;
  let y = 150 + (820 - total) / 2 + size;

  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.font = `900 220px Georgia, serif`;
  ctx.fillText('\u201C', 70, 270);

  ctx.fillStyle = '#ffffff';
  ctx.font = font(size);
  ctx.textBaseline = 'alphabetic';
  wrapped.forEach((l) => {
    ctx.fillText(l, 90, y);
    y += lh;
  });

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 44px system-ui, sans-serif';
  const t = String(title || '');
  ctx.fillText(t.length > 34 ? `${t.slice(0, 33)}\u2026` : t, 90, H - 190);
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = '600 34px system-ui, sans-serif';
  const a = String(artist || '');
  ctx.fillText(a.length > 44 ? `${a.slice(0, 43)}\u2026` : a, 90, H - 140);
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.font = '800 28px system-ui, sans-serif';
  ctx.fillText('SpideyFy', 90, H - 80);
}

export default function LyricShareSheet({ suit, track, lyrics, activeIndex, onClose }) {
  const list = useMemo(() => (Array.isArray(lyrics) ? lyrics : []), [lyrics]);
  const [sel, setSel] = useState(() => {
    const s = activeIndex >= 0 ? activeIndex : 0;
    return [s, s + 1].filter((i) => i < list.length);
  });
  const [img, setImg] = useState('');
  const [note, setNote] = useState('');
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current || (canvasRef.current = document.createElement('canvas'));
    const lines = [...sel].sort((a, b) => a - b).map((i) => String((list[i] && list[i].text) || '').trim()).filter(Boolean);
    if (!lines.length) {
      setImg('');
      return;
    }
    draw(canvas, { lines, title: track && track.title, artist: track && track.artist, c1: (suit && suit.primary) || '#e11d2e' });
    setImg(canvas.toDataURL('image/png'));
  }, [sel, list, track, suit]);

  const toggle = (i) => {
    setSel((cur) => {
      if (cur.includes(i)) return cur.filter((x) => x !== i);
      if (cur.length >= 8) return cur;
      return [...cur, i];
    });
  };

  const share = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      const file = new File([blob], 'lirik-spideyfy.png', { type: 'image/png' });
      try {
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: track && track.title });
          return;
        }
      } catch {
        return; // dibatalkan
      }
      try {
        const a = document.createElement('a');
        a.href = img;
        a.download = 'lirik-spideyfy.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
      } catch {
        // abaikan
      }
      setNote('Kalau tidak terunduh, tekan lama gambar di atas lalu simpan.');
    }, 'image/png');
  };

  return createPortal(
    <div className="fixed inset-0 z-[400] flex items-end sm:items-center justify-center bg-black/70" onClick={onClose}>
      <div
        className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#101018] border border-white/10 p-4 space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="text-sm font-extrabold text-white">Bagikan lirik</div>
          <button type="button" onClick={onClose} aria-label="Tutup" className="p-2 rounded-full bg-white/10 text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        {img ? (
          <img src={img} alt="Kartu lirik" className="w-full rounded-2xl border border-white/10" style={{ aspectRatio: `${W} / ${H}` }} />
        ) : (
          <div className="w-full rounded-2xl bg-white/5 flex items-center justify-center text-xs text-neutral-400" style={{ aspectRatio: `${W} / ${H}` }}>
            Pilih minimal satu baris
          </div>
        )}

        <div className="text-[11px] text-neutral-400">Pilih baris (maksimal 8):</div>
        <div className="max-h-44 overflow-y-auto rounded-2xl bg-white/[0.05] p-1.5 space-y-1">
          {list.map((l, i) => {
            const on = sel.includes(i);
            return (
              <button
                key={i}
                type="button"
                onClick={() => toggle(i)}
                className="w-full flex items-center gap-2 text-left px-2.5 py-1.5 rounded-xl text-xs text-white"
                style={on ? { background: `${(suit && suit.primary) || '#e11d2e'}55` } : { background: 'rgba(255,255,255,0.04)' }}
              >
                <span className="w-4 h-4 rounded-full border border-white/40 flex items-center justify-center shrink-0">
                  {on && <Check className="w-3 h-3" />}
                </span>
                <span className="truncate">{l.text}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={!img}
          onClick={share}
          className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl text-sm font-extrabold text-white disabled:opacity-50 active:scale-[0.98] transition"
          style={{ backgroundColor: (suit && suit.primary) || '#e11d2e' }}
        >
          <Share2 className="w-4 h-4" /> Bagikan gambar
        </button>
        {note && <p className="text-[11px] text-neutral-400 text-center">{note}</p>}
      </div>
    </div>,
    document.body
  );
}
