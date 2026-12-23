import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, focused, hc, layout, nextCommand, openOverlay, closeOverlay, props, readTextFile, run, setShared, shared, theme, writeTextFile } from "herdr";
import { groups, migrateBindings, nextField, resolveInput } from "./navigation.js";

const MOD = "vectron-navigation";
const ENABLED = `${MOD}.enabled`;
const HINTS = `${MOD}.hints`;
const enabled = () => shared(ENABLED) !== false;
const hints = () => shared(HINTS) !== false;

function stableProps(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return JSON.stringify(value ?? null);
  return JSON.stringify(Object.keys(value).sort().map(key => [key, stableProps(value[key])]));
}

function visibleBlocks(node, blocks = []) {
  if (!node || node.hidden) return blocks;
  if (node.content?.mod) blocks.push(node.content);
  for (const child of node.children ?? []) {
    if (node.type !== "stack" || child.id === node.active) visibleBlocks(child, blocks);
  }
  return blocks;
}

function registry() {
  const blocks = visibleBlocks(layout());
  const entries = Object.entries(shared("keynav.fields") ?? {}).filter(([, field]) =>
    field?.v === 1 && typeof field.mod === "string" && field.mod.startsWith("vectron-") &&
    blocks.some(block => block.mod === field.mod && stableProps(block.props ?? {}) === stableProps(field.props ?? {})));
  return new Map(entries.map(([key, field]) => [field.label, { key, mod: field.mod }]));
}

function keyOf(e) {
  const modifiers = e.modifiers ?? {};
  return [modifiers.control ? "ctrl" : null, modifiers.alt ? "alt" : null,
    modifiers.super ? "super" : null, modifiers.shift && e.key === "tab" ? "shift" : null,
    modifiers.shift && /^[a-z]$/.test(e.key) ? e.key.toUpperCase() : e.key].filter(Boolean).join("-");
}

export default class Navigation extends View {
  init(_props, cx) {
    if (props()?.settings) return;
    this.active = false;
    this.field = "Terminal";
    this.group = null;
    this.handle = cx.focus_handle();
    setShared(ENABLED, enabled());
    // Migrate Vectron's two legacy entry bindings and seed missing navigation-specific claims.
    // Other layouts and any unrelated user-defined key actions are untouched.
    cx.spawn(async () => {
      if (shared("layout") !== "vectron") return;
      const file = `${appHome()}/keys.json`;
      try {
        const raw = await readTextFile(file);
        if (raw == null) return;
        const next = migrateBindings(JSON.parse(raw));
        if (next) await writeTextFile(file, `${JSON.stringify(next, null, 2)}\n`, raw);
      } catch { /* an invalid or concurrently edited file remains the user's */ }
    });
    cx.spawn(async cx => {
      for (;;) {
        const cmd = await nextCommand();
        if (cmd === "on" || cmd === "off") {
          setShared(ENABLED, cmd === "on");
          if (cmd === "off") this.leave(true);
        } else if (cmd === "settings") {
          this.leave(false);
          openOverlay({ mod: MOD, kind: "dialog", width: 480, height: 280, props: { settings: true } });
        } else if (cmd === "toggle" || cmd === "enter") {
          if (!enabled()) {
            const terminal = focused()?.terminal;
            if (terminal) await hc(["keys", terminal, cmd === "toggle" ? "ctrl+space" : "ctrl+["]);
          } else if (this.active && cmd === "toggle") this.leave(true);
          else this.enter();
        } else if (cmd === "type") this.leave(true);
        else if (this.active && cmd.startsWith("key-")) this.input(cmd.slice(4));
        cx.notify();
      }
    });
    cx.timer.every(120, cx => {
      if (!this.active) return;
      const request = shared("keynav.request");
      if (request?.at > (this.requestAt ?? 0)) {
        this.requestAt = request.at;
        if (request.to === "terminal") this.leave(true);
        else if (request.hold) this.handle.focus();
      }
      if (this.active && !this.handle.is_focused()) this.leave(false);
      if (this.active) this.publish();
      cx.notify();
    });
  }

  enter() {
    this.active = true;
    this.group = null;
    this.field = "Terminal";
    this.requestAt = Date.now();
    this.pane = focused()?.pane;
    this.handle.focus();
    this.publish();
  }

  publish() {
    const entry = registry().get(this.field);
    const next = { v: 1, owner: MOD, active: this.active ? entry?.key ?? "terminal" : null, pane: this.pane };
    if (JSON.stringify(shared("keynav")) !== JSON.stringify(next)) setShared("keynav", next);
  }

  leave(focusTerminal) {
    if (!this.active) return;
    this.active = false;
    this.group = null;
    if (shared("keynav")?.owner === MOD) setShared("keynav", { v: 1, active: null, pane: null });
    if (focusTerminal) {
      const pane = focused()?.pane ?? this.pane;
      if (pane) run("pane.focus", { pane });
    }
  }

  close() { this.leave(false); }

  input(key) {
    const result = resolveInput(this.group, key, this.field);
    this.group = result.group;
    const action = result.action;
    if (!action) return;
    const fields = registry();
    if (action.kind === "type") this.leave(true);
    else if (action.kind === "dialog") {
      this.leave(false);
      run("mod.open", { name: action.name });
    } else if (action.kind === "field") {
      if (action.name === "Files" || action.name === "Changes") {
        run("layout.select", { stack: "panel-body", child: action.name.toLowerCase() });
        run("layout.show", { id: "panel" });
      }
      this.field = action.name;
      this.publish();
    } else if (action.kind === "field-step") {
      this.field = nextField(this.field, action.direction, ["Terminal", ...fields.keys()]);
      this.publish();
    } else if (action.kind === "move" && this.field === "Terminal") {
      run("pane.go", { direction: action.direction });
      this.pane = focused()?.pane ?? this.pane;
      this.handle.focus();
      this.publish();
    } else if (action.kind === "move" || action.kind === "field-key") {
      const target = fields.get(this.field);
      if (target) run(`${target.mod}.keynav-${action.direction ?? action.key}`);
    } else if (action.kind === "command") {
      run(action.name, action.args);
      this.handle.focus();
    }
  }

  render(cx) {
    const t = theme();
    if (props()?.settings) return v_flex().size_full().p(16).gap(12).bg(t.chrome).text_color(t.foreground)
      .child(div().font_semibold().child("Vectron Navigation"))
      .child(div().child("Ctrl+Space or Ctrl+[ enters navigation. I returns to typing."))
      .child(div().child("H/J/K/L move. Ctrl+H/J/K/L select fields. S/A/E/G select spaces, agents, files and changes."))
      .child(div().child("T, W and Shift+S open tab, pane and space commands."))
      .child(div().id("navigation-hint-toggle").cursor_pointer().on_click((_e, cx) => { setShared(HINTS, !hints()); cx.notify(); }).child(hints() ? "Hide hints" : "Show hints"))
      .child(div().id("navigation-close").cursor_pointer().on_click(() => closeOverlay(props()?.overlay)).child("Close"));
    const help = this.group ? `${groups[this.group].label}: ${Object.keys(groups[this.group].keys).join(" · ")}` :
      this.active ? `${this.field} · H J K L move · I type · T tabs · W panes · S spaces · ? shortcuts` : "Ctrl+Space navigation";
    return h_flex().id("vectron-navigation").track_focus(this.handle).size_full().items_center().gap(10).px(8)
      .bg(t.chrome).text_color(t.muted).text_size(11)
      .on_key_down((e, cx) => {
        if (!this.active) return;
        this.input(keyOf(e));
        cx.stop_propagation();
        cx.notify();
      })
      .child(div().id("nav-mode").font_semibold().text_color(this.active ? t.accent : t.foreground)
        .cursor_pointer().on_click((_e, cx) => { if (!enabled()) return; this.active ? this.leave(true) : this.enter(); cx.notify(); })
        .child(this.active ? "NAV" : "TYPE"))
      .when(hints() && enabled(), el => el.child(div().flex_1().truncate().child(help)))
      .child(div().id("nav-hints").text_color(t.dim).cursor_pointer().on_click((_e, cx) => { setShared(HINTS, !hints()); cx.notify(); }).child(hints() ? "Hints on" : "Hints off"));
  }
}
