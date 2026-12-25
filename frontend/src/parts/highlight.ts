import hljs from "highlight.js/lib/common";
const names: Record<string, string> = { dockerfile: "bash", makefile: "makefile", "cmakelists.txt": "makefile" };
const ext: Record<string, string> = { h: "c", hpp: "cpp", cc: "cpp", mjs: "javascript", cjs: "javascript", jsx: "javascript", tsx: "typescript", vue: "xml", svelte: "xml", html: "xml", svg: "xml", toml: "ini", cfg: "ini", conf: "ini", yml: "yaml", zsh: "bash", ps1: "bash", gradle: "java", jsonc: "json", lock: "ini" };
export function language(path: string) {
  const f = path.slice(path.lastIndexOf("/") + 1).toLowerCase(), e = f.slice(f.lastIndexOf(".") + 1);
  const l = names[f] ?? ext[e] ?? e;
  return hljs.getLanguage(l) ? l : null;
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Highlighted HTML per line. highlight.js escapes its input; spans that cross lines are closed and reopened. */
export function highlight(text: string, path: string): string[] {
  const l = text.length < 400_000 ? language(path) : null;
  if (!l) return text.split("\n").map(esc);
  const open: string[] = [];
  return hljs.highlight(text, { language: l, ignoreIllegals: true }).value.split("\n").map((line) => {
    const start = open.join("");
    for (const m of line.matchAll(/<span[^>]*>|<\/span>/g)) if (m[0] === "</span>") open.pop(); else open.push(m[0]);
    return start + line + "</span>".repeat(open.length);
  });
}
