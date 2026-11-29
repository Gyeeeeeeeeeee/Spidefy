import React, { useRef, useState } from 'react';
import { ListMusic, SkipForward } from 'lucide-react';

// Baris lagu yang bisa digeser:
//  - ke kanan  -> tambah ke antrean (onSwipe)
//  - ke kiri   -> putar berikutnya (onSwipeLeft)
export default function SwipeRow({ onSwipe, onSwipeLeft, color, leftColor = '#334155', className, onClick, disabled = false, children }) {
  const [dx, setDx] = useState(0);
  const st = useRef(null);
  const moved = useRef(false);
  const THRESH = 70;
  const maxR = onSwipe ? 110 : 0;
  const maxL = onSwipeLeft ? 110 : 0;

  const down = (e) => {
    if (disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    st.current = { x: e.clientX, y: e.clientY, lock: false };
    moved.current = false;
  };
  const move = (e) => {
    const s0 = st.current;
    if (!s0 || disabled) return;
    const ddx = e.clientX - s0.x;
    const ddy = e.clientY - s0.y;
    if (!s0.lock) {
      if (Math.abs(ddx) > 10 && Math.abs(ddx) > Math.abs(ddy) * 1.5) {
        s0.lock = true;
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* abaikan */ }
      } else {
        return;
      }
    }
    moved.current = true;
    setDx(Math.max(-maxL, Math.min(maxR, ddx * 0.8)));
  };
  const end = () => {
    const s0 = st.current;
    st.current = null;
    if (!s0) return;
    if (s0.lock && dx >= THRESH && onSwipe) {
      onSwipe();
      navigator.vibrate?.(10);
    } else if (s0.lock && dx <= -THRESH && onSwipeLeft) {
      onSwipeLeft();
      navigator.vibrate?.(10);
    }
    setDx(0);
  };

  const right = dx > 0;
  return (
    <div className="relative rounded-xl overflow-hidden">
      <div
        className={`absolute inset-0 flex items-center gap-2 text-xs font-bold text-white ${right ? 'pl-4 justify-start' : 'pr-4 justify-end'}`}
        style={{ background: right ? color : leftColor, opacity: Math.min(1, Math.abs(dx) / THRESH) }}
        aria-hidden="true"
      >
        {right ? (
          <>
            <ListMusic className="w-4 h-4" /> {dx >= THRESH ? 'Lepas untuk tambah ke antrean' : 'Geser: tambah ke antrean'}
          </>
        ) : (
          <>
            {-dx >= THRESH ? 'Lepas untuk putar berikutnya' : 'Geser: putar berikutnya'} <SkipForward className="w-4 h-4" />
          </>
        )}
      </div>
      <div
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onClickCapture={(e) => {
          if (moved.current) {
            e.stopPropagation();
            moved.current = false;
          }
        }}
        onClick={onClick}
        className={className}
        style={{
          touchAction: 'pan-y',
          transform: `translate3d(${dx}px, 0, 0)`,
          transition: st.current ? 'none' : 'transform 220ms cubic-bezier(0.32,0.72,0,1)',
        }}
      >
        {children}
      </div>
    </div>
  );
}
