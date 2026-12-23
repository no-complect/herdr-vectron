// Restore only provider identities and explicitly supported arguments from Herdr's terminal model.
// Raw shell commands and arbitrary launch arguments are never replayed.
const programs = { codex: "codex", claude: "claude", "claude-code": "claude", pi: "pi" };
const validSession = (program, value) => {
  if (typeof value !== "string" || value.length > 4096) return false;
  if (program === "pi") return value.startsWith("/") && value.endsWith(".jsonl") && !/[\x00-\x1f]/.test(value);
  return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
};

export function snapshotAgent(pane, terminal, detected) {
  const program = programs[pane?.program?.key] ?? programs[terminal?.program?.key];
  if (!program) return null;
  let session = terminal?.labels?.["agent.session"];
  const argv = Array.isArray(terminal?.argv) ? terminal.argv : [];
  if (!validSession(program, session) && argv[0]?.split(/[\\/]/).pop() === program) {
    const args = argv.slice(1);
    const flag = program === "codex" ? "resume" : program === "claude" ? "--resume" : "--session";
    const at = args.indexOf(flag);
    if (at >= 0) session = args[at + 1];
    else if (program !== "codex") session = args.find(arg => arg.startsWith(`${flag}=`))?.slice(flag.length + 1);
  }
  if (!validSession(program, session) && detected?.pid === terminal?.foreground?.pid && detected?.program === program) session = detected.session;
  return { program, session: validSession(program, session) ? session : null };
}

export function restoreArgv(agent) {
  const program = agent?.program;
  if (!["codex", "claude", "pi"].includes(program)) return undefined;
  if (!validSession(program, agent.session)) return [program];
  const action = program === "codex" ? "resume" : program === "claude" ? "--resume" : "--session";
  return [program, action, agent.session];
}
