// Folder isolation for object files (Node). A path from object.yaml or a request may only name a
// file inside its own object folder: no absolute paths, no "..", no symlink that leads outside.
import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import { escapesFolder } from "./checks.js";
/** Syntactic check: relative, no NUL, no drive letter, never climbs above the folder. */
export function isSafeRelPath(rel: string): boolean {
  if (typeof rel !== "string" || !rel || rel.includes("\0")) return false;
  if (/^[\\/]/.test(rel) || /^[A-Za-z]:/.test(rel) || rel.startsWith("~")) return false;
  return !escapesFolder(rel);
}
/** True when `target` is `root` itself or inside it (both already real paths). */
export function isInside(root: string, target: string): boolean {
  const r = path.resolve(root);
  const t = path.resolve(target);
  const rel = path.relative(r, t);
  return rel === "" || (!!rel && !rel.startsWith("..") && !path.isAbsolute(rel));
}
/**
 * Real absolute path of `rel` inside `folder`, or null when the path is unsafe, missing,
 * not a regular file, or resolves (through symlinks) outside the folder.
 */
export async function resolveInside(folder: string, rel: string): Promise<string | null> {
  if (!isSafeRelPath(rel)) return null;
  try {
    const root = await realpath(folder);
    const real = await realpath(path.join(root, rel));
    if (!isInside(root, real) || real === root) return null;
    if (!(await stat(real)).isFile()) return null;
    return real;
  } catch {
    return null;
  }
}
/** Posix form of a relative path. */
export const toPosix = (p: string): string => p.split(path.sep).join("/").replace(/\\/g, "/");
