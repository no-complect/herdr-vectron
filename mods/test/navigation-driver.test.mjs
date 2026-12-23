import assert from "node:assert/strict";
import test from "node:test";
import { loadMod } from "./support/herdr.mjs";

test("Vectron navigation operates on native field commands and releases typing focus", async () => {
  const calls = [];
  const state = new Map([["keynav.fields", { agents: { v: 1, mod: "vectron-agents", label: "Agents" } }]]);
  const { default: Navigation } = await loadMod("vectron-navigation", "main.js", { herdr: {
    appHome: () => "/app", focused: () => ({ pane: "pane-1", terminal: "t1" }), hc: async () => {},
    layout: () => ({ children: [{ content: { mod: "vectron-agents" } }] }), nextCommand: async () => {},
    openOverlay: () => {}, closeOverlay: () => {}, props: () => ({}), readTextFile: async () => null,
    run: (name, args) => calls.push([name, args]), setShared: (k, v) => state.set(k, v), shared: k => state.get(k),
    theme: () => ({}), writeTextFile: async () => {},
  } });
  const nav = new Navigation();
  nav.handle = { focus() {} };
  nav.enter();
  assert.equal(state.get("keynav").active, "terminal");
  nav.input("a");
  assert.equal(state.get("keynav").active, "agents");
  nav.input("j");
  assert.equal(calls.at(-1)[0], "vectron-agents.keynav-down");
  nav.input("i");
  assert.equal(state.get("keynav").active, null);
  assert.equal(calls.at(-1)[0], "pane.focus");
});
