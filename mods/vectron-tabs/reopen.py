# Python holds the hc connect session; a mod's exec calls cannot keep its stdin open.
import copy
import json
import re
from pathlib import Path
import select
import subprocess
import sys
import uuid


def restore_tree(root, terminals, tab):
    node = copy.deepcopy(root)

    def visit(n):
        n["id"] = "p" + uuid.uuid4().hex
        content = n.get("content", {})
        if "terminal" in content:
            content["terminal"] = terminals[content["terminal"]]
        for child in n.get("children", []):
            visit(child)

    visit(node)
    node["id"] = tab
    return node


class Core:
    def __init__(self, on=None):
        self.on = on
        self.process = subprocess.Popen(
            ["hc", "connect"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
        )
        self.seq = 0

    def call(self, method, **params):
        if self.on:
            params["on"] = self.on
        self.seq += 1
        self.process.stdin.write(
            json.dumps({"jsonrpc": "2.0", "id": self.seq, "method": method, "params": params})
            + "\n"
        )
        self.process.stdin.flush()
        if not select.select([self.process.stdout], [], [], 5)[0]:
            raise RuntimeError("hc connect did not reply")
        reply = json.loads(self.process.stdout.readline())
        if "error" in reply:
            raise RuntimeError(json.dumps(reply["error"]))
        return reply["result"]

    def close(self):
        self.process.stdin.close()
        self.process.terminate()
        self.process.wait()


def exact_session(request, home):
    program = request.get("program")
    pid = request.get("pid")
    if type(pid) is not int or pid <= 0 or program not in ("codex", "claude", "pi"):
        return None
    try:
        if program == "claude":
            path = home / ".claude" / "sessions" / f"{pid}.json"
            if not path.is_file() or path.is_symlink():
                return None
            identity = json.loads(path.read_text()).get("sessionId")
            return str(uuid.UUID(identity))
        root = home / (".codex/sessions" if program == "codex" else ".pi/agent/sessions")
        result = subprocess.run(["lsof", "-a", "-p", str(pid), "-Fn"],
                                capture_output=True, text=True, timeout=3)
        if result.returncode:
            return None
        identities = set()
        for line in result.stdout.splitlines():
            if not line.startswith("n/"):
                continue
            path = Path(line[1:]).resolve()
            if path.suffix != ".jsonl" or not path.is_relative_to(root.resolve()):
                continue
            if program == "pi":
                identities.add(str(path))
            else:
                match = re.search(r"([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.jsonl$", path.name, re.I)
                if match:
                    identities.add(str(uuid.UUID(match.group(1))))
        return identities.pop() if len(identities) == 1 else None
    except (OSError, ValueError, TypeError, AttributeError, subprocess.TimeoutExpired):
        return None


def scan(requests=()):
    core = Core()
    try:
        sessions = {}
        for request in requests:
            identity = exact_session(request, Path.home())
            if identity:
                sessions[request["address"]] = {"program": request["program"], "pid": request["pid"], "session": identity}
        return {"document": core.call("doc.get", name="herdr-app")["value"], "sessions": sessions}
    finally:
        core.close()


def app(command, **args):
    result = json.loads(
        subprocess.check_output(["herdr-app", "do", command, json.dumps(args)], text=True)
    )
    if "error" in result:
        raise RuntimeError(result["error"])
    return result


def restore(saved):
    core = Core(saved.get("machine"))
    created = None
    try:
        doc = core.call("doc.get", name="herdr-app")["value"]
        space = next((s for s in doc["spaces"] if s["id"] == saved["space"].split("/")[-1]), None)
        first, *rest = saved["panes"]
        args = {
            k: v
            for k, v in {
                "name": saved.get("name"),
                "folder": first.get("cwd"),
                "argv": first.get("argv"),
            }.items()
            if v is not None
        }
        if space:
            created = app("tab.new", space=space["id"], **args)
        else:
            created = app(
                "space.new",
                name=saved.get("spaceName") or "",
                machine=saved.get("machine"),
                tab=saved.get("name"),
                folder=first.get("cwd"),
                argv=first.get("argv"),
            )
        terminals = {first["terminal"]: created["terminal"].split("/")[-1]}
        for pane in rest:
            # Target our own pane explicitly; a person's focus may change during startup.
            # A fixed shell script passes the directory and agent arguments as positional data.
            # Nothing from a saved command string is interpreted as shell source.
            script = 'cd "$1" || exit; shift; if [ "$#" -gt 0 ]; then exec "$@"; else exec "${SHELL:-/bin/sh}"; fi'
            result = app("pane.split", pane=created.get("pane") or created["tab"], direction="right",
                         argv=["sh", "-c", script, "vectron-reopen", pane.get("cwd") or ".", *(pane.get("argv") or [])])
            terminals[pane["terminal"]] = result["terminal"].split("/")[-1]
        for _ in range(5):
            current = core.call("doc.get", name="herdr-app")
            space = next(
                s for s in current["value"]["spaces"] if s["id"] == created["space"].split("/")[-1]
            )
            tab = next(t for t in space["tabs"] if t["id"] == created["tab"].split("/")[-1])
            if saved.get("root"):
                tab["root"] = restore_tree(saved["root"], terminals, tab["id"])
            space["tabs"].remove(tab)
            space["tabs"].insert(max(0, saved.get("index", len(space["tabs"]) + 1) - 1), tab)
            try:
                core.call(
                    "doc.set", name="herdr-app", value=current["value"], version=current["version"]
                )
                return created
            except RuntimeError as e:
                if "conflict" not in str(e):
                    raise
        raise RuntimeError("The tab layout kept changing; could not restore its tree")
    except Exception:
        if created:
            app("tab.close", id=created["tab"])
        raise
    finally:
        core.close()


if __name__ == "__main__":
    print(json.dumps(scan(json.loads(sys.argv[2]) if len(sys.argv) > 2 else []) if sys.argv[1] == "scan" else restore(json.loads(sys.argv[2]))))
