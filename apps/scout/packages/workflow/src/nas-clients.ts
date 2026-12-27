import { basename, resolve } from "node:path";
import { parseEpisode, video } from "./local-storage.js";
import { TianyiClient } from "./tianyi-client.js";
import type { ResourceCandidate } from "./domain.js";

export interface Download {
  engine: "qb" | "aria2";
  id: string;
  codes: string[];
  movie: boolean;
  season: number;
  hash?: string;
  selected?: boolean;
  gids?: string[];
  temp?: string;
  mount?: number;
  bytes: number;
  speed: number;
  eta: number | null;
  percent: number;
  changed: number;
  cleanup?: "succeeded" | "failed" | "cancelled" | "partial";
}
export interface Progress {
  bytes: number;
  percent: number;
  speed: number;
  eta: number | null;
  files?: string[];
}
export function wanted(job: Download, names: string[]) {
  const used = new Set<string>();
  return names.filter((name) => {
    const code = job.movie ? job.codes[0] : parseEpisode(name, job.season);
    if (!video(name) || !code || !job.codes.includes(code) || used.has(code))
      return false;
    used.add(code);
    return true;
  });
}
async function request(url: string, init: RequestInit) {
  const response = await fetch(url, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error("NAS HTTP " + response.status);
  return response;
}
export class DownloadFailure extends Error {}
export class QBittorrentClient {
  private cookie = "";
  constructor(private env = process.env) {}
  private async post(method: string, args: Record<string, string> = {}) {
    const base = this.env.QB_BASE_URL || "http://qbittorrent:8080";
    const call = (path: string, data: Record<string, string>) =>
      request(base + "/api/v2/" + path, {
        method: "POST",
        headers: { Cookie: this.cookie, Referer: base + "/" },
        body: new URLSearchParams(data),
      });
    if (!this.cookie) {
      const login = await call("auth/login", {
        username: this.env.QB_USERNAME || "admin",
        password: this.env.QB_PASSWORD || "",
      });
      this.cookie = login.headers.get("set-cookie")?.split(";")[0] ?? "";
      // Web API 2.16 returns 204 with a port-specific cookie, older releases return Ok.
      if (
        !this.cookie ||
        (login.status !== 204 && (await login.text()).trim() !== "Ok.")
      )
        throw Error("qB login failed");
    }
    return call(method, args);
  }
  async add(job: Download, url: string, category: string) {
    await this.post("transfer/setUploadLimit", {
      limit: String((Number(this.env.QB_UPLOAD_KIB) || 80) * 1024),
    });
    const categories = await (await this.post("torrents/categories")).json();
    if (!Object.hasOwn(categories, category))
      await this.post("torrents/createCategory", { category });
    const dir = "/data/downloads/qb/" + job.id;
    const r = await this.post("torrents/add", {
      urls: url,
      tags: job.id,
      savepath: dir,
      category,
      autoTMM: "false",
      stopCondition: "MetadataReceived",
    });
    const result = (await r.text()).trim();
    if (result.startsWith("Fails")) throw new DownloadFailure();
    if (result.startsWith("{")) {
      const reply = JSON.parse(result);
      if (reply.failure_count || (!reply.success_count && !reply.pending_count))
        throw new DownloadFailure();
    }
  }
  private async info(job: Download) {
    const rows = await (
      await this.post("torrents/info", { tag: job.id })
    ).json();
    return rows.find(
      (row: { save_path: string }) =>
        row.save_path.replace(/\/$/, "") === "/data/downloads/qb/" + job.id,
    );
  }
  async poll(job: Download): Promise<Progress> {
    const info = await this.info(job);
    if (!info) return { bytes: 0, speed: 0, percent: 0, eta: null };
    const hash: string = info.hash;
    job.hash = hash;
    if (["error", "missingFiles"].includes(info.state))
      throw new DownloadFailure();
    const files: {
      index: number;
      name: string;
      size: number;
      progress: number;
    }[] = await (await this.post("torrents/files", { hash })).json();
    const list = files.sort((a, b) => b.size - a.size);
    const pick = wanted(
      job,
      list.map((f) => f.name),
    );
    if (list.length && !pick.length) throw new DownloadFailure();
    if (list.length && !job.selected) {
      const skip = list
        .filter((f) => !pick.includes(f.name))
        .map((f) => f.index);
      if (skip.length)
        await this.post("torrents/filePrio", {
          hash,
          id: skip.join("|"),
          priority: "0",
        });
      await this.post("torrents/start", { hashes: hash });
      job.selected = true;
    }
    const selected = list.filter((f) => pick.includes(f.name));
    const bytes = selected.reduce(
      (n, f) => n + Math.floor(f.progress * f.size),
      0,
    );
    const total = selected.reduce((n, f) => n + f.size, 0);
    const done =
      total > 0 &&
      selected.every((f) => f.progress === 1) &&
      !/^checking|moving/i.test(info.state);
    return {
      bytes,
      speed: info.dlspeed,
      eta: info.eta >= 8640000 ? null : info.eta,
      percent: total ? Math.floor((bytes * 100) / total) : 0,
      ...(done && { files: pick.map((name) => safeFile(job, name)) }),
    };
  }
  async remove(job: Download) {
    const info = await this.info(job);
    if (info && (!job.hash || job.hash === info.hash))
      await this.post("torrents/delete", {
        hashes: info.hash,
        deleteFiles: "true",
      });
  }
}
function safeFile(job: Download, name: string) {
  const root = "/data/downloads/" + job.engine + "/" + job.id + "/";
  const path = resolve(root, name);
  if (!path.startsWith(root)) throw new DownloadFailure();
  return path;
}
export class Aria2Client {
  constructor(private env = process.env) {}
  private async rpc(method: string, ...args: unknown[]) {
    const r = await request(
      this.env.ARIA2_RPC_URL || "http://aria2:6800/jsonrpc",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: crypto.randomUUID(),
          method: "aria2." + method,
          params: ["token:" + this.env.ARIA2_RPC_SECRET, ...args],
        }),
      },
    );
    const reply = await r.json();
    if (reply.error) {
      if (
        method === "tellStatus" &&
        /not found/i.test(String(reply.error.message))
      )
        return { status: "removed", missing: true };
      throw Error("aria2 RPC " + method + " failed");
    }
    return reply.result;
  }
  async add(
    job: Download,
    url: string,
    name: string,
    headers: Record<string, string | string[]>,
  ) {
    if (!/^https?:\/\//i.test(url) || basename(name) !== name || !video(name))
      throw new DownloadFailure();
    const header = Object.entries(headers).map(
      ([k, v]) => k + ": " + (Array.isArray(v) ? v.join("; ") : v),
    );
    if (header.some((h) => /[\r\n]/.test(h))) throw new DownloadFailure();
    const gid = await this.rpc("addUri", [url], {
      dir: "/data/downloads/aria2/" + job.id,
      out: name,
      header,
      continue: "true",
      timeout: "60",
      "max-tries": "5",
      "all-proxy": "",
    });
    (job.gids ??= []).push(gid);
  }
  async poll(job: Download): Promise<Progress> {
    let bytes = 0,
      total = 0,
      speed = 0;
    const files: string[] = [];
    for (const gid of job.gids ?? []) {
      const r = await this.rpc("tellStatus", gid);
      if (["removed", "error"].includes(r.status)) throw new DownloadFailure();
      bytes += Number(r.completedLength);
      speed += Number(r.downloadSpeed);
      total += Number(r.totalLength);
      if (r.status === "complete") files.push(safeFile(job, r.files[0].path));
    }
    return {
      bytes,
      speed,
      eta: speed ? Math.ceil((total - bytes) / speed) : null,
      percent: total ? Math.floor((100 * bytes) / total) : 0,
      ...(files.length && files.length === job.gids?.length && { files }),
    };
  }
  async remove(job: Download) {
    for (const gid of job.gids ?? []) {
      const r = await this.rpc("tellStatus", gid);
      if (!["removed", "complete", "error"].includes(r.status))
        await this.rpc("forceRemove", gid);
      if (!r.missing) await this.rpc("removeDownloadResult", gid);
      job.gids = job.gids?.filter((id) => id !== gid) ?? [];
    }
  }
}
export class OpenListClient {
  constructor(private env = process.env) {}
  private async api(path: string, body: unknown, method = "POST") {
    const r = await request(
      (this.env.OPENLIST_BASE_URL || "http://openlist:5244") + "/api/" + path,
      {
        method,
        headers: {
          Authorization: this.env.OPENLIST_TOKEN || "",
          "Content-Type": "application/json",
        },
        ...(method === "POST" && { body: JSON.stringify(body) }),
      },
    );
    const reply = await r.json();
    if (reply.code !== 200) throw Error("OpenList " + path + " failed");
    return reply.data;
  }
  async submit(job: Download, c: ResourceCandidate, aria: Aria2Client) {
    const url = new URL(String(c.providerPayload["url"]));
    const password = String(c.providerPayload["password"] || "");
    const code =
      url.searchParams.get("code") ||
      url.hash.match(/#\/w\/i\/([\w-]+)/)?.[1] ||
      basename(url.pathname);
    if (!/^[\w-]+$/.test(code) || !/^[\w-]*$/.test(password))
      throw new DownloadFailure();
    let root: string;
    if (c.type === "tianyi") {
      const client = new TianyiClient({
        sessionKey: this.env.TIANYI_SESSION_KEY!,
        accessToken: this.env.TIANYI_ACCESS_TOKEN!,
        refreshToken: this.env.TIANYI_REFRESH_TOKEN!,
      });
      const targetFolderId = await client.createFolder({
        name: job.id,
        parentId: this.env.TIANYI_TEMP_ID!,
      });
      job.temp = this.env.TIANYI_TEMP_PATH!;
      root = job.temp + "/" + job.id;
      if (
        !(
          await client.saveShare({
            shareCode: code,
            accessCode: password,
            targetFolderId,
          })
        ).ok
      )
        throw new DownloadFailure();
    } else {
      root = "/scout-" + job.id;
      const mounted = await this.api("admin/storage/create", {
        mount_path: root,
        driver: "139Yun",
        addition: JSON.stringify({
          type: "share",
          link_id: code + (password ? "#" + password : ""),
          root_folder_id: "root",
        }),
        cache_expiration: 1,
      });
      job.mount = Number(mounted.id);
    }
    const files: string[] = [];
    const scan = async (path: string, n: number) => {
      const result = await this.api("fs/list", {
        path,
        refresh: true,
        page: 1,
        per_page: 0,
      });
      for (const f of result.content ?? []) {
        if (basename(f.name) !== f.name || f.name === "..") continue;
        const file = path + "/" + f.name;
        if (f.is_dir && n > 0) await scan(file, n - 1);
        else if (!f.is_dir) files.push(file);
      }
    };
    await scan(root, 5);
    for (const file of wanted(job, files)) {
      const link = await this.api("fs/link", { path: file });
      await aria.add(job, link.url, basename(file), link.header ?? {});
    }
    if (!job.gids?.length) throw new DownloadFailure();
  }
  async remove(job: Download) {
    if (job.temp)
      await this.api("fs/remove", { dir: job.temp, names: [job.id] });
    if (job.mount)
      await this.api("admin/storage/delete?id=" + job.mount, {}, "POST");
  }
}
