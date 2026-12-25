/** How well a text answers a query, 0 when it does not. Every word must appear, whole or as letters in order. */
export function score(text: string, query: string): number {
  const t = text.toLowerCase(); let sum = 0; const words = query.toLowerCase().split(/\s+/).filter(Boolean); if (!words.length) return 1;
  for (const w of words) {
    const i = t.indexOf(w); if (i >= 0) { sum += 60 + (i === 0 ? 30 : /[\s/_.\-]/.test(t[i - 1]) ? 20 : 0) + (t.length === w.length ? 20 : 0); continue; }
    if (w.length < 3) return 0; let at = -1, run = 0, s = 0, first = -1; for (const c of w) { const n = t.indexOf(c, at + 1); if (n < 0) return 0; if (first < 0) first = n; run = n === at + 1 ? run + 1 : 0; s += (n === 0 || /[\s/_.\-]/.test(t[n - 1]) ? 6 : 0) + run * 3; at = n; }
    // Letters scattered over a long text mean nothing.
    if (at - first > w.length * 3 + 4) return 0; sum += Math.min(50, 8 + s);
  }
  return sum / words.length + Math.max(0, 8 - text.length / 12);
}
/** The places of the letters that matched, to show them. */
export function hits(text: string, query: string): Set<number> {
  const t = text.toLowerCase(), out = new Set<number>(); for (const w of query.toLowerCase().split(/\s+/).filter(Boolean)) { const i = t.indexOf(w); if (i >= 0) for (let k = 0; k < w.length; k++) out.add(i + k); else { let at = -1; for (const c of w) { at = t.indexOf(c, at + 1); if (at < 0) break; out.add(at); } } } return out;
}
