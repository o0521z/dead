import { constants } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  open,
  readdir,
  rmdir,
  rename,
  rm,
  unlink,
} from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import type { MediaTitle, TransferAttempt } from "./domain.js";
import { episodeCode } from "./domain.js";
import type { StorageExecutor } from "./ports.js";

export function video(name: string) {
  return (
    /\.(mkv|mp4|avi|m4v|mov|ts|m2ts|webm|flv|wmv)$/i.test(name) &&
    !/\b(sample|trailer)\b/i.test(name)
  );
}
export function parseEpisode(name: string, season = 1) {
  const pair = /S(\d{1,3})[ ._-]*E(\d{1,4})/i.exec(name);
  if (pair) return episodeCode(Number(pair[1]), Number(pair[2]));
  const single = /(?:^|[ ._[-])(?:EP?|第)?(\d{1,3})(?:集|话|[.\] _-]|$)/i.exec(
    basename(name),
  );
  return single ? episodeCode(season, Number(single[1])) : null;
}
function component(name: string) {
  if (!name || name === "." || name === ".." || /[\\/\0]/.test(name))
    throw Error("Invalid path component");
  return name;
}
function below(root: string, path: string) {
  const child = relative(root, path);
  if (!child || child.startsWith("..") || child.startsWith("/"))
    throw Error("Outside NAS scope");
  return path;
}
// Reject symlinks in every existing ancestor, including the leaf.
async function check(root: string, path: string) {
  const target = resolve(path);
  below(root, target);
  let current = root;
  for (const part of ["", ...relative(root, target).split("/")]) {
    current = join(current, part);
    const stat = await lstat(current).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e;
    });
    if (stat?.isSymbolicLink()) throw Error("NAS symlink refused");
  }
  return target;
}
async function move(source: string, target: string) {
  if (!(await lstat(source)).isFile()) throw Error("Expected regular file");
  // Reserve the name exclusively. Never replace a user's existing library file.
  await (await open(target, "wx")).close();
  try {
    await rename(source, target);
  } catch (e) {
    await unlink(target);
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
    const temp = target + "." + crypto.randomUUID() + ".part";
    try {
      await copyFile(source, temp, constants.COPYFILE_EXCL);
      const { link } = await import("node:fs/promises");
      await link(temp, target);
      await unlink(source);
    } finally {
      await rm(temp, { force: true });
    }
  }
}
export class LocalStorageExecutor implements StorageExecutor {
  constructor(readonly root = "/data") {}
  private async media(path: string, write = false) {
    const full = await check(this.root, path);
    const parts = relative(join(this.root, "media"), full).split("/");
    if (
      !["Movies", "TV", "Anime"].includes(parts[0]!) ||
      (write && parts.length < 2)
    )
      throw Error("Protected media directory");
    return full;
  }
  async directory(t: MediaTitle, season: number) {
    const title = component(
      t.title.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim(),
    );
    const key =
      t.anilistId && t.source === "anilist"
        ? "anilist-" + t.anilistId
        : "tmdb-" + t.tmdbId;
    const category =
      t.type === "movie" ? "Movies" : t.type === "anime" ? "Anime" : "TV";
    const parent = join(this.root, "media", category);
    await this.media(parent);
    await mkdir(parent, { recursive: true });
    const existing = (await this.listChildDirectories(parent)).find(
      (d) =>
        d.name.endsWith("{" + key + "}") ||
        d.name === title + " (" + t.year + ")",
    );
    const base =
      existing?.id ??
      (await this.createDirectory({
        parentId: parent,
        name: title + " (" + t.year + ") {" + key + "}",
      }));
    return {
      title,
      directory:
        t.type === "movie"
          ? base
          : await this.createDirectory({
              parentId: base,
              name: "Season " + String(season).padStart(2, "0"),
            }),
    };
  }
  async importVideo(
    source: string,
    t: MediaTitle,
    season: number,
    code: string,
  ) {
    if (!video(source) || !/^S\d+E\d+$/.test(code))
      throw Error("Invalid video");
    const path = await check(this.root, source);
    below(join(this.root, "downloads"), path);
    const { directory, title } = await this.directory(t, season);
    const target = join(
      directory,
      title +
        (t.type === "movie" ? " (" + t.year + ")" : " - " + code) +
        extname(path),
    );
    await move(path, target);
    return target;
  }
  async cleanDownload(engine: "qb" | "aria2", id: string) {
    const path = join(this.root, "downloads", engine, component(id));
    await rm(await check(this.root, path), { recursive: true, force: true });
  }
  async createDirectory({
    parentId,
    name,
  }: {
    parentId: string;
    name: string;
  }) {
    const path = await this.media(
      join(await this.media(parentId), component(name)),
      true,
    );
    await mkdir(path, { recursive: true });
    return path;
  }
  private async tree(directoryId: string, depth = 20) {
    const root = await this.media(directoryId);
    const rows: { id: string; path: string; dir: boolean; size: number }[] = [];
    async function walk(parent: string, n: number) {
      for (const entry of await readdir(parent, { withFileTypes: true })) {
        if (!entry.isFile() && !entry.isDirectory()) continue;
        const id = join(parent, entry.name);
        rows.push({
          id,
          path: relative(root, id),
          dir: entry.isDirectory(),
          size: (await lstat(id)).size,
        });
        if (entry.isDirectory() && n > 1) await walk(id, n - 1);
      }
    }
    await walk(root, depth);
    return rows;
  }
  async listTree(input: { directoryId: string; maxDepth?: number }) {
    return (await this.tree(input.directoryId, input.maxDepth))
      .filter((f) => !f.dir)
      .map((f) => ({ path: f.path, providerFileId: f.id, sizeBytes: f.size }));
  }
  async listSubdirectories(input: { directoryId: string; maxDepth?: number }) {
    return (await this.tree(input.directoryId, input.maxDepth)).filter(
      (f) => f.dir,
    );
  }
  async listChildDirectories(directoryId: string) {
    return (await this.listSubdirectories({ directoryId, maxDepth: 1 })).map(
      (f) => ({ id: f.id, name: f.path }),
    );
  }
  async listVideoFiles(directoryId: string) {
    const season = Number(/Season (\d+)/i.exec(directoryId)?.[1] ?? 1);
    return (await this.listTree({ directoryId }))
      .filter((f) => video(f.path) && f.sizeBytes > 0)
      .map((f) => ({
        ...f,
        id: f.providerFileId,
        name: basename(f.path),
        storageDirectoryId: directoryId,
        episodeCode: parseEpisode(f.path, season),
      }));
  }
  async listUnparsedVideoFiles(id: string) {
    return (await this.listVideoFiles(id)).filter((f) => !f.episodeCode);
  }
  async deleteFiles({
    directoryId,
    fileIds,
  }: {
    directoryId: string;
    fileIds: string[];
  }) {
    for (const id of fileIds)
      await unlink(
        below(await this.media(directoryId, true), await this.media(id, true)),
      );
    return { deleted: fileIds };
  }
  async getDirectoryLocation(id: string) {
    const dir = await this.media(id, true);
    return { parentId: dirname(dir), name: basename(dir) };
  }
  async removeDirectory(
    id: string,
    options?: { onlyIfEmpty?: boolean; expectedParentId?: string },
  ) {
    if (options?.onlyIfEmpty) {
      const dir = await this.media(id, true);
      if (options.expectedParentId && dirname(dir) !== options.expectedParentId)
        return { removed: false };
      return rmdir(dir)
        .then(() => ({ removed: true }))
        .catch((e: NodeJS.ErrnoException) => {
          if (e.code !== "ENOTEMPTY") throw e;
          return { removed: false };
        });
    }
    await rm(await this.media(id, true), { recursive: true, force: true });
    return { removed: true };
  }
  async renameFile({
    directoryId,
    fileId,
    newName,
  }: {
    directoryId: string;
    fileId: string;
    newName: string;
  }) {
    const dir = await this.media(directoryId, true);
    await move(
      below(dir, await this.media(fileId, true)),
      join(dir, component(newName)),
    );
  }
  async moveFiles({
    fileIds,
    targetDirectoryId,
  }: {
    fileIds: string[];
    targetDirectoryId: string;
  }) {
    const target = await this.media(targetDirectoryId, true);
    for (const id of fileIds)
      await move(await this.media(id, true), join(target, basename(id)));
    return { moved: fileIds };
  }
  async flattenDirectory(directoryId: string) {
    const files = await this.listTree({ directoryId });
    const result = await this.moveFiles({
      fileIds: files
        .map((f) => f.providerFileId)
        .filter((id) => dirname(id) !== directoryId),
      targetDirectoryId: directoryId,
    });
    return { ...result, removed: [] };
  }
  async transfer(): Promise<TransferAttempt> {
    throw Error("Local downloads require the asynchronous worker");
  }
}
