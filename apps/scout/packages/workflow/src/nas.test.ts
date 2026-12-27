import { MockLanguageModelV3 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LanguageModel } from "ai";
import {
  createEpisodeStates,
  type MediaTitle,
  type ResourceCandidate,
} from "./domain.js";
import { LocalStorageExecutor } from "./local-storage.js";
import {
  Aria2Client,
  OpenListClient,
  QBittorrentClient,
  type Download,
} from "./nas-clients.js";
import { pollDownload, rankSources, startLocal } from "./nas-workflow.js";
import { ProwlarrResourceProvider } from "./prowlarr-provider.js";
import {
  InMemoryWorkflowRepository,
  type PersistWorkflowRunSnapshotInput,
} from "./repository.js";
import { cleanupQuarkWork } from "./media-retention.js";

const title: MediaTitle = {
  id: "tv-9",
  title: "星海",
  originalTitle: "星海",
  type: "tv",
  tmdbId: 9,
  year: 2026,
  aliases: [],
};
const job = (): Download => ({
  engine: "qb",
  id: "test",
  season: 1,
  movie: false,
  codes: ["S01E02"],
  speed: 0,
  eta: null,
  percent: 0,
  bytes: 0,
  changed: Date.now(),
});
const candidate: ResourceCandidate = {
  id: "1",
  snapshotId: "s",
  index: 0,
  title: "星海",
  source: "test",
  type: "mobile",
  providerPayload: { url: "https://yun.139.com/shareweb/#/w/i/abc" },
};
const api = () => ({
  qb: new QBittorrentClient(),
  aria2: new Aria2Client(),
  cloud: new OpenListClient(),
});
let root: string,
  storage: LocalStorageExecutor,
  repo: InMemoryWorkflowRepository,
  s: PersistWorkflowRunSnapshotInput;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "scout-nas-"));
  storage = new LocalStorageExecutor(root);
  repo = new InMemoryWorkflowRepository();
  const season = {
    id: "tv-9_s1",
    seasonNumber: 1,
    totalEpisodes: 2,
    latestAiredEpisode: 2,
  };
  s = {
    accountId: "owner",
    connectedStorageId: "nas",
    title,
    season: {
      ...season,
      mediaTitleId: title.id,
      storageDirectoryId: "",
      qualityPreference: "4K",
      latestAiredSource: "metadata",
      status: "active",
    },
    workflowRun: {
      id: "run",
      kind: "type3_monitor",
      status: "running",
      startedAt: new Date().toISOString(),
      finishedAt: null,
      trackedSeasonId: season.id,
      auditEvents: [],
    },
    episodes: createEpisodeStates({ ...season, trackedSeasonId: season.id }),
    notifications: [],
    resourceSnapshots: [],
    transferAttempts: [],
    decisions: [],
  };
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});
async function source(name = "S01E02.mkv") {
  const dir = join(root, "downloads/qb/test");
  await mkdir(dir, { recursive: true });
  const file = join(dir, name);
  await writeFile(file, "video");
  return file;
}
describe("local storage", () => {
  it.each([
    ["movie", "Movies/星海 (2026) {tmdb-9}/星海 (2026).mkv"],
    ["tv", "TV/星海 (2026) {tmdb-9}/Season 01/星海 - S01E02.mkv"],
    ["anime", "Anime/星海 (2026) {anilist-8}/Season 01/星海 - S01E02.mkv"],
  ] as const)("moves %s and refuses overwrite", async (type, relative) => {
    const t = {
      ...title,
      type,
      ...(type === "anime" && {
        source: "anilist" as const,
        anilistId: 8,
        tmdbId: null,
      }),
    };
    const file = await source();
    const dest = await storage.importVideo(file, t, 1, "S01E02");
    expect(dest).toBe(join(root, "media", relative));
    await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(
      storage.importVideo(await source(), t, 1, "S01E02"),
    ).rejects.toMatchObject({ code: "EEXIST" });
    expect(await readFile(dest, "utf8")).toBe("video");
  });
  it("blocks traversal, symlink escapes and deletion of roots", async () => {
    const { directory } = await storage.directory(title, 1);
    await symlink(tmpdir(), join(directory, "out"));
    await expect(
      storage.removeDirectory(join(directory, "out")),
    ).rejects.toThrow();
    await expect(
      storage.removeDirectory(join(root, "media/TV")),
    ).rejects.toThrow();
    await expect(
      storage.createDirectory({ parentId: directory, name: "../evil" }),
    ).rejects.toThrow();
  });
  it("uses inventory and air gate before invoking search or model", async () => {
    await storage.importVideo(await source(), title, 1, "S01E01");
    s.season.latestAiredEpisode = 1;
    const search = vi.fn();
    await startLocal(repo, s, {
      storage,
      model: {} as LanguageModel,
      resourceProvider: { search },
    });
    expect(s.episodes[0]?.obtained).toBe(true);
    expect(search).not.toHaveBeenCalled();
  });
});
it("Prowlarr allows torrent URLs only for NAS and ignores dead swarms", async () => {
  const fetchJson = vi.fn(async () =>
    [0, 5].map((n) => ({
      protocol: "torrent",
      title: "星海",
      downloadUrl: "https://index/" + n,
      seeders: n,
    })),
  );
  const options = { baseURL: "http://prowlarr", apiKey: "key", fetchJson };
  const query = { keyword: "A B" };
  const { candidates } = await new ProwlarrResourceProvider({
    ...options,
    allowTorrentUrls: true,
  }).search(query);
  expect(fetchJson).toHaveBeenCalledWith(
    "http://prowlarr/api/v1/search?query=A%20B&type=search",
    expect.objectContaining({
      headers: expect.objectContaining({ "X-Api-Key": "key" }),
    }),
  );
  expect(rankSources([candidate, ...candidates])).toEqual([candidates[1]]);
  expect(
    rankSources([candidate, candidates[0]!], {
      ...process.env,
      OPENLIST_TOKEN: "1",
      ARIA2_RPC_SECRET: "1",
    }),
  ).toEqual([candidate]);
  expect(
    (await new ProwlarrResourceProvider(options).search(query)).candidates,
  ).toEqual([]);
});
it.each([200, 204])(
  "qB authenticates (%i), stops for metadata, skips other episodes and deletes only its own task",
  async (status) => {
    const calls = new Map<string, URLSearchParams>();
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const key = url.split("/").pop()!;
      calls.set(key, init.body as URLSearchParams);
      if (key === "login")
        return new Response(status === 204 ? null : "Ok.", {
          status,
          headers: { "Set-Cookie": "SID=123; Path=/" },
        });
      expect(init.headers).toMatchObject({ Cookie: "SID=123" });
      if (key === "add" && status === 204)
        return Response.json({ success_count: 1, failure_count: 0 });
      if (key === "categories") return Response.json({});
      if (key === "info")
        return Response.json([
          {
            hash: "mine",
            save_path: "/data/downloads/qb/test",
            eta: 9,
            dlspeed: 22,
          },
        ]);
      if (key === "files")
        return Response.json(
          ["S01E01.mkv", "S01E02.mkv", "S02E02.mkv", "notes.txt"].map(
            (name, index) => ({ index, name, size: 100, progress: 0.5 }),
          ),
        );
      return new Response("Ok.");
    });
    const qb = new QBittorrentClient(),
      j = job();
    await qb.add(j, "magnet:?xt=urn:btih:a", "tv");
    expect(calls.get("add")?.get("stopCondition")).toBe("MetadataReceived");
    expect(await qb.poll(j)).toMatchObject({ percent: 50, speed: 22, eta: 9 });
    expect(calls.get("filePrio")?.get("id")).toBe("0|2|3");
    expect(calls.get("filePrio")?.get("priority")).toBe("0");
    await qb.remove(j);
    expect(calls.get("delete")?.get("deleteFiles")).toBe("true");
  },
);
it("OpenList mobile mount supplies headers to aria2, then releases temporary storage", async () => {
  const j = { ...job(), engine: "aria2" as const };
  const methods: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    methods.push(body.method || url);
    if (url.includes("/storage/create")) {
      expect(JSON.parse(body.addition).link_id).toBe("abc");
      return Response.json({ code: 200, data: { id: 7 } });
    }
    if (url.endsWith("/list"))
      return Response.json({
        code: 200,
        data: { content: [{ name: "S01E02.mp4" }] },
      });
    if (url.endsWith("/link"))
      return Response.json({
        code: 200,
        data: { url: "https://cdn/video", header: { Cookie: ["x=y"] } },
      });
    if (url.includes("/storage/delete")) return Response.json({ code: 200 });
    if (body.method === "aria2.addUri")
      expect(body.params[2].header).toEqual(["Cookie: x=y"]);
    return Response.json({
      result:
        body.method === "aria2.tellStatus"
          ? {
              status: "active",
              completedLength: "30",
              totalLength: "100",
              downloadSpeed: "5",
            }
          : "gid",
    });
  });
  const { cloud, aria2 } = api();
  await cloud.submit(j, candidate, aria2);
  expect(await aria2.poll(j)).toMatchObject({ percent: 30, speed: 5, eta: 14 });
  await aria2.remove(j);
  await cloud.remove(j);
  expect(methods).toContain("aria2.forceRemove");
  expect(methods.at(-1)).toContain("delete?id=7");
});
async function pending(j = job()) {
  s.season.storageDirectoryId = (await storage.directory(title, 1)).directory;
  s.workflowRun.download = j;
  s.workflowRun.status = "downloading";
  await repo.saveWorkflowRunSnapshot(s);
}
it("poll survives reload, records progress, imports, notifies and cleans only imported files", async () => {
  await pending();
  const clients = api(),
    path = await source();
  const progress = { bytes: 5, percent: 50, speed: 1, eta: 5 };
  vi.spyOn(clients.qb, "poll")
    .mockResolvedValueOnce(progress)
    .mockResolvedValue({ ...progress, percent: 100, files: [path] });
  const remove = vi.spyOn(clients.qb, "remove").mockResolvedValue();
  await pollDownload(repo, "owner", "run", false, clients, storage);
  expect(
    (await repo.listActiveWorkflowRuns("owner"))[0]?.workflowRun.progress,
  ).toMatchObject({ percent: 50, engine: "qb" });
  await pollDownload(repo, "owner", "run", false, clients, storage);
  const done = await repo.getWorkflowRunSnapshot("run", "owner");
  expect(done?.episodes[1]?.obtained).toBe(true);
  expect(done?.workflowRun.status).toBe("succeeded");
  expect(done?.notifications).toHaveLength(1);
  expect(remove).toHaveBeenCalledTimes(1);
  const dir = s.season.storageDirectoryId;
  await writeFile(join(dir, "personal.txt"), "private");
  const cleanup = await cleanupQuarkWork({
    repository: repo,
    scope: { accountId: "owner", connectedStorageId: "nas" },
    titleId: title.id,
    local: true,
    storage,
    now: new Date(),
    protectedDirectories: new Set(),
  });
  expect(cleanup).toMatchObject({ status: "cleaned", deletedFiles: 1 });
  expect(await readFile(join(dir, "personal.txt"), "utf8")).toBe("private");
});
it("times out after six hours without progress and trips second miss", async () => {
  s.season.patrolMissCount = 1;
  s.season.patrolMissSignature = "2";
  await pending({ ...job(), changed: Date.now() - 21600001 });
  const clients = api();
  vi.spyOn(clients.qb, "poll").mockRejectedValue(Error("offline"));
  vi.spyOn(clients.qb, "remove").mockResolvedValue();
  await pollDownload(repo, "owner", "run", false, clients, storage);
  const failed = await repo.getWorkflowRunSnapshot("run", "owner");
  expect(failed?.workflowRun.status).toBe("failed");
  expect(failed?.season.autoAcquirePaused).toBe(true);
});
it("rejects cross-account cancellation and never imports cancelled files", async () => {
  await pending();
  const clients = api();
  const remove = vi.spyOn(clients.qb, "remove").mockResolvedValue();
  expect(await pollDownload(repo, "other", "run", true, clients, storage)).toBe(
    false,
  );
  expect(await pollDownload(repo, "owner", "run", true, clients, storage)).toBe(
    true,
  );
  expect(remove).toHaveBeenCalledTimes(1);
  expect(
    (await repo.getWorkflowRunSnapshot("run", "owner"))?.workflowRun.status,
  ).toBe("cancelled");
});

it("selects once before dispatch and never calls the model from progress polls", async () => {
  const generate = vi.fn(async () => ({
    content: [{ type: "text" as const, text: "1" }],
    finishReason: { unified: "stop" as const, raw: "stop" },
    usage: {
      inputTokens: {
        total: undefined,
        noCache: undefined,
        cacheRead: undefined,
        cacheWrite: undefined,
      },
      outputTokens: { total: undefined, text: undefined, reasoning: undefined },
    },
    warnings: [],
  }));
  const model = new MockLanguageModelV3({ doGenerate: generate });
  const resourceProvider = {
    search: vi.fn(async () => ({
      id: "s",
      keyword: "星海",
      provider: "test",
      createdAt: new Date().toISOString(),
      candidates: [
        {
          ...candidate,
          type: "magnet" as const,
          providerPayload: { url: "magnet:?xt=urn:btih:test", seeders: 4 },
        },
      ],
    })),
  };
  const add = vi.spyOn(QBittorrentClient.prototype, "add").mockResolvedValue();
  await storage.importVideo(await source(), title, 1, "S01E01");
  await startLocal(repo, s, { storage, resourceProvider, model });
  expect(add).toHaveBeenCalledWith(
    expect.objectContaining({ codes: ["S01E02"] }),
    "magnet:?xt=urn:btih:test",
    "tv",
  );
  const clients = api();
  vi.spyOn(clients.qb, "poll").mockResolvedValue({
    bytes: 10,
    speed: 5,
    percent: 20,
    eta: 8,
  });
  await pollDownload(repo, "owner", "run", false, clients, storage);
  await pollDownload(repo, "owner", "run", false, clients, storage);
  expect(generate).toHaveBeenCalledTimes(1);
  expect(resourceProvider.search).toHaveBeenCalledTimes(1);
});
it("retains pending cleanup when an offline downloader times out", async () => {
  await pending({ ...job(), changed: 0 });
  const clients = api();
  vi.spyOn(clients.qb, "poll").mockRejectedValue(Error("offline"));
  vi.spyOn(clients.qb, "remove").mockRejectedValue(Error("offline"));
  await pollDownload(repo, "owner", "run", false, clients, storage);
  expect(
    (await repo.getWorkflowRunSnapshot("run", "owner"))?.workflowRun.status,
  ).toBe("failed");
  expect(
    await repo.getAccountSetting("owner", "nas_cleanup_pending"),
  ).toContain("test");
});
