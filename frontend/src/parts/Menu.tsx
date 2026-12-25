import { motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { still } from "../store";
import { useOutside } from "./ui";

/** A button of a toolbar that opens a small panel. */
export function Menu({ label, icon, children, badge, wide, right }: { label: string; icon: ReactNode; children: ReactNode; badge?: number; wide?: boolean; right?: boolean }) {
  const [open, setOpen] = useState(false), ref = useOutside(() => setOpen(false));
  return <div ref={ref} className="relative"><button className="btn quiet !px-2.5" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(!open)}>{icon}<span className="max-2xl:hidden">{label}</span>{!!badge && <span className="rounded bg-cyan px-1.5 text-[11px] font-semibold text-(--on-accent)">{badge}</span>}</button>
    {open && <motion.div initial={still() ? false : { opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }} className={`panel absolute top-10 z-40 max-h-[70vh] space-y-3 overflow-auto p-3 shadow-(--shadow) ${right ? "right-0" : "left-0"} ${wide ? "w-80" : "w-64"}`}>{children}</motion.div>}</div>;
}
/** A name and its control, side by side. */
export const Row = ({ label, children }: { label: string; children: ReactNode }) => <label className="grid grid-cols-[76px_1fr] items-center gap-2"><span className="text-dim">{label}</span>{children}</label>;
