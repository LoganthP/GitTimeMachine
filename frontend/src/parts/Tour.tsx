import { motion } from "motion/react";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { go, still, to, touring } from "../store";

interface Stop { view: string; q?: Record<string, string>; find: string; title: string; text: string }
const STOPS: Stop[] = [
  { view: "time", find: "[data-testid=scope]", title: "This is the Chronoscope", text: "Every commit of the project, with a lens on one of them. Drag it, scroll over it or press the arrow keys. Everything below follows." },
  { view: "time", find: "[data-testid=strata]", title: "The project at that moment", text: "Each layer is a folder, oldest at the bottom. Bright files have just changed. Dashed outlines are files that were deleted." },
  { view: "graph", q: { sel: "v0.2.0", mode: "ancestors" }, find: "[data-testid=graph]", title: "How branches came together", text: "The lines are real parent links. This view is showing everything that led to version 0.2.0. Pick any commit to see its own history." },
  { view: "recovery", q: { tab: "deleted", path: "orrery/legacy_julian.py" }, find: "[data-testid=deleted-list]", title: "Files that were deleted", text: "They are still in Git. Choose one to read its last version and find out who removed it, when and why." },
  { view: "recovery", q: { tab: "recover" }, find: "main", title: "Bringing a file back", text: "Recovery always shows a preview first, never replaces a file without asking, and checks each result against Git. Your repository stays as it is." },
  { view: "overview", find: "[data-testid=notebook-button]", title: "Keep what you find", text: "Save any place in the notebook, or collect several in an investigation. That is the tour. This project is sample data, so try anything." },
];
export function Tour({ repo, end }: { repo: string; end: () => void }) {
  const n = useSyncExternalStore(touring.sub, touring.get) ?? 0, s = STOPS[n];
  const [box, setBox] = useState<DOMRect | null>(null);
  const move = (i: number) => { const x = STOPS[i]; touring.set(i); go(to(repo, x.view, x.q ?? {})); };
  useEffect(() => { move(n); }, []); // eslint-disable-line
  useLayoutEffect(() => {
    let raf = 0; const f = () => { const r = document.querySelector(s.find)?.getBoundingClientRect() ?? null; setBox((o) => (o && r && Math.abs(o.x - r.x) + Math.abs(o.y - r.y) + Math.abs(o.width - r.width) + Math.abs(o.height - r.height) < 1 ? o : r)); raf = requestAnimationFrame(f); }; f();
    return () => cancelAnimationFrame(raf);
  }, [s.find]);
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === "Escape") end(); }; addEventListener("keydown", f); return () => removeEventListener("keydown", f); });
  const W = innerWidth, H = innerHeight, below = box ? box.bottom < H - 230 : true;
  const top = !box ? H / 2 - 90 : below ? box.bottom + 14 : Math.max(14, Math.min(box.top + 24, H - 230)), left = !box ? W / 2 - 180 : Math.max(14, Math.min(W - 374, box.left + (below ? 24 : Math.max(24, box.width - 390))));
  return <>
    {box && <motion.div aria-hidden className="pointer-events-none fixed z-40 rounded-xl border-2 border-cyan" initial={false} animate={{ top: box.top - 3, left: box.left - 3, width: box.width + 6, height: box.height + 6 }} transition={{ duration: still() ? 0 : 0.3 }} style={{ boxShadow: "0 0 0 200vmax rgb(0 0 0 / 0.42)" }} />}
    <motion.div role="dialog" data-testid="tour" aria-label="Guided tour" className="panel fixed z-50 w-[360px] max-w-[calc(100vw-28px)] space-y-3 p-5 shadow-(--shadow)" initial={still() ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0, top, left }} transition={{ duration: still() ? 0 : 0.28 }}>
      <h2>{s.title}</h2><p className="text-dim">{s.text}</p>
      <div className="flex items-center gap-2"><span className="mr-auto text-dim">{n + 1} of {STOPS.length}</span><button className="btn quiet" onClick={end}>{n === STOPS.length - 1 ? "Close" : "Skip"}</button>{n > 0 && <button className="btn" onClick={() => move(n - 1)}>Back</button>}<button className="btn main" onClick={() => (n === STOPS.length - 1 ? end() : move(n + 1))}>{n === STOPS.length - 1 ? "Finish" : "Next"}</button></div>
    </motion.div>
  </>;
}
