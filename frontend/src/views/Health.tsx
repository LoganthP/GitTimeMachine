import { Check, TriangleAlert } from "lucide-react";
import { motion } from "motion/react";
import { useGet, type Repo } from "../api";
import { Empty, Problem, Skeleton } from "../parts/ui";
import { go, still, to } from "../store";
interface Ev { path?: string; dir?: string; oid?: string; label?: string; value: string; person?: string; day?: string }
export interface HealthData { signals: { id: string; title: string; rule: string; found: string; evidence: Ev[] }[]; checks: { label: string; ok: boolean; note: string }[] }
export function Health({ repo: { id } }: { repo: Repo }) {
  const h = useGet<HealthData>(`/repos/${id}/health`);
  if (h.error) return <Problem error={h.error} retry={() => h.refetch()} />;
  if (!h.data) return <Skeleton rows={10} h={20} />;
  const open = (s: string, e: Ev) => go(s.endsWith("branches") ? to(id, "branches", { b: e.label }) : e.day ? to(id, "commits", { since: e.day, until: e.day }) : e.person ? to(id, "commits", { person: e.person }) : e.path ? to(id, "lens", { path: e.path }) : e.dir !== undefined ? to(id, "lens", { path: e.dir || undefined }) : to(id, "impact", { at: e.oid }));
  return (
    <div className="page space-y-6"><header><h1>Signals worth a look</h1><p className="max-w-[78ch] text-dim">Each signal states its rule and lists what it found. They point to places to investigate. They are no judgement of quality, security or people.</p></header>
      <ul className="grid gap-x-10 gap-y-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Checks">{h.data.checks.map((c) => <li key={c.label} className="flex gap-3">{c.ok ? <Check size={18} className="mt-0.5 shrink-0 text-green" /> : <TriangleAlert size={18} className="mt-0.5 shrink-0 text-amber" />}<span>{c.label}{!c.ok && <span className="text-amber"> (no)</span>}{c.note && <span className="block text-dim">{c.note}</span>}</span></li>)}</ul>
      {!h.data.signals.length ? <Empty>Nothing in this history stands out by any of the rules.</Empty> : <div className="grid items-start gap-x-8 gap-y-6 lg:grid-cols-2" data-testid="signals">{h.data.signals.map((s, i) => <motion.section key={s.id} initial={still() ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24, delay: i * 0.04 }}><div className="flex items-baseline justify-between gap-4"><h2 className="text-[18px] !font-light">{s.title}</h2><span className="text-amber">{s.found}</span></div><p className="mb-2 text-dim">{s.rule}</p>
        <ul>{s.evidence.map((e, k) => <li key={k}><button className="flex w-full items-baseline gap-4 border-t border-edge py-1.5 text-left hover:text-cyan" onClick={() => open(s.id, e)}><span className={`min-w-0 flex-1 truncate ${e.path || e.dir ? "hash" : ""}`}>{e.path ?? (e.dir !== undefined ? e.dir || "top folder" : e.label)}</span><span className="shrink-0 text-dim">{e.value}</span></button></li>)}</ul></motion.section>)}</div>}
    </div>
  );
}
