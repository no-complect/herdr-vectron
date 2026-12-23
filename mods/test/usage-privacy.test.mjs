import assert from "node:assert/strict";
import test from "node:test";
import { loadMod } from "./support/herdr.mjs";

const visible = key => ({ terminal: "test", program: { key, name: key } });

test("usage discovery and refresh never read credentials or contact providers before consent", async () => {
  const reads = [], requests = [];
  const state = new Map();
  const { sourcesFor, fetchUsage } = await loadMod("vectron-ai-usage", "providers.js", { herdr: {
    home: () => "/fixture", appHome: () => "/app", settings: () => ({}),
    shared: key => state.get(key),
    readTextFile: async path => { reads.push(path); return null; },
    exec: async () => ({ code: 0, stdout: "null" }),
  } }, { fetch: async (...args) => { requests.push(args); throw Error("unexpected"); } });
  for (const key of ["claude", "codex", "copilot", "pi", "opencode"]) {
    const sources = await sourcesFor(visible(key), () => { throw Error("process scan"); });
    for (const source of sources) if (source.provider) await fetchUsage(source);
  }
  assert.deepEqual(requests, []);
  assert.ok(reads.every(path => !/auth\.json|credentials\.json|oauth\.json|hosts\.json|apps\.json/.test(path)));
});

test("a local Codex quota sample works with online checks disabled", async () => {
  const { sourcesFor, fetchUsage } = await loadMod("vectron-ai-usage", "providers.js", { herdr: {
    home: () => "/fixture", appHome: () => "/app", settings: () => ({}), shared: () => null,
    readTextFile: async () => { throw Error("credential read"); },
    exec: async () => ({ code: 0, stdout: JSON.stringify({ at: "2026-01-01T00:00:00Z", windows: [{ used_percent: 17, window_minutes: 300, resets_at: 1767243600 }] }) }),
  } }, { fetch: async () => { throw Error("network call"); } });
  const [source] = await sourcesFor(visible("codex"));
  const result = await fetchUsage(source);
  assert.equal(result.windows[0].used, 17);
  assert.equal(result.fetched, "2026-01-01T00:00:00Z");
  assert.equal(result.source, "local");
});


test("revoking online permission during credential reading prevents the request", async () => {
  const state = new Map([["vectron-ai-usage.online", { codex: true }]]);
  let requests = 0;
  const { sourcesFor, fetchUsage } = await loadMod("vectron-ai-usage", "providers.js", { herdr: {
    home: () => "/fixture", appHome: () => "/app", settings: () => ({}),
    shared: key => state.get(key), exec: async () => ({ code: 0, stdout: "null" }),
    readTextFile: async () => {
      state.set("vectron-ai-usage.online", { codex: false });
      return JSON.stringify({ tokens: { access_token: "fixture" } });
    },
  } }, { fetch: async () => { requests++; throw Error("unexpected"); } });
  const [source] = await sourcesFor(visible("codex"));
  const usage = await fetchUsage(source);
  assert.equal(usage.note, "Online checks off");
  assert.equal(requests, 0);
});
