import { prefs } from "./store";
export const short = (oid: string) => oid.slice(0, 8);
export const num = (n: number) => n.toLocaleString("en");
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1 << 20 ? `${(n / 1024).toFixed(1)} KB` : n < 1 << 30 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${(n / (1 << 30)).toFixed(2)} GB`);
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const full = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
export const date = (t: number) => day.format(t * 1000);
export const when = (t: number, iso?: string) => {
  if (prefs.get().dates === "author" && iso) return `${full.format(new Date(iso.slice(0, 19)))} ${iso.slice(19) === "+00:00" ? "UTC" : `UTC${iso.slice(19)}`}`;
  return full.format(t * 1000);
};
export const span = (s: number) => { const d = Math.max(1, Math.round(s / 86400)); return d < 60 ? plural(d, "day") : d < 730 ? plural(Math.round(d / 30.44), "month") : `${(d / 365.25).toFixed(1)} years`; };
export const ago = (t: number) => { const s = Date.now() / 1000 - t; return s < 90 ? "just now" : s < 5400 ? `${plural(Math.round(s / 60), "minute")} ago` : s < 129600 ? `${plural(Math.round(s / 3600), "hour")} ago` : `${span(s)} ago`; };
export const isoDay = (t: number) => { const d = new Date(t * 1000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const statusWord: Record<string, string> = { A: "Added", M: "Modified", D: "Deleted", R: "Renamed", C: "Copied", T: "Type changed" };
export const statusColor: Record<string, string> = { A: "text-green", M: "text-cyan", D: "text-red", R: "text-violet", C: "text-indigo", T: "text-amber" };
/** Commit bodies are usually wrapped at 72 characters. Joins those lines again, leaving lists, code and short lines alone. */
export const reflow = (t: string) => t.replace(/([^\n]{48,})\n(?=[A-Za-z0-9("'`\[])(?!\d+[.)] |[A-Z][\w-]+: )/g, "$1 ");
