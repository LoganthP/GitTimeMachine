import { useEffect, useRef, useState } from "react";
import { usePrefs } from "../store";
import { palette as base } from "../strata";
export const palette = () => {
  const s = getComputedStyle(document.documentElement), v = (n: string) => s.getPropertyValue(n).trim();
  return { ...base(), green: v("--green"), violet: v("--violet"), amber: v("--amber"), raise: v("--raise"), panel: v("--panel"), deep: v("--deep") };
};
export type Colors = ReturnType<typeof palette>;
/** Changes when the theme does, so canvases know to redraw. */
export const usePaletteKey = () => { usePrefs(); return document.documentElement.dataset.theme; };

/** A canvas that fills its parent, stays sharp and repaints when size, theme, fonts or `deps` change. */
export function useCanvas(paint: (g: CanvasRenderingContext2D, w: number, h: number, p: Colors) => void, deps: unknown[]) {
  const ref = useRef<HTMLCanvasElement>(null), fn = useRef(paint), theme = usePaletteKey();
  const [size, setSize] = useState({ w: 0, h: 0 });
  fn.current = paint;
  const now = useRef(() => {
    const cv = ref.current; if (!cv) return;
    const w = cv.clientWidth, h = cv.clientHeight, k = Math.min(2, devicePixelRatio || 1);
    if (!w || !h) return;
    if (cv.width !== Math.round(w * k) || cv.height !== Math.round(h * k)) { cv.width = Math.round(w * k); cv.height = Math.round(h * k); }
    const g = cv.getContext("2d")!;
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h);
    fn.current(g, w, h, palette());
  }).current;
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const o = new ResizeObserver(() => { setSize({ w: cv.clientWidth, h: cv.clientHeight }); now(); });
    o.observe(cv); document.fonts.ready.then(now);
    return () => o.disconnect();
  }, [now, ref.current]); // eslint-disable-line
  useEffect(now, [theme, ...deps]); // eslint-disable-line
  return { ref, now, size };
}
