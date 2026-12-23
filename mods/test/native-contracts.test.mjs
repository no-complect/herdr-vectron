import assert from "node:assert/strict";
import test from "node:test";
import { find, loadMod } from "./support/herdr.mjs";

const noop = () => {};
const colorTheme = {
  accent: "#f2f54a",
  ansi4: "#1683ff",
  ansi5: "#f239d1",
  ansi6: "#72dac0",
  ansi12: "#7ab5ff",
  ansi13: "#ffa0eb",
  ansi14: "#a0ebdc",
};

test("selection flashes keep the three timed peaks, hue changes, and scope", async () => {
  let time = 0;
  const gaps = [0, 0.99999];
  const { Flash } = await loadMod(
    "vectron-agents",
    "beam.js",
    {},
    {
      Date: { now: () => time },
      Math: Object.create(Math, { random: { value: () => gaps.shift() } }),
    },
  );
  const flash = new Flash();
  const observed = [];
  const redrawTimes = [];
  let run;
  const cx = {
    spawn: (task) => {
      run = task;
    },
    sleep: async (ms) => {
      time += ms;
    },
    notify: () => {
      redrawTimes.push(time);
      observed.push(flash.iconPulse("selected", colorTheme));
    },
  };
  flash.start(cx, new Map([["selected", colorTheme.accent]]));
  assert.equal(flash.iconPulse("other", colorTheme), null);
  await run(cx);

  assert.deepEqual(redrawTimes, [0, 65, 150, 215, 425, 490, 765]);
  assert.deepEqual(
    observed.map((phase) => phase?.opacity ?? null),
    [1, 0, 0.64, 0, 0.36, 0, null],
  );
  assert.deepEqual(
    observed.filter((phase) => phase?.opacity).map((phase) => phase.color),
    [colorTheme.ansi12, colorTheme.ansi13, colorTheme.ansi14],
  );
});

test("each selected agent gets its own glyph and other programs use their existing icons", async () => {
  const { programIcon } = await loadMod("vectron-pane", "program-icon.js");
  for (const [key, name] of [
    ["codex", "codex"],
    ["claude-code", "claude"],
    ["grok-build", "grok"],
    ["agy", "antigravity"],
  ]) {
    const icon = programIcon({ key }, 14, "#ffffff");
    assert.equal(icon.args[0], `mods/vectron-icons/${name}.svg`);
    assert.deepEqual(icon.calls.size, [14]);
  }
  assert.equal(
    programIcon({ key: "other", icon: "other.png", tint: false }, 14, "#ffffff")
      .kind,
    "image",
  );
  assert.equal(programIcon(null, 14, "#ffffff"), null);
});

test("number shortcuts follow the live Agents list order, skipping closed terminals", async () => {
  const commands = [];
  const herdr = {
    agents: () => [{ address: "a" }, { address: "b" }],
    run: (...args) => commands.push(args),
    terminals: noop,
    panes: noop,
    focused: noop,
    spaces: noop,
    theme: noop,
    shared: noop,
    setShared: noop,
    setAgentOrder: noop,
    openOverlay: noop,
    closeOverlay: noop,
    props: noop,
    window: noop,
    layout: noop,
    home: noop,
    nextCommand: noop,
  };
  const { default: Agents } = await loadMod("vectron-agents", "main.js", {
    herdr,
  });
  const view = new Agents();
  view.order = ["closed", "b", "a"];
  view.handleCommand("select-1");
  view.handleCommand("select-2");
  view.handleCommand("select-9");

  assert.deepEqual(
    commands.map(([command, args]) => [command, args.terminal]),
    [
      ["agent.focus", "b"],
      ["agent.focus", "a"],
    ],
  );
});

test("independent Vectron navigation resolves groups, fields and layout-scoped migrations", async () => {
  const { resolveInput, nextField, migrateBindings } = await import("../vectron-navigation/navigation.js");
  assert.equal(resolveInput(null, "w", "Terminal").group, "w");
  assert.deepEqual(resolveInput("w", "v", "Terminal").action, { kind: "command", name: "pane.split", args: { direction: "right" } });
  assert.equal(resolveInput("w", "escape", "Terminal").group, null);
  assert.deepEqual(resolveInput(null, "j", "Agents").action, { kind: "move", direction: "down" });
  assert.equal(resolveInput(null, "enter", "Terminal").action.kind, "type");
  assert.equal(nextField("Terminal", "left", ["Spaces", "Agents", "Terminal"]), "Agents");
  const keys = { "layout:vectron": { "ctrl-space": "whistle.whistle", "ctrl-[": "my.action" }, "layout:tuuxic": { "ctrl-space": "whistle.whistle" } };
  const next = migrateBindings(keys);
  assert.equal(next["layout:vectron"]["ctrl-space"], "vectron-navigation.toggle");
  assert.equal(next["layout:vectron"]["ctrl-["], "my.action");
  assert.deepEqual(next["layout:tuuxic"], keys["layout:tuuxic"]);
  assert.equal(next["mod:vectron-navigation"]["ctrl-h"], "vectron-navigation.key-ctrl-h");
  assert.equal(migrateBindings(next), null);
});

test("tab controls show another inspector and hide the currently selected inspector", async () => {
  const calls = [];
  const panel = {
    id: "panel",
    children: [
      {
        id: "panel-body",
        active: "context",
        children: [{ id: "files" }, { id: "context" }],
      },
    ],
  };
  const herdr = {
    layout: () => ({ children: [panel] }),
    run: (command, args) =>
      calls.push([command, JSON.parse(JSON.stringify(args))]),
    spaces: noop,
    panes: noop,
    terminals: noop,
    focused: noop,
    props: noop,
    openOverlay: noop,
    theme: noop,
    shared: noop,
    setShared: noop,
    exec: noop,
    readTextFile: noop,
    home: noop,
    appHome: noop,
    nextCommand: noop,
    notify: noop,
  };
  const { default: Tabs } = await loadMod("vectron-tabs", "main.js", { herdr });
  const tabs = new Tabs();
  tabs.togglePanel("absent");
  tabs.togglePanel("context");
  tabs.togglePanel("files");

  assert.deepEqual(calls, [
    ["layout.hide", { id: "panel" }],
    ["layout.select", { stack: "panel-body", child: "files" }],
    ["layout.show", { id: "panel" }],
  ]);
});

test("the layout shortcut zooms selected EGM and otherwise falls back to pane zoom", async () => {
  const calls = [];
  const main = { id: "main" };
  const body = { id: "panel-body", active: "egm" };
  const panel = { id: "panel", size: { px: 417 }, children: [body] };
  const state = new Map([["layout", "vectron"]]);
  const { default: Tabs } = await loadMod("vectron-tabs", "main.js", {
    herdr: {
      layout: () => ({ children: [main, panel] }),
      spaces: () => [{ active: true, tabs: [{ id: "t1", active: true }] }],
      run: (command, args) => calls.push([command, args && { ...args }]),
      shared: (key) => state.get(key),
      setShared: (key, value) => state.set(key, value),
      panes: noop, terminals: noop, focused: noop, props: noop, openOverlay: noop,
      theme: noop, exec: noop, readTextFile: noop, home: noop, appHome: noop,
      nextCommand: noop, notify: noop,
    },
  });
  const tabs = new Tabs();
  tabs.egmInstalled = true;
  const expanded = [
    ["layout.resize", { id: "panel", weight: 1 }],
    ["layout.hide", { id: "main" }],
  ];
  const restored = [
    ["layout.resize", { id: "panel", px: 417 }],
    ["layout.show", { id: "main" }],
  ];

  tabs.togglePanelZoom(true);
  tabs.syncPanelZoom("egm", "t1");
  assert.deepEqual(calls.splice(0), expanded);
  tabs.togglePanelZoom(true);
  assert.deepEqual(calls.splice(0), restored);

  tabs.togglePanelZoom(true);
  tabs.syncPanelZoom("egm", "t2");
  assert.deepEqual(calls.splice(0), [...expanded, ...restored]);

  body.active = "changes";
  tabs.togglePanelZoom(true);
  assert.deepEqual(calls.splice(0), [["pane.zoom", undefined]]);
  tabs.togglePanelZoom();
  tabs.syncPanelZoom("egm", "t1");
  assert.deepEqual(calls.splice(0), [...expanded, ...restored]);

  body.active = "egm";
  tabs.egmInstalled = false;
  tabs.togglePanelZoom(true);
  assert.deepEqual(calls, [["pane.zoom", undefined]]);
});

function tasks() {
  const pending = [];
  const context = {
    spawn: (body) => pending.push(body(context)),
    notify: noop,
    timer: { every: noop },
  };
  return {
    context,
    async flush() {
      while (pending.length) await Promise.all(pending.splice(0));
    },
  };
}

const contextHost = {
  watchFolder: noop,
  appHome: () => "/fixture",
  props: () => ({}),
  layout: noop,
  panes: noop,
  focused: noop,
  terminals: noop,
  theme: () => colorTheme,
  settings: () => ({}),
  shared: noop,
  openOverlay: noop,
  closeOverlay: noop,
  exec: noop,
};

test("Context rejects late reads across agent and session switches and skips hidden refreshes", async () => {
  const requests = [];
  const herdr = {
    ...contextHost,
    exec: (_program, args) =>
      new Promise((resolve) =>
        requests.push({
          request: JSON.parse(args[2]),
          resolve: (data) => resolve({ code: 0, stdout: JSON.stringify(data) }),
        }),
      ),
  };
  const { default: Inspector } = await loadMod("vectron-context", "main.js", {
    herdr,
  });
  const timeline = tasks();
  const view = new Inspector();
  let selected = null;
  let isVisible = true;
  view.target = () => selected;
  view.visible = () => isVisible;
  view.init({}, timeline.context);

  selected = { address: "old", provider: "codex" };
  view.refresh(timeline.context);
  selected = { address: "new", provider: "grok" };
  view.refresh(timeline.context);
  assert.deepEqual(
    requests.map(({ request }) => request.address),
    ["old", "new"],
  );

  requests[1].resolve({ path: "/new", signature: "current" });
  requests[0].resolve({ path: "/old" });
  await timeline.flush();
  assert.equal(view.data.path, "/new");
  assert.equal(view.pendingRead, null);

  selected = { address: "old", provider: "codex" };
  view.refresh(timeline.context);
  selected = { address: "another", provider: "claude" };
  view.refresh(timeline.context);
  selected = { address: "old", provider: "codex" };
  const currentRead = tasks();
  view.refresh(currentRead.context);

  requests[2].resolve({ path: "/first-read-of-old" });
  requests[3].resolve({ path: "/another" });
  await timeline.flush();
  assert.equal(view.data, null);

  requests[4].resolve({ path: "/current-read-of-old" });
  await currentRead.flush();
  assert.equal(view.data.path, "/current-read-of-old");

  selected = { ...selected, session_id: "first-thread", pid: 123 };
  view.refresh(timeline.context);
  view.replayCutoff = 12;
  selected = { ...selected, session_id: "second-thread" };
  const nextSession = tasks();
  view.refresh(nextSession.context);
  assert.equal(requests.length, 7);

  requests[5].resolve({ path: "/first-session" });
  await timeline.flush();
  assert.equal(view.data, null);
  assert.equal(view.replayCutoff, null);
  requests[6].resolve({ path: "/second-session" });
  await nextSession.flush();
  assert.equal(view.data.path, "/second-session");

  isVisible = false;
  view.refresh(timeline.context);
  assert.equal(requests.length, 7);
});

test("Context queues manual Refresh behind its own check and drops it when the agent changes", async () => {
  const requests = [];
  const { default: Inspector } = await loadMod("vectron-context", "main.js", {
    herdr: {
      ...contextHost,
      exec: (_program, args) => new Promise((resolve) => {
        requests.push({
          request: JSON.parse(args[2]),
          complete: (data) => resolve({ code: 0, stdout: JSON.stringify(data) }),
        });
      }),
    },
  });
  const { context, flush } = tasks();
  const view = new Inspector();
  let address = "first";
  view.target = () => ({ address, provider: "codex" });
  view.visible = () => true;
  view.init({}, context);
  view.refresh(context, true);
  view.refresh(context, false, true);
  assert.equal(requests.length, 1);
  requests[0].complete({ path: "/first", signature: "first-version" });
  await new Promise(setImmediate);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].request.signature, null);
  requests[1].complete({ path: "/first", signature: "fresh" });
  await flush();
  assert.equal(view.data.signature, "fresh");

  view.refresh(context);
  view.refresh(context, true);
  address = "second";
  view.refresh(context);
  requests[2].complete({ path: "/first", signature: "late" });
  requests[3].complete({ path: "/second" });
  await flush();
  assert.equal(requests.length, 4);
  assert.equal(view.data.path, "/second");
});

test("Context keeps the selected transcript and replay when a known session restarts", async () => {
  const candidate = { path: "/fixture/chosen.jsonl", name: "Chosen session", updated: 0 };
  const requests = [];
  let pid = 123;
  let sessionId;
  const { default: Inspector } = await loadMod("vectron-context", "main.js", {
    herdr: {
      ...contextHost,
      focused: () => ({ space: "space", tab: "tab", pane: "pane", terminal: "t1" }),
      panes: () => [{ pane: "pane", tab: "tab", terminal: "t1", program: { key: "codex" } }],
      terminals: () => [
        {
          address: "t1",
          app: "codex",
          foreground: { pid, cwd: "/fixture" },
          labels: { "agent.session": sessionId },
        },
      ],
      exec: async (_program, args) => {
        const request = JSON.parse(args[2]);
        requests.push(request);
        return {
          code: 0,
          stdout: JSON.stringify({
            path: request.path ?? "/fixture/current.jsonl",
            candidates: [candidate],
          }),
        };
      },
    },
  });
  const view = new Inspector();
  const { context, flush } = tasks();
  view.init({}, context);
  await flush();

  const choice = find(view.pickerView(context), (node) => node.calls.id?.[0] === "session-0");
  choice.calls.on_click[0]({}, context);
  await flush();
  assert.equal(view.data.path, candidate.path);
  view.replayCutoff = 77;

  sessionId = "same-thread";
  assert.equal(view.attachment().selectedPath, candidate.path);
  view.refresh(context);
  await flush();
  assert.equal(requests.at(-1).session_id, "same-thread");
  assert.equal(requests.at(-1).path, candidate.path);
  assert.equal(view.replayCutoff, 77);

  pid = 456;
  view.refresh(context);
  pid = 789;
  await flush();
  assert.equal(requests.at(-1).path, candidate.path);
  assert.equal(view.data.path, candidate.path);
  assert.equal(view.replayCutoff, 77);

  sessionId = "different-thread";
  view.refresh(context);
  await flush();
  assert.equal(requests.at(-1).path, undefined);
  assert.equal(view.replayCutoff, null);

  sessionId = undefined;
  view.refresh(context);
  await flush();
  view.replayCutoff = 77;

  pid = 999;
  view.refresh(context);
  await flush();
  assert.equal(requests.at(-1).pid, 999);
  assert.equal(view.replayCutoff, null);
});

test("Context previews show byte offsets and legacy line numbers", async () => {
  const { default: Inspector } = await loadMod("vectron-context", "main.js", {
    herdr: contextHost,
  });
  const view = new Inspector();
  view.controlsFlash = { layer: () => null };
  const source = "/fixture/session.jsonl";
  const event = { id: "event", category: "user", label: "Prompt", tokens: 3, bytes: 12, source };
  view.pinned = event.id;

  for (const [position, suffix] of [
    [{ offset: 0 }, " · byte 0"],
    [{ offset: 144, line: 7 }, " · byte 144"],
    [{ line: 7 }, ":7"],
    [{}, ""],
  ]) {
    view.data = { events: [{ ...event, ...position }] };
    const location = find(view.preview(), (node) => node.calls.tooltip?.[0]?.startsWith(source));
    assert.deepEqual(location.nodes, [`session.jsonl${suffix}`]);
    assert.equal(location.calls.tooltip[0], `${source}${suffix}`);
  }
});

test("Context gives the timeline the empty preview space and releases the editor when unpinned", async () => {
  const requests = [];
  let released = 0;
  const { default: Inspector } = await loadMod("vectron-context", "main.js", {
    herdr: {
      ...contextHost,
      exec: async (_program, args) => {
        requests.push(JSON.parse(args[2]));
        return { code: 0, stdout: JSON.stringify({ text: "Fixture detail" }) };
      },
    },
    "gpui-base": { EditorState: { new: (options) => ({ options, release: () => released++ }) } },
  });
  const { context, flush } = tasks();
  const view = new Inspector();
  view.target = () => null;
  view.init({}, context);
  view.shownTarget = "";
  view.controlsFlash = { layer: noop, start: noop };
  const event = {
    id: "0", category: "user", label: "Fixture event", tokens: 3, bytes: 12, segment: 0,
    source: "/fixture/session.jsonl", offset: 0, teaser: "Fixture preview",
  };
  view.data = { path: event.source, events: [event] };
  const byId = (tree, id) => find(tree, (node) => node.calls.id?.[0] === id);
  const timeline = (tree) => find(tree, (node) => node.kind === "uniform_list" && node.args[0] === "context-events");

  for (const width of [360, 1000]) {
    view.width = width;
    const initial = view.render(context);
    assert.equal(view.preview(), null);
    assert.equal(byId(initial, "context-preview"), undefined);

    timeline(initial).calls.on_item_click[0](event.id, context);
    await flush();
    const shown = view.render(context);
    const preview = byId(shown, "context-preview");
    assert.ok(preview);
    assert.equal(find(preview, (node) => node.kind === "editor").args[0].options.value, "Fixture detail");
    byId(preview, "context-replay-event").calls.on_click[0](null, context);
    assert.equal(view.replayCutoff, 0);
    byId(preview, "context-unpin").calls.on_click[0](null, context);

    const closed = view.render(context);
    assert.ok(timeline(closed));
    assert.equal(byId(closed, "context-preview"), undefined);
    assert.ok(byId(closed, "context-live"));
  }
  assert.equal(released, 2);
  assert.deepEqual(requests.map((request) => [request.action, request.offset]), [["detail", 0], ["detail", 0]]);
});

test("Context folds the legend to the largest categories and preserves filtering and bar access", async () => {
  const { default: Inspector } = await loadMod("vectron-context", "main.js", { herdr: contextHost });
  const { context } = tasks();
  const view = new Inspector();
  view.target = () => null;
  view.init({}, context);
  view.controlsFlash = { layer: noop, start: noop };
  const counts = { runtime: 4, user: 10, results: 80, files: 70, instructions: 50 };
  const totals = { counts, sum: 214 };
  const byId = (tree, id) => find(tree, (node) => node.calls.id?.[0] === id);
  const legend = (tree) => Object.keys(counts).filter((category) => byId(tree, `category-${category}`));
  const click = (tree, id) => byId(tree, id).calls.on_click[0](null, context);

  for (const width of [360, 1000]) {
    view.width = width;
    const compact = view.breakdown(totals);
    assert.deepEqual(legend(compact), ["results", "files", "instructions"]);
    assert.ok(Object.keys(counts).every((id) => byId(compact, `bar-${id}`)));

    click(compact, "context-categories");
    const expanded = view.breakdown(totals);
    assert.deepEqual(legend(expanded), Object.keys(counts));
    click(expanded, "category-runtime");
    click(expanded, "context-categories");
    const filtered = view.breakdown(totals);
    assert.equal(view.selectedCategory, "runtime");
    assert.deepEqual(legend(filtered), ["runtime", "results", "files", "instructions"]);
    click(filtered, "context-reset-filter");
    assert.deepEqual(legend(view.breakdown(totals)), ["results", "files", "instructions"]);

    click(view.breakdown(totals), "bar-user");
    assert.equal(view.selectedCategory, "user");
    assert.ok(byId(view.breakdown(totals), "category-user"));
    click(view.breakdown(totals), "category-user");
    assert.equal(view.selectedCategory, null);
  }
  assert.equal(byId(view.breakdown({ counts: { files: 70, user: 10 }, sum: 80 }), "context-categories"), undefined);
});

test("a preview closed and reopened on the same event ignores the first request's late response", async () => {
  const reads = [];
  const { default: Inspector } = await loadMod("vectron-context", "main.js", {
    herdr: {
      ...contextHost,
      exec: () => new Promise((resolve) => reads.push((text) => resolve({ code: 0, stdout: JSON.stringify({ text }) }))),
    },
  });
  const { context, flush } = tasks();
  const view = new Inspector();
  view.target = () => null;
  view.init({}, context);
  view.controlsFlash = { layer: noop, start: noop };
  const event = { id: "1", source: "/fixture/session.jsonl", category: "user", tokens: 3, bytes: 10 };
  view.data = { path: event.source, events: [event] };

  view.inspect(event, context);
  const unpin = find(view.preview(), (node) => node.calls.id?.[0] === "context-unpin");
  unpin.calls.on_click[0](null, context);
  view.inspect(event, context);
  assert.equal(reads.length, 2);

  reads[1]("fresh preview");
  await new Promise(setImmediate);
  assert.equal(view.details, "fresh preview");
  reads[0]("late preview");
  await flush();
  assert.equal(view.details, "fresh preview");
});

test("Context keeps the two counts and percentage visible while Count details holds routine metadata", async () => {
  const { default: Inspector } = await loadMod("vectron-context", "main.js", { herdr: contextHost });
  const { context } = tasks();
  const view = new Inspector();
  view.target = () => null;
  view.init({}, context);
  view.shownTarget = "";
  view.controlsFlash = { layer: noop, start: noop };
  view.data = {
    path: "/fixture/session.jsonl", model: "fixture-model", reported: { input: 95200, window: 475000 },
    events: [{ id: "0", category: "user", tokens: 78400, segment: 0 }], files: 1,
  };
  const hasText = (tree, text) => Boolean(find(tree, (node) => node.nodes.includes(text)));
  const routine = "Reported by the last model request; an in-flight turn may be ahead.";
  const summary = view.render(context);
  for (const text of ["LAST REPORTED INPUT", "95.2K", "20.0%", "CAPTURED TEXT · ESTIMATED", "~78.4K tokens"]) {
    assert.ok(hasText(summary, text), text);
  }
  assert.equal(hasText(summary, "fixture-model"), false);
  assert.equal(hasText(summary, routine), false);

  const reveal = find(summary, (node) => node.calls.id?.[0] === "context-about");
  assert.ok(reveal.nodes.includes("Count details"));
  reveal.calls.on_click[0](null, context);
  const details = find(view.render(context), (node) => node.calls.id?.[0] === "context-notes");
  assert.ok(hasText(details, "Model · fixture-model"));
  assert.ok(hasText(details, `Context window · ${(475000).toLocaleString()} tokens`));
  assert.ok(hasText(details, routine));
});

test("Context leaves missing usage, unknown window, and partial transcript warnings in the collapsed view", async () => {
  const { default: Inspector } = await loadMod("vectron-context", "main.js", { herdr: contextHost });
  const view = new Inspector();
  view.dataFlash = { layer: noop };
  view.replayCutoff = null;
  view.data = { partial_history: true, events: [] };
  const hasText = (tree, text) => Boolean(find(tree, (node) => node.nodes.includes(text)));

  assert.ok(hasText(view.gauge({ input: 95000, window: 475000 }), "Showing a partial transcript."));
  assert.ok(hasText(view.gauge(null), "No usage sample was found within the read limit."));
  assert.ok(hasText(view.gauge({ input: 200, window: 1000, before_retained_history: true }),
    "Last recorded usage predates the retained history."));

  view.data = { events: [{ id: "1" }], recorded_events: 6000 };
  const grok = view.gauge({ input: 105900, kind: "context", label: "CONTEXT ESTIMATE" });
  assert.ok(hasText(grok, "CONTEXT ESTIMATE"));
  assert.ok(hasText(grok, "Window size not recorded"));
  assert.ok(hasText(grok, "Showing a partial transcript."));
  const olderGrok = view.gauge({ input: 105900, kind: "context", before_retained_history: true });
  assert.ok(hasText(olderGrok, "Window size not recorded"));
  assert.ok(hasText(olderGrok, "Last recorded usage predates the retained history."));
  view.replayCutoff = 0;
  assert.ok(hasText(view.gauge(null), "No usage sample is available at this replay point."));
});

test("Context flashes only the newly added fraction and leaves replay static", async () => {
  const { default: Inspector } = await loadMod("vectron-context", "main.js", {
    herdr: contextHost,
  });
  const view = new Inspector();
  const cx = { spawn: noop, timer: { every: noop } };
  view.init({}, cx);
  const initial = {
    reported: { input: 20, window: 100 },
    events: [
      { id: 1, segment: 0, category: "user", tokens: 4 },
      { id: 2, segment: 0, category: "files", tokens: 5 },
    ],
  };
  const changed = {
    reported: { input: 25, window: 100 },
    events: [...initial.events, { id: 3, segment: 0, category: "files", tokens: 7 }],
  };
  view.flashUpdatedCounts(cx, initial, changed);

  const flash = (tree, key) =>
    find(tree, (node) => node.calls.id?.[0].startsWith(`vector-flash-${key}-`));
  const totals = view.contextEvents.capture(changed, null, false).totals;
  const breakdown = view.breakdown(totals);
  assert.ok(flash(view.gauge(changed.reported), "reported"));
  assert.equal(flash(breakdown, "user"), undefined);
  assert.ok(Math.abs(parseFloat(flash(breakdown, "files").calls.left?.[0]) - 100 * 5 / 12) < 0.01);
  view.replayCutoff = 2;
  assert.equal(flash(view.breakdown(totals), "files"), undefined);
});

test("Files discards a stale directory listing when the focused workspace changes", async () => {
  let folder = "/old";
  const lists = new Map();
  const herdr = {
    focused: () => ({ pane: "pane", cwd: folder }),
    panes: () => [{ pane: "pane", cwd: folder }],
    spaces: () => [{ active: true, machine: "test-machine" }],
    exec: (command, args) =>
      command === "sh"
        ? new Promise((resolve) => lists.set(args.at(-1), resolve))
        : Promise.resolve({ code: 1 }),
    readTextFile: noop,
    watchFolder: noop,
    theme: noop,
    settings: noop,
    window: noop,
    shared: noop,
    setShared: noop,
    nextCommand: noop,
    props: noop,
  };
  const { default: Files } = await loadMod("vectron-files", "main.js", {
    herdr,
  });
  const timeline = tasks();
  const view = new Files();
  view.refresh(timeline.context);
  folder = "/new";
  view.refresh(timeline.context);

  lists.get("/new")({ code: 0, stdout: "f\0new file.js\0" });
  lists.get("/old")({ code: 0, stdout: "f\0outdated.js\0" });
  await timeline.flush();
  assert.equal(view.root, "/new");
  assert.equal(view.entries.get("")[0].name, "new file.js");
  assert.equal(view.loading, false);
});

test("Changes stages resolved paths after confirmation and rechecks the conflict list", async () => {
  let unmerged = "100644 first 1\tfile a\0";
  const writes = [];
  const { default: Changes } = await loadMod("vectron-changes", "main.js", {
    herdr: {
      exec: async (_program, args) => {
        if (args.includes("--unmerged")) return { code: 0, stdout: unmerged };
        if (args.includes("rev-parse")) return { code: 0, stdout: "HEAD\n" };
        if (args.includes("symbolic-ref")) return { code: 0, stdout: "main\n" };
        writes.push(Array.from(args));
        return { code: 0 };
      },
      focused: () => ({ pane: null, cwd: "/repo" }),
      spaces: () => [],
      panes: () => [],
      readTextFile: noop, watchFolder: noop, theme: noop, settings: noop, props: noop,
      run: noop, shared: noop, setShared: noop, nextCommand: noop, openOverlay: noop,
      closeOverlay: noop, home: noop, notify: noop, knownAgents: noop, updates: noop,
    },
    "gpui-kit": { PathBuilder: noop },
    "gpui-base": { v_virtual_list: noop, TextView: noop },
  });
  const queue = tasks();
  const view = new Changes();
  view.root = "/repo";
  view.context = JSON.stringify({ cwd: "/repo", on: null });
  view.message = "Finish merge";
  view.input = { set_value: noop };
  view.refresh = noop;

  view.commit(queue.context);
  await queue.flush();
  assert.ok(view.commitReview);
  assert.deepEqual(writes, []);

  unmerged += "100644 second 2\tfile b\0";
  view.commit(queue.context, view.commitReview);
  await queue.flush();
  assert.ok(view.commitReview);
  assert.deepEqual(writes, []);

  view.commit(queue.context, view.commitReview);
  await queue.flush();
  assert.deepEqual(writes, [["add", "-A"], ["commit", "-m", "Finish merge"]]);
  assert.equal(view.commitReview, null);
});

test("AI usage normalizes provider data and gives unsupported agents a label without an API call", async () => {
  const requests = [];
  const { sourcesFor, fetchUsage } = await loadMod(
    "vectron-ai-usage",
    "providers.js",
    {
      herdr: {
        home: () => "/fixture", appHome: () => "/app", exec: async () => ({ code: 0, stdout: "null" }),
        shared: () => ({ codex: true }),
        readTextFile: async (path) =>
          path === "/fixture/.codex/auth.json"
            ? JSON.stringify({ tokens: { access_token: "fake-token" } })
            : null,
        settings: () => ({}),
      },
    },
    {
      fetch: async (url) => {
        requests.push(url);
        return {
          ok: true,
          json: async () => ({
            rate_limit: {
              primary_window: {
                used_percent: 14.6,
                limit_window_seconds: 18000,
                reset_at: 100,
              },
            },
          }),
        };
      },
    },
  );
  const [grok] = await sourcesFor({
    program: { key: "grok", name: "Grok Build" },
  });
  assert.equal(grok.note, "no usage API");
  assert.equal(requests.length, 0);

  const [codex] = await sourcesFor({
    program: { key: "codex", name: "Codex" },
  });
  const { windows: [window] } = await fetchUsage(codex);
  assert.equal(window.used, 15);
  assert.equal(window.short, "5h");
  assert.equal(requests.length, 1);
});

test("AI usage pauses automatic polling while idle and resumes when an agent is visible", async () => {
  const state = new Map([["vectron-ai-usage.online", { codex: true }]]);
  let tab = "agent";
  let requests = 0;
  const herdr = {
    focused: () => ({ tab }),
    panes: () => [
      {
        tab: "agent",
        terminal: "t1",
        focused: true,
        program: { agent: true, key: "codex", name: "Codex" },
      },
    ],
    agents: () => [],
    shared: (key) => state.get(key),
    setShared: (key, value) => state.set(key, value),
    home: () => "/fixture", appHome: () => "/app",
    readTextFile: async () => JSON.stringify({ tokens: { access_token: "fixture-token" } }),
    props: noop, exec: noop, openOverlay: noop, settings: noop, theme: noop,
  };
  const { default: AiUsage } = await loadMod("vectron-ai-usage", "main.js", { herdr }, {
    fetch: async () => {
      requests += 1;
      return { ok: true, json: async () => ({}) };
    },
  });
  const queue = tasks();
  let tick;
  queue.context.timer.every = (_interval, callback) => {
    tick = callback;
  };
  const view = new AiUsage();
  view.init({}, queue.context);
  view.sync(queue.context);
  await queue.flush();
  assert.equal(requests, 1);

  tab = "shell";
  view.sync(queue.context);
  state.get("vectron-ai-usage.codex").checked = "1970-01-01T00:00:00Z";
  tick(queue.context);
  await queue.flush();
  assert.equal(requests, 1);

  tab = "agent";
  view.sync(queue.context);
  await queue.flush();
  assert.equal(requests, 2);
});

test("the Vectron usage meter uses vector styling and flashes only on live changes", async () => {
  const source = { id: "codex", provider: "codex", icon: "codex.png", agent: "Codex", label: "codex" };
  const t = { ...colorTheme, working: "#72dac0", dim: "#8499b3", blocked: "#ff5775" };
  const state = { list: [source], idle: false };
  const usage = { fetched: new Date().toISOString(), windows: [{ short: "7d", used: 25 }] };
  const { default: AiUsage } = await loadMod("vectron-ai-usage", "main.js", {
    herdr: {
      agents: noop, exec: noop, focused: noop, home: noop, appHome: noop, panes: noop, readTextFile: noop,
      shared: (key) => key.endsWith(".shown") ? state : usage,
      props: () => ({ compact: true }), setShared: noop, openOverlay: noop, settings: noop, theme: () => t,
    },
  });
  const flashes = [];
  const cx = { notify: noop, spawn: (body) => flashes.push(body), timer: { every: noop } };
  const view = new AiUsage();
  view.init({}, cx);
  view.narrow = false;
  const gauge = () => view.compact(cx);
  const fill = (tree, width) => find(tree, (el) => el.calls.w?.[0] === width);
  const first = gauge();
  assert.equal(find(first, (el) => el.kind === "svg").args[0], "mods/vectron-icons/codex.svg");
  assert.equal(fill(first, "25%").calls.bg[0], t.working);
  assert.equal(flashes.length, 0);

  usage.windows[0].used = 82;
  const updated = gauge();
  assert.equal(fill(updated, "82%").calls.bg[0], t.accent);
  assert.ok(find(updated, (el) => el.calls.id?.[0]?.startsWith("vector-flash-usage-codex-7d")));
  gauge();
  assert.equal(flashes.length, 1);

  state.idle = true;
  assert.equal(fill(gauge(), "82%").calls.bg[0], t.dim);
  state.idle = false;
  gauge();
  assert.equal(flashes.length, 1);
});
