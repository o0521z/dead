import { expect, it, vi } from "vitest";
import { discoverFeed } from "./discover-cache";
const state = vi.hoisted(() => ({ saved: "", imdb: null as string | null }));
vi.mock("../workflow-runtime", () => ({
 getAccountScopedSettings: () => ({ getSetting: async (k:string) => k === "omdbApiKey" ? "test" : null }),
 getTmdbAccesses: async () => [],
 getWorkflowRepository: () => ({
   getDiscoverCache: async () => JSON.stringify({ cycleDate: "old", expiresAt: "old", hasMore: false, items: [{ rank: 1, tmdbId: 45, imdbId: "tt123", rottenTomatoes: "86%" }] }),
   putDiscoverCache: async (_a:string,_c:string,raw:string) => { state.saved=raw; },
 }),
}));
vi.mock("../anilist/server-client",()=>({}));
vi.mock("./discover",()=>({discoverTmdb:async()=>({items:[{rank:1,tmdbId:45,imdbId:state.imdb,rottenTomatoes:null}],hasMore:false})}));
it.each([[null,"86%"],["tt456",null]] as const)("handles incomplete refresh for %s",async (id,expected)=>{
 state.saved=""; state.imdb=id;
 const result=await discoverFeed("viewer","movie",1,new Set(),true);
 expect(result.items[0]?.rottenTomatoes).toBe(expected);
 await vi.waitFor(()=>expect(state.saved).not.toBe(""));
 expect(JSON.parse(state.saved).items[0].rottenTomatoes).toBe(expected);
});
