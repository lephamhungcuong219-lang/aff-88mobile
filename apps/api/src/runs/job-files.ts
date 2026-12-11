import { lstat, readdir, rm } from "node:fs/promises";
import path from "node:path";

/** Những thứ "Dọn dữ liệu" giữ lại trong thư mục job. */
const KEEP_TOP = new Set(["logs"]);
const KEEP_IN_OUTPUT = new Set(["final"]);

/** Tổng dung lượng (byte) của một file / thư mục; 0 nếu không có. Không đi theo symlink. */
export async function sizeOf(target: string): Promise<number> {
  const info = await lstat(target).catch(() => null);
  if (!info) return 0;
  if (!info.isDirectory()) return info.size;
  const names = await readdir(target).catch(() => [] as string[]);
  let total = 0;
  for (const name of names) total += await sizeOf(path.join(target, name));
  return total;
}

/** Các đường dẫn sẽ bị xoá khi dọn: mọi thứ trừ logs/ và output/final/. */
export async function cleanableEntries(jobDir: string): Promise<string[]> {
  const entries: string[] = [];
  for (const name of await readdir(jobDir).catch(() => [] as string[])) {
    if (KEEP_TOP.has(name)) continue;
    const full = path.join(jobDir, name);
    if (name === "output" && (await lstat(full)).isDirectory()) {
      for (const inner of await readdir(full)) {
        if (!KEEP_IN_OUTPUT.has(inner)) entries.push(path.join(full, inner));
      }
      continue;
    }
    entries.push(full);
  }
  return entries;
}

export async function removeAll(paths: string[]): Promise<void> {
  for (const p of paths) await rm(p, { recursive: true, force: true });
}
