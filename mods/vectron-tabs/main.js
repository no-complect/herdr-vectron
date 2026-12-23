// auto-tabs: herdr's tab bar (cloned) with wider names; names.js names the tabs.
import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { syncNames } from "./names.js";
import { Flash, flashColor } from "./beam.js";
import { renderPaneHeader } from "./pane.js";
import {
  spaces,
  panes,
  terminals,
  focused,
  props,
  run,
  openOverlay,
  theme,
  shared,
  setShared,
  layout,
  exec,
  readTextFile,
  appHome,
  nextCommand,
  notify,
} from "herdr";
import { snapshotAgent, restoreArgv } from "./reopen.js";
import { announce, isActive, entered, move, keepKeys } from "./keynav.js";
import { programIcon } from "./program-icon.js";
import { FocusTrail } from "./focus-trail.js";
import { splitPane } from "./split-intent.js";
import { activeArrival, arrivalMarker } from "./arrival.js";
import { detectEgm } from "./egm.js";

// The last closed tabs (newest last), kept across restarts for ctrl-alt-shift-t.
const CLOSED = "vectron-tabs.closed";

// Keyboard navigation (keynav.js): while a driver such as whistle selects the strip, it glows
// and h/l move a cursor over the tabs; enter goes to the one under it, x closes it.
const MOD = "vectron-tabs";
const panelZoom = "vectron.panel-zoom";
// How this mod shows its keynav field: the field glows, its cursor item gets an outline.
const glow = (t) => t.foreground + "b3";
const frame = (t) =>
  div().absolute().top(0).left(0).right(0).bottom(0).border_2().border_color(glow(t));
// One step through a list of ids, stopping at the ends.
function step(ids, cur, d) {
  if (!ids.length) return null;
  const i = ids.indexOf(cur);
  return ids[i < 0 ? 0 : Math.max(0, Math.min(ids.length - 1, i + d))];
}

// Tab width: room for an agent icon, the number, the spinner and the close button.
const TAB_W = 100;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class Tabs extends View {
  focusTrail = new FocusTrail();

  init(_props, cx) {
    this.hovered = false;
    if (_props?.pane) return;
    this.changesTabFocus = cx.focus_handle();
    this.flash = new Flash();
    this.panelFlash = new Flash();
    this.pressed = null;
    this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}");
    this.snap = {};
    this.roots = {};
    this.sessions = {};
    cx.spawn(async (cx) => {
      this.source = await readTextFile(`${appHome()}/mods/vectron-tabs/reopen.py`).catch(
        () => null,
      );
      this.refresh(cx);
    });
    // Poll gently for pure resizes; tab, pane and status changes refresh immediately.
    cx.timer.every(10000, (cx) => this.refresh(cx));
    cx.timer.every(60000, (cx) => this.checkEgm(cx, find(layout(), "panel-body")));
    // Each step touches cx, so a reloaded strip's old loop ends instead of eating the key.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "reopen") this.reopen(cx);
        else if (c === "toggle-files") this.togglePanel("files");
        else if (c === "toggle-changes") this.togglePanel("changes");
        else if (c === "zoom-panel" || c === "zoom-egm-or-pane")
          this.togglePanelZoom(c === "zoom-egm-or-pane");
        else if (c === "toggle-context") this.togglePanel("context");
        else if (c === "split-right" || c === "split-down") splitPane(c.slice(6));
        else this.keynav(move(c));
        cx.notify();
      }
    });
  }

  close() {
    this.focusTrail.clear();
  }

  checkEgm(cx, body) {
    if (this.egmChecking || !find(body, "egm")) return;
    this.egmChecking = true;
    cx.spawn(async (cx) => {
      const installed = await detectEgm(exec);
      this.egmChecking = false;
      if (installed === this.egmInstalled) return;
      this.egmInstalled = installed;
      cx.notify();
    });
  }

  track(cx) {
    if (this.reopening) return;
    const ids = new Set(spaces().flatMap((s) => s.tabs.map((t) => t.id)));
    if (this.known) {
      const gone = [...this.known].filter((id) => !ids.has(id) && this.snap[id]?.panes.length);
      if (gone.length)
        setShared(
          CLOSED,
          [...(shared(CLOSED) ?? []), ...gone.map((id) => this.snap[id])].slice(-10),
        );
      for (const id of gone) delete this.snap[id];
    }
    this.known = ids;
    const models = new Map(terminals().map(terminal => [terminal.address, terminal]));
    for (const s of spaces())
      for (const t of s.tabs) {
        const list = panes()
          .filter((p) => p.tab === t.id && p.terminal)
          .map((p) => ({
            terminal: p.terminal.split("/").pop(),
            cwd: p.cwd,
            agent: snapshotAgent(p, models.get(p.terminal), this.sessions[p.terminal]),
          }));
        this.snap[t.id] = {
          space: s.id,
          machine: s.machine,
          spaceName: s.named ? s.name : null,
          name: t.named ? t.name : null,
          index: t.index,
          root: this.roots[t.id],
          panes: list,
        };
      }
    const sig = JSON.stringify([
      spaces().map((s) => s.tabs),
      panes().map((p) => [p.tab, p.terminal, p.cwd, p.program?.key, p.status]),
    ]);
    if (sig === this.sig) return;
    this.sig = sig;
    this.refresh(cx);
  }

  refresh(cx) {
    if (!this.source || this.scanning || this.reopening) return;
    this.scanning = true;
    cx.spawn(async (cx) => {
      try {
        for (const machine of new Set(spaces().map((s) => s.machine))) {
          const models = new Map(terminals().map(terminal => [terminal.address, terminal]));
          const tabs = new Set(spaces().filter(s => s.machine === machine).flatMap(s => s.tabs.map(t => t.id)));
          const requests = [];
          for (const pane of panes().filter(p => tabs.has(p.tab))) {
            const terminal = models.get(pane.terminal);
            const agent = snapshotAgent(pane, terminal, this.sessions[pane.terminal]);
            const pid = terminal?.foreground?.pid;
            if (agent && !agent.session && Number.isSafeInteger(pid) && pid > 0)
              requests.push({ address: pane.terminal, program: agent.program, pid });
          }
          const r = await exec("python3", ["-c", this.source, "scan", JSON.stringify(requests)], { on: machine });
          if (r.code !== 0) continue;
          const { document, sessions = {} } = JSON.parse(r.stdout);
          for (const { address } of requests) {
            if (sessions[address]) this.sessions[address] = sessions[address];
            else delete this.sessions[address];
          }
          for (const s of spaces().filter(s => s.machine === machine))
            for (const t of s.tabs) {
              const saved = document?.spaces?.find(x => x.id === s.id.split("/").pop())
                ?.tabs?.find(x => x.id === t.id.split("/").pop());
              if (saved) this.roots[t.id] = saved.root;
            }
        }
        cx.notify();
      } catch (e) {
        console.log(`Reopen snapshot: ${e}`);
      } finally {
        this.scanning = false;
      }
    });
  }

  reopen(cx) {
    if (this.reopening) return;
    const closed = shared(CLOSED) ?? [],
      last = closed[closed.length - 1];
    if (!last) return notify({ title: "No closed tab to reopen" });
    setShared(CLOSED, closed.slice(0, -1));
    this.reopening = true;
    cx.spawn(async (cx) => {
      try {
        if (!this.source) throw new Error("Reopen helper unavailable");
        const saved = {
          ...last,
          panes: last.panes.map((p, i) => ({
            ...p,
            terminal: p.terminal ?? `old-${i}`,
            argv: restoreArgv(p.agent),
          })),
        };
        const r = await exec("python3", ["-c", this.source, "restore", JSON.stringify(saved)]);
        if (r.code !== 0) throw new Error(r.stderr);
      } catch (e) {
        const [first, ...rest] = last.panes;
        const space = spaces().some((s) => s.id === last.space) ? last.space : undefined;
        run("tab.new", {
          space,
          name: last.name ?? undefined,
          folder: first.cwd ?? undefined,
          argv: restoreArgv(first.agent),
        });
        for (const p of rest)
          run("terminal.open", {
            folder: p.cwd ?? undefined,
            argv: restoreArgv(p.agent),
            place: "right",
          });
        notify({ title: "Reopened with basic pane layout" });
      } finally {
        this.reopening = false;
        cx.notify();
      }
    });
  }

  // Keyboard shortcuts and panel buttons use the same toggle behavior.
  togglePanel(id) {
    if (id === "egm" && !this.egmInstalled) return;
    const root = layout(),
      panel = find(root, "panel"),
      body = find(root, "panel-body");
    if (!panel || !body || !find(body, id)) return;
    const closing = !panel.hidden && body.active === id;
    if (closing) run("layout.hide", { id: "panel" });
    else {
      run("layout.select", { stack: "panel-body", child: id });
      run("layout.show", { id: "panel" });
    }
    if (id === "changes" && !closing) {
      this.changesTabFocus.focus();
    } else if (this.changesTabFocus?.is_focused()) {
      const pane = focused()?.pane;
      if (pane) run("pane.focus", { pane });
    }
  }

  togglePanelZoom(egmOnly = false) {
    const root = layout();
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const active = panel && !panel.hidden ? body?.active : null;
    const canZoom = (active === "egm" && this.egmInstalled) || (!egmOnly && active === "changes");
    if (shared("layout") !== "vectron" || !canZoom) {
      run("pane.zoom");
      return;
    }

    const zoom = shared(panelZoom);
    if (zoom) {
      this.restorePanelZoom(zoom);
      return;
    }
    const main = find(root, "main");
    const tab = spaces().find((space) => space.active)?.tabs.find((tab) => tab.active)?.id;
    if (!main || main.hidden || !tab) return;

    // Keep the existing panel mounted so its selection and scroll survive the resize.
    setShared(panelZoom, { size: panel.size ?? { weight: 1 }, tab, panel: active });
    run("layout.resize", { id: "panel", weight: 1 });
    run("layout.hide", { id: "main" });
  }

  restorePanelZoom({ size }) {
    setShared(panelZoom, null);
    run("layout.resize", { id: "panel", ...size });
    run("layout.show", { id: "main" });
  }

  syncPanelZoom(panel, tab) {
    const zoom = shared(panelZoom);
    if (zoom && shared("layout") === "vectron" && (panel !== zoom.panel || tab !== zoom.tab))
      this.restorePanelZoom(zoom);
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : (body?.active ?? null);
    if (now === "egm" && !enabled.includes(now)) {
      run("layout.hide", { id: "panel" });
      return;
    }
    if (space.id !== this.space) {
      const first = this.space === undefined;
      const stored = this.panels[space.id] ?? null;
      // Let the first check finish before restoring a remembered EGM panel.
      if (stored === "egm" && this.egmInstalled === undefined && find(body, "egm")) return;
      this.space = space.id;
      this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) {
            run("layout.select", { stack: "panel-body", child: want });
            run("layout.show", { id: "panel" });
          } else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    // A remembered panel this space can't show now (Changes outside git) stays remembered.
    if (now === null && this.panels[space.id] && !enabled.includes(this.panels[space.id])) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  // A keynav move while the strip is the active field.
  keynav(m) {
    if (!m || !isActive(this.key)) return;
    const ids =
      spaces()
        .find((s) => s.active)
        ?.tabs.map((c) => c.id) ?? [];
    if (m === "left" || m === "right") this.cursor = step(ids, this.cursor, m === "right" ? 1 : -1);
    else if (m === "open" && this.cursor) {
      run("tab.select", { id: this.cursor });
      keepKeys();
    } else if (m === "key-x" && this.cursor) {
      const id = this.cursor;
      this.cursor = step(ids, id, ids.indexOf(id) === ids.length - 1 ? -1 : 1);
      run("tab.close", { id });
      keepKeys();
    }
  }

  render(cx) {
    if (props()?.pane) return renderPaneHeader(this);
    this.key = announce(MOD, props(), "Tabs");
    // Selected just now: the cursor starts on the tab you're in.
    if (entered(this, this.key))
      this.cursor =
        spaces()
          .find((s) => s.active)
          ?.tabs.find((c) => c.active)?.id ?? null;
    this.keyOn = isActive(this.key);
    this.track(cx);
    syncNames();
    const t = theme();
    const space = spaces().find((p) => p.active);
    const shown = space?.tabs ?? [];
    const stop = (_e, cx) => cx.stop_propagation();
    const f = t.foreground,
      idle = f + "0a",
      hov = f + "14";
    const allPanes = panes(),
      allTerminals = terminals();
    const root = layout();
    const panel = find(root, "panel"),
      body = find(root, "panel-body");
    if (this.egmInstalled === undefined) this.checkEgm(cx, body);
    const activeTab = shown.find((tab) => tab.active)?.id;
    this.focusTrail.update(space?.id, activeTab);
    const activePanel = panel?.hidden ? null : body?.active;
    this.syncPanelZoom(activePanel === "egm" && !this.egmInstalled ? null : activePanel, activeTab);
    const focus = focused();
    const arrival = activeArrival(focus);
    const selection = {
      tab: activeTab,
      terminal: focus?.agent ?? focus?.terminal,
      panel: activePanel,
    };
    const previous = this.vectorSelection;
    this.vectorSelection = selection;
    const tabChanged =
      previous &&
      activeTab &&
      (activeTab !== previous.tab || selection.terminal !== previous.terminal);
    const panelChanged =
      previous && activePanel !== previous.panel && (activePanel || previous.panel);
    if (tabChanged || panelChanged) {
      this.lastFlashColor = flashColor(this.lastFlashColor, t);
      const options = { alreadyRendering: true };
      if (tabChanged)
        this.flash.start(cx, new Map([["tab-" + activeTab, this.lastFlashColor]]), options);
      if (panelChanged)
        this.panelFlash.start(
          cx,
          new Map([["panel-" + panelChanged, this.lastFlashColor]]),
          options,
        );
      if (panelChanged && activePanel === "context") {
        setShared("vectron.context-open", { at: Date.now(), color: this.lastFlashColor });
      }
    }
    const item = (c, i) => {
      const tabPanes = allPanes.filter((p) => p.tab === c.id);
      const lead =
        tabPanes.find((p) => p.program?.agent && p.status === c.status) ??
        tabPanes.find((p) => p.program?.agent) ??
        tabPanes[0];
      const program = lead?.program;
      const terminal = allTerminals.find((p) => p.address === lead?.terminal);
      const report = Object.values(terminal?.records ?? {}).find(
        (r) => r.state === c.status && r.title,
      );
      const liveTitle = terminal?.report?.title || report?.title || lead?.title;
      const title = (liveTitle === program?.name ? lead?.branch || liveTitle : liveTitle || "")
        .replace(/^\[[^\]]*\]\s*[^|]*\|\s*/, "")
        .replace(/^[^\p{L}\p{N}]+/u, "")
        .trim();
      const status = { working: "Working", blocked: "Needs input", done: "Done", idle: "Idle" }[
        c.status
      ];
      // A tab with several agents shows their icons; the person's own tab name wins (names.js records its own names).
      const agentPanes = tabPanes.filter((p) => p.program?.agent);
      const programs = [...new Map(agentPanes.map((p) => [p.program.name, p.program])).values()];
      const multi = agentPanes.length > 1;
      const personNamed =
        c.named &&
        shared("tab-titles.set")?.[c.id] !== c.name &&
        !programs.some((p) => p.name === c.name);
      // The icons already say which agents run here; the label carries what they work on.
      const isProgram = (n) =>
        !n ||
        tabPanes.some((p) => p.program?.name === n || p.terminal === n) ||
        n === "Claude Code";
      const folder = lead?.cwd
        ? /^\/(home\/[^/]+|root)\/?$/.test(lead.cwd)
          ? "~"
          : lead.cwd.split("/").filter(Boolean).pop()
        : "";
      const work =
        [title, folder, lead?.branch].find((n) => !isProgram(n)) ??
        (isProgram(c.name) ? "" : c.name);
      const name = personNamed && !isProgram(c.name) ? c.name : work;
      const detail = multi
        ? agentPanes
            .map(
              (p) =>
                `${p.program.name}: ${{ working: "working", blocked: "needs input", done: "done" }[p.status] ?? "idle"}`,
            )
            .join("\n")
        : [status, c.named && title && title !== c.name ? title : program?.name]
            .filter(Boolean)
            .join(" · ");
      const flashKey = "tab-" + c.id;
      const pulse = this.flash.iconPulse(flashKey, t);
      const trail = c.active ? null : this.focusTrail.layer(c.id, t.ansi6, cx);
      const icons = (multi ? programs.slice(0, 3) : [program])
        .map((p) => programIcon(p, 14, t.muted, pulse))
        .filter(Boolean);
      // Compact: the tab's number only; the name and status are in the tooltip.
      return (
        h_flex()
          .id(`tab-${c.id}`)
          .w(TAB_W)
          .h_full()
          .px(10)
          .gap(7)
          .rounded(0)
          .items_center()
          .flex_none()
          .text_size(12)
          .tooltip(`${i + 1}. ${name || "Tab"}\n${detail}`)
          // The close button shows on the active tab and on the one under the pointer.
          .on_hover((over, cx) => {
            if (over) this.overTab = c.id;
            else if (this.overTab === c.id) this.overTab = null;
            cx.notify();
          })
          // The selected tab: a 2px accent underline, no frame.
          .relative()
          .border_r(1)
          .border_color(t.border)
          .when(c.active, (el) =>
            el.child(div().absolute().left(0).right(0).bottom(0).h(2).bg(t.accent)),
          )
          .when(Boolean(trail), (el) => el.child(trail))
          .child(this.flash.layer(flashKey))
          .when(c.active && arrival?.tab === c.id, (el) =>
            el.child(arrivalMarker(arrival, t, "tab").absolute().top(0).right(2)),
          )
          // The keyboard cursor.
          .when(this.keyOn && this.cursor === c.id, (el) =>
            el.child(
              div().absolute().top(2).left(2).right(2).bottom(2).border_1().border_color(glow(t)),
            ),
          )
          .bg(c.active ? t.background : idle)
          .text_color(c.active ? t.foreground : t.muted)
          .hover((s) => s.bg(c.active ? t.background : hov))
          .on_mouse_down("left", (e, cx) => {
            cx.stop_propagation();
            this.pressed = i;
            if (e.click_count === 2) run("tab.rename", { id: c.id });
          })
          .on_mouse_up("left", () => {
            const from = this.pressed;
            this.pressed = null;
            if (from !== null && from !== i)
              run("tab.move", {
                id: shown[from].id,
                index: space.tabs.findIndex((x) => x.id === c.id) + 1,
              });
            else run("tab.select", { id: c.id });
          })
          .on_mouse_down("right", (_e, cx) => {
            cx.stop_propagation();
            openOverlay({
              mod: "menu",
              kind: "popup",
              width: 200,
              props: { tab: "tab", target: { id: c.id, space: space.id } },
            });
          })
          .when(icons.length > 0, (el) => el.child(h_flex().flex_none().gap(6).children(icons)))
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .child(c.zoomed ? `${i + 1} Z` : String(i + 1)),
          )
          .when(c.status === "working", (el) =>
            el.child(
              svg("mods/workspace-chrome/spinner.svg")
                .size(12)
                .flex_none()
                .text_color(t.working)
                .spin(900),
            ),
          )
          .when(c.status === "blocked" || c.status === "done", (el) =>
            el.child(div().size(6).rounded(0).bg(t[c.status])),
          )
          .when(c.active || this.overTab === c.id, (el) =>
            el.child(
              div()
                .id(`close-${c.id}`)
                .flex_none()
                .p(3)
                .rounded(0)
                .text_color(t.dim)
                .hover((s) => s.bg(hov).text_color(t.foreground))
                .on_mouse_down("left", stop)
                .on_click((_e, cx) => {
                  cx.stop_propagation();
                  run("tab.close", { id: c.id });
                })
                .child(svg("mods/pane/close.svg").size(14)),
            ),
          )
      );
    };
    const enabled =
      panel && body
        ? [...(shared("workspace.panels") ?? ["files", "changes"]), "context", "egm", "graph"]
            .filter((id) => Boolean(find(body, id)))
            .filter((id) => id !== "changes" || space?.branch != null)
            .filter((id) => id !== "egm" || this.egmInstalled)
        : [];
    this.syncPanel(space, panel, body, enabled);
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      // Full-height cells like the tabs, so the strip has one rhythm and no odd gaps.
      return h_flex()
        .id(`panel-${id}`)
        .h_full()
        .px(12)
        .gap(6)
        .flex_none()
        .items_center()
        .rounded(0)
        .border_l(1)
        .border_color(t.border)
        .relative()
        .text_size(12)
        .bg(on ? t.selected : idle)
        .text_color(on ? t.accent : t.muted)
        .when(id === "changes", (el) => el.track_focus(this.changesTabFocus))
        .when(on, (el) => el.child(div().absolute().left(0).right(0).bottom(0).h(2).bg(t.accent)))
        .child(this.panelFlash.layer("panel-" + id))
        .hover((s) => s.bg(on ? t.selected : hov))
        .on_mouse_down("left", stop)
        .on_click(() => this.togglePanel(id))
        .child(svg(icon).size(14))
        .child(label);
    };
    return h_flex()
      .relative()
      .size_full()
      .min_w(0)
      .gap(0)
      .items_center()
      .bg(t.chrome)
      .on_mouse_up("left", () => {
        this.pressed = null;
      })
      .on_scroll_wheel((e) => {
        if (Math.abs(e.delta.y) >= 1) run(e.delta.y > 0 ? "tab.prev" : "tab.next");
      })
      .child(
        h_flex()
          .id("tab-scroll")
          .max_w(shown.length * (TAB_W + 1))
          .flex_shrink(1)
          .min_w(0)
          .h_full()
          .items_center()
          .gap(0)
          .overflow_x_scrollbar()
          .children(shown.map(item)),
      )
      .child(
        div()
          .id("tab-new")
          .h_full()
          .w(36)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(0)
          .border_r(1)
          .border_color(t.border)
          .bg(idle)
          .text_color(t.dim)
          .hover((s) => s.bg(hov).text_color(t.foreground))
          .on_mouse_down("left", stop)
          .on_click(() =>
            openOverlay({
              mod: "vectron-dialogs",
              kind: "popup",
              width: 250,
              height: 530,
              props: { part: "agent-launcher" },
            }),
          )
          .child(svg("mods/vectron-icons/plus.svg").size(14)),
      )
      .child(div().flex_1())
      .child(
        h_flex()
          .h_full()
          .gap(0)
          .items_center()
          .flex_none()
          .when(enabled.includes("files"), (el) =>
            el.child(panelButton("files", "Files", "mods/files/file.svg")),
          )
          .when(enabled.includes("changes"), (el) =>
            el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")),
          )
          .when(enabled.includes("context"), (el) =>
            el.child(panelButton("context", "Context", "mods/vectron-context/context.svg")),
          )
          .when(enabled.includes("egm"), (el) =>
            el.child(panelButton("egm", "EGM", "mods/vectron-egm/egm.svg")),
          )
          .when(enabled.includes("graph"), (el) =>
            el.child(panelButton("graph", "Graph", "mods/vectron-tabs/icons/graph.svg")),
          ),
      )
      .when(this.keyOn, (el) => el.child(frame(t)));
  }
}
