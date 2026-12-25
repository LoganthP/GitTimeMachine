import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

// ---------- a very small observable ----------
function atom<T>(initial: T, onSet?: (v: T) => void) {
  let v = initial;
  const subs = new Set<() => void>();
  return {
    get: () => v,
    set: (n: T | ((o: T) => T)) => { v = typeof n === "function" ? (n as (o: T) => T)(v) : n; onSet?.(v); subs.forEach((f) => f()); },
    sub: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
  };
}
const use = <T,>(a: { get: () => T; sub: (f: () => void) => () => void }) => useSyncExternalStore(a.sub, a.get);

// ---------- preferences ----------
export interface Prefs { theme: "dark" | "light" | "system"; motion: "system" | "off"; diff: "split" | "unified"; speed: number; dates: "local" | "author"; drawer: boolean; rail: boolean; toured: boolean; graphToured: boolean; graphPanel: boolean; graphFlow: boolean; graphCentre: boolean; replayUnit: "commit" | "day" | "week" | "month" | "tag" }
export const defaults: Prefs = { theme: "system", motion: "system", diff: "split", speed: 2, dates: "local", drawer: true, rail: true, toured: false, graphToured: false, graphPanel: true, graphFlow: true, graphCentre: true, replayUnit: "commit" };
const load = (): Prefs => { try { return { ...defaults, ...JSON.parse(localStorage.getItem("gtm.prefs") ?? "{}") }; } catch { return defaults; } };
const light = matchMedia("(prefers-color-scheme: light)");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
function apply(p: Prefs) {
  document.documentElement.dataset.theme = p.theme === "system" ? (light.matches ? "light" : "dark") : p.theme;
  document.documentElement.dataset.motion = p.motion;
}
export const prefs = atom<Prefs>(load(), (p) => { apply(p); try { localStorage.setItem("gtm.prefs", JSON.stringify(p)); } catch { /* storage may be blocked */ } });
apply(prefs.get());
light.addEventListener("change", () => prefs.set((p) => ({ ...p })));
export const usePrefs = () => use(prefs);
/** Lets the new theme sweep out from the pressed button where the browser can do that. */
export function setTheme(v: Prefs["theme"], from?: { clientX: number; clientY: number }) {
  const run = () => setPref("theme", v), d = document as Document & { startViewTransition?: (f: () => void) => unknown };
  if (still() || !d.startViewTransition) return run();
  document.documentElement.style.setProperty("--sx", `${from?.clientX ?? innerWidth - 90}px`); document.documentElement.style.setProperty("--sy", `${from?.clientY ?? 24}px`);
  d.startViewTransition(run);
}
export const setPref = <K extends keyof Prefs>(k: K, v: Prefs[K]) => prefs.set((p) => ({ ...p, [k]: v }));
export const still = () => calm.matches || prefs.get().motion === "off";

// ---------- files chosen for recovery ----------
export interface Pick { repo: string; commit: string; path: string }
export const basket = atom<Pick[]>([]);
export const useBasket = (repo: string) => { const b = use(basket); return useMemo(() => b.filter((p) => p.repo === repo), [b, repo]); };
export const addPick = (p: Pick) => basket.set((b) => (b.some((x) => x.repo === p.repo && x.commit === p.commit && x.path === p.path) ? b : [...b, p]));
export const dropPick = (p: Pick) => basket.set((b) => b.filter((x) => x !== p));

// ---------- guided tour: the current stop, or null ----------
export const touring = atom<number | null>(null);
export const useTouring = () => use(touring);

// ---------- what can be done in the open view, offered by the command palette ----------
export interface Action { label: string; note?: string; group?: string; run: () => void }
export const actions = atom<Action[]>([]);
export const useActionList = () => use(actions);
/** Offers actions while the calling view is open. */
export function useActions(list: Action[]) {
  const now = useRef(list); now.current = list; const key = list.map((a) => (a.group ?? "") + a.label).join("|");
  useEffect(() => { actions.set(now.current.map((a, i) => ({ ...a, run: () => now.current[i]?.run() }))); return () => actions.set([]); }, [key]);
}

// ---------- short messages ----------
export interface Toast { id: number; text: string; bad?: boolean }
export const toasts = atom<Toast[]>([]);
export const useToasts = () => use(toasts);
export const say = (text: string, bad = false) => {
  const id = Date.now() + Math.random();
  toasts.set((t) => [...t.slice(-2), { id, text, bad }]);
  setTimeout(() => toasts.set((t) => t.filter((x) => x.id !== id)), bad ? 7000 : 3500);
};
export const copy = async (text: string, what = "Copied") => {
  try { await navigator.clipboard.writeText(text); say(what); } catch { say("The browser did not allow copying.", true); }
};

// ---------- routing: /r/<repo>/<view>?... ----------
const loc = atom(location.pathname + location.search);
const keep = <T,>(k: string, d: T): T => { try { return JSON.parse(sessionStorage.getItem(k) ?? "") as T; } catch { return d; } }, hold = (k: string, v: unknown) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* storage may be blocked */ } };
/** Where this tab has been, one address per step of the browser's own history, so that Back can say where it leads. */
let trail: string[] = keep("gtm.trail", []);
const step = () => (history.state as { i?: number } | null)?.i ?? 0;
if (typeof history.state?.i !== "number") history.replaceState({ i: 0 }, "");
trail[step()] = loc.get();
const moved = () => { const url = location.pathname + location.search; trail[step()] = url; hold("gtm.trail", trail); remember(url); loc.set(url); };
addEventListener("popstate", moved);
export const go = (to: string, replace = false) => {
  if (to === location.pathname + location.search) return;
  if (to === "/") return location.assign("/"); // The landing page is a page of its own.
  const i = step() + (replace ? 0 : 1); if (!replace) trail = trail.slice(0, i);
  history[replace ? "replaceState" : "pushState"]({ i }, "", to); moved();
};
/** The address before this one inside the app, or null when Back would leave it. */
export const previous = () => (step() > 0 ? (trail[step() - 1] ?? null) : null);

// What each view was last showing, and the commit being followed. Both live only as long as the tab.
const NOT_KEPT = ["sel", "at", "t", "play", "link", "cam", "file", "blame"], CARRY: Record<string, string> = { graph: "sel", observatory: "sel", constellation: "sel", commits: "sel", time: "at", files: "at", lens: "at", impact: "at", architecture: "at" };
interface Seen { filters: Record<string, string>; moment: string | null }
const seen: Record<string, Seen> = keep("gtm.seen", {});
/** The 3D view names commits by ten letters; it fills this in so that the others get the whole hash. */
export const whole = new Map<string, string>();
function remember(url: string) {
  const u = new URL(url, location.origin), [r, repo, view = "overview"] = u.pathname.split("/").filter(Boolean); if (r !== "r" || !repo) return;
  const s = (seen[repo] ??= { filters: {}, moment: null }), q = new URLSearchParams(u.search), key = CARRY[view]; if (key) { const v = (q.get(key) ?? "").split(",").pop()!; s.moment = /^[0-9a-f]{40}$/.test(v) ? v : (whole.get(v) ?? null); }
  for (const k of NOT_KEPT) q.delete(k); s.filters[view] = q.toString(); hold("gtm.seen", seen);
}
remember(loc.get());
export const momentOf = (repo: string) => seen[repo]?.moment ?? null;
/** The address of a view as it was left, with the commit being followed. */
export const resume = (repo: string, view: string) => { const s = seen[repo], q = Object.fromEntries(new URLSearchParams(s?.filters[view] ?? "")), k = CARRY[view]; if (k && s?.moment) q[k] = s.moment; return to(repo, view, q); };

// ---------- comparisons and graph selections made lately, kept in this browser ----------
export interface Lately { url: string; kind: "comparison" | "selection"; at: number }
export const lately = (repo: string): Lately[] => { try { return JSON.parse(localStorage.getItem(`gtm.lately.${repo}`) ?? "[]"); } catch { return []; } };
export const addLately = (repo: string, url: string, kind: Lately["kind"]) => { try { localStorage.setItem(`gtm.lately.${repo}`, JSON.stringify([{ url, kind, at: Date.now() / 1000 }, ...lately(repo).filter((x) => x.url !== url)].slice(0, 12))); } catch { /* storage may be blocked */ } };
export function useRoute() {
  const l = use(loc);
  return useMemo(() => {
    const u = new URL(l, location.origin);
    const p = u.pathname.split("/").filter(Boolean);
    return { page: p[0] ?? "", repo: p[0] === "r" ? (p[1] ?? "") : "", view: p[0] === "r" ? (p[2] ?? "overview") : "", q: Object.fromEntries(u.searchParams) as Record<string, string | undefined> };
  }, [l]);
}
export const to = (repo: string, view: string, q: Record<string, string | number | null | undefined> = {}) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== "") u.set(k, String(v));
  return `/r/${repo}/${view}${u.size ? `?${u}` : ""}`;
};

export function useKeys(map: Record<string, (e: KeyboardEvent) => void>) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || t.closest("input,select,textarea,[contenteditable],[role=dialog]")) return;
      if (e.key === " " && t.closest("button,a")) return;
      const h = map[e.key];
      if (h) { e.preventDefault(); h(e); }
    };
    addEventListener("keydown", f);
    return () => removeEventListener("keydown", f);
  });
}
