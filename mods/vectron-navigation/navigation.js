// Navigation actions use the public Herdr commands and Vectron panels' field controls.
const command = (name, args) => ({ kind: "command", name, args });
const dialog = name => ({ kind: "dialog", name });
const field = name => ({ kind: "field", name });

export const groups = {
  t: { label: "Tabs", keys: { n: command("tab.new"), x: command("tab.close"), r: command("tab.rename") } },
  w: { label: "Panes", keys: { v: command("pane.split", { direction: "right" }), s: command("pane.split", { direction: "down" }), q: command("pane.close"), z: command("pane.zoom") } },
  S: { label: "Spaces", keys: { n: command("space.new"), r: dialog("vectron-dialogs") } },
};

const shortcuts = {
  s: field("Spaces"), a: field("Agents"), e: field("Files"), g: field("Changes"),
  E: command("vectron-tabs.toggle-files"), G: command("vectron-tabs.toggle-changes"),
  "/": dialog("vectron-dialog-picker"), p: dialog("vectron-dialog-palette"),
  ",": dialog("vectron-settings"), "?": dialog("vectron-keys"), m: dialog("vectron-mod-manager"),
  tab: command("tab.next"), "shift-tab": command("tab.prev"), "ctrl-n": command("tab.new"),
};
const directions = { h: "left", j: "down", k: "up", l: "right", left: "left", down: "down", up: "up", right: "right" };
const fieldDirections = { "ctrl-h": "left", "ctrl-j": "down", "ctrl-k": "up", "ctrl-l": "right" };

export function resolveInput(group, key, fieldName) {
  if (["escape", "ctrl-[", "backspace"].includes(key)) return { group: null, action: null };
  if (group) return { group: null, action: groups[group]?.keys[key] ?? null };
  if (Object.hasOwn(groups, key)) return { group: key, action: null };
  if (key === "i") return { group: null, action: { kind: "type" } };
  if (Object.hasOwn(fieldDirections, key)) return { group: null, action: { kind: "field-step", direction: fieldDirections[key] } };
  if (Object.hasOwn(shortcuts, key)) return { group: null, action: shortcuts[key] };
  if (Object.hasOwn(directions, key)) return { group: null, action: { kind: "move", direction: directions[key] } };
  if (key === "enter") return { group: null, action: { kind: fieldName === "Terminal" ? "type" : "field-key", key: "open" } };
  return { group: null, action: fieldName !== "Terminal" && /^[a-z0-9]$/i.test(key) ? { kind: "field-key", key: `key-${key}` } : null };
}

// Spatial navigation follows Vectron's columns and its side-panel stack.
const regions = { Spaces: [0, 0], Agents: [0, 1], Tabs: [1, 0], Terminal: [1, 1], Files: [2, 1], Changes: [2, 1], Menu: [0, 2] };
export function nextField(current, direction, available) {
  const origin = regions[current] ?? regions.Terminal;
  const axis = direction === "left" || direction === "right" ? 0 : 1;
  const sign = direction === "left" || direction === "up" ? -1 : 1;
  return available.filter(name => regions[name] && (regions[name][axis] - origin[axis]) * sign > 0)
    .sort((a, b) => {
      const distance = name => Math.abs(regions[name][axis] - origin[axis]) + 2 * Math.abs(regions[name][1 - axis] - origin[1 - axis]);
      return distance(a) - distance(b);
    })[0] ?? current;
}

export function migrateBindings(all) {
  const previous = all["layout:vectron"] ?? {};
  const replacements = { "whistle.whistle": "vectron-navigation.toggle", "whistle.enter": "vectron-navigation.enter" };
  const next = Object.fromEntries(Object.entries(previous).map(([key, action]) => [key,
    typeof action === "string" && Object.hasOwn(replacements, action) ? replacements[action] : action]));
  const defaults = { "ctrl-space": "vectron-navigation.type" };
  for (const key of ["ctrl-h", "ctrl-j", "ctrl-k", "ctrl-l", "ctrl-[", "ctrl-n"]) defaults[key] = `vectron-navigation.key-${key}`;
  const existing = all["mod:vectron-navigation"] ?? {};
  const claims = { ...defaults, ...existing };
  if (JSON.stringify(next) === JSON.stringify(previous) && JSON.stringify(claims) === JSON.stringify(existing)) return null;
  return { ...all, "layout:vectron": next, "mod:vectron-navigation": claims };
}
