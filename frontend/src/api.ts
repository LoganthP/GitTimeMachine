import { useQuery, type UseQueryOptions } from "@tanstack/react-query";
import { NOTES, again, isOnline, notes, sendFile } from "./online";

export class ApiError extends Error {
  code = ""; missing: number[] | null = null;
  constructor(message: string, public hint: string | null, public status: number) { super(message); }
}
export type Params = Record<string, string | number | boolean | null | undefined>;
export const qs = (p: Params) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null && v !== "" && v !== false) u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : "";
};
async function raw<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let r: Response;
  try {
    const raw = body instanceof Blob;
    r = await fetch(`/api${url}`, {
      method, signal, body: raw ? body : body === undefined ? undefined : JSON.stringify(body),
      headers: { ...(method === "GET" ? {} : { "X-GTM-Request": "1" }), ...(body !== undefined && !raw ? { "Content-Type": "application/json" } : {}) },
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError("The GitTimeMachine server is not answering.", "Check that the container is running: docker compose ps", 0);
  }
  if (!r.ok) {
    const b = await r.json().catch(() => null);
    const e = new ApiError(b?.error?.message ?? `The server answered with status ${r.status}.`, b?.error?.hint ?? null, r.status); e.code = b?.error?.code ?? ""; e.missing = b?.missing ?? null; throw e;
  }
  return r.json() as Promise<T>;
}
async function call<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  if (NOTES.test(url) && (await isOnline(raw))) return notes<T>(raw, method, url, body);
  // A file sent again can reach yet another copy of the server, so this may take a few rounds.
  for (let round = 0; ; round++) {
    try { return await raw<T>(method, url, body, signal); }
    catch (e) { if (round > 6 || !(e instanceof ApiError) || e.code !== "send_again" || !(await again(raw, url))) throw e; }
  }
}
/** Sends a bundle or a ZIP. The online version takes files in pieces and keeps a copy in this browser. */
export const upload = async (f: File, c?: Config) => (c?.online ? sendFile(raw, f, c.max_upload_mb * 1048576) : call<{ job: string }>("POST", `/repos/upload?name=${encodeURIComponent(f.name)}`, f));
export const get = <T,>(url: string, signal?: AbortSignal) => call<T>("GET", url, undefined, signal);
export const post = <T,>(url: string, body: unknown = {}) => call<T>("POST", url, body);
export const del = <T,>(url: string) => call<T>("DELETE", url);

/** Cached GET. Pass null to wait. */
export function useGet<T>(url: string | null, opts: Partial<UseQueryOptions<T, ApiError>> = {}) {
  return useQuery<T, ApiError>({ queryKey: [url], queryFn: ({ signal }) => get<T>(url!, signal), enabled: url !== null, ...opts });
}

export interface Repo { id: string; name: string; source: string; origin: string | null; added_at: number; opened_at: number; indexed_at: number | null; status: string; error: string | null; version: number; location: string; job: string | null }
export interface Found { key: string; name: string; location: string; bare: boolean; registered: string | null }
export interface Job { id: string; kind: string; phase: string; status: "running" | "done" | "failed" | "cancelled"; done: number; total: number; repo: string | null; error: string | null; hint: string | null }
export interface Config { version: string; allow_worktree_restore: boolean; allow_clone: boolean; read_only: boolean; online: boolean; trusted_git_hosts: string[]; max_clone_mb: number; max_upload_mb: number; max_recover_mb: number; sample: boolean; libgit2: string }
export interface Commit { seq: number; oid: string; parents: string[]; author: string; email: string; time: number; date: string; summary: string; files: number; adds: number; dels: number; merge: boolean }
export interface Change { path: string; old_path: string | null; status: string; adds: number; dels: number; binary: boolean }
export interface RefName { name: string; kind: "branch" | "remote" | "tag" }
export interface CommitFull extends Commit {
  committer: string; committer_email: string; commit_time: number; commit_date: string; message: string; row: number; boundary: boolean;
  children: string[]; branches: RefName[]; refs: RefName[]; diff: { parent: string | null; files: number; adds: number; dels: number; changes: Change[] };
}
export interface Ref extends RefName { oid: string; head: boolean; time: number; summary: string; message: string | null }
export interface Refs { head: string | null; head_branch: string | null; detached: boolean; bare: boolean; shallow: boolean; submodules: boolean; stale: boolean; refs: Ref[] }
export interface Timeline { seq: number[]; oid: string[]; time: number[]; adds: number[]; dels: number[]; files: number[]; merge: number[]; author: number[]; lane: number[]; parents: number[][]; authors: string[]; keys: string[] }
export interface Capsule extends Commit { id: string; name: string; tags: string; description: string; notes: string; available: boolean; branches: string[] }
export interface Dep { from: string; to: string; line: number; spec?: string; stated: boolean; changed?: boolean; before?: boolean }
export interface Together { path: string; together: number; of: number; changes: number; evidence: string[] }
export type FileCell = [path: string, size: number, born: number, last: number];
export type Fossil = [path: string, deletedBy: string, born: number, died: number];
export interface RepoState { commit: string; seq: number; total: number; bytes: number; buried: number; files: FileCell[]; fossils: Fossil[] }
export type Line = [kind: " " | "+" | "-" | "@", a: number | null, b: number | null, text: string];
export interface FileDiff { binary: boolean; identical?: boolean; complete: boolean; adds: number; dels: number; lines: Line[]; old: BlobMeta | null; new: BlobMeta | null }
export interface BlobMeta { path: string; oid?: string; size?: number; binary?: boolean; mode?: string; symlink?: boolean; lfs?: boolean; image?: string | null; worktree?: boolean }
export interface FileView extends BlobMeta { oid: string; size: number; commit: string; sha256: string; text?: string; too_large: boolean }
export interface Side { kind: string; oid?: string; summary?: string; time?: number; author?: string }
export interface Comparison { from: Side; to: Side; files: number; adds: number; dels: number; changes: Change[] }
export interface Deleted { path: string; deleted_by: Commit; last_commit: string | null; blob: string | null; size: number | null; lines: number; binary: boolean; siblings: number; on_head_history: boolean | null; still_on: string[] }
export interface Version extends Commit { change: Change }

export const rawUrl = (repo: string, commit: string, path: string, inline = false) => `/api/repos/${repo}/raw${qs({ commit, path, inline })}`;
