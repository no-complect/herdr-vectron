import importlib.util
import unittest
from tempfile import TemporaryDirectory
from pathlib import Path
from unittest.mock import patch

ENTRY = Path(__file__).resolve().parents[1] / "vectron-tabs" / "reopen.py"
SPEC = importlib.util.spec_from_file_location("reopen", ENTRY)
reopen = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(reopen)


class TabReopenTests(unittest.TestCase):
    def test_rebuilt_splits_use_new_terminals_without_mutating_saved_geometry(self):
        original = {
            "id": "old-tab",
            "type": "row",
            "children": [
                {"id": "left", "content": {"terminal": "old-left"}, "size": {"weight": 2}},
                {"id": "right", "content": {"terminal": "old-right"}},
            ],
        }
        replacement = reopen.restore_tree(
            original, {"old-left": "new-left", "old-right": "new-right"}, "new-tab"
        )

        self.assertEqual(replacement["id"], "new-tab")
        self.assertEqual(replacement["type"], "row")
        self.assertEqual(replacement["children"][0]["size"], {"weight": 2})
        self.assertEqual(
            [n["content"]["terminal"] for n in replacement["children"]],
            ["new-left", "new-right"],
        )
        self.assertEqual(original["children"][0]["content"]["terminal"], "old-left")
        self.assertNotEqual(replacement["children"][0]["id"], "left")

    def test_geometry_uses_only_the_core_document(self):
        document = {"spaces": [{"id": "fixture"}]}
        with patch.object(reopen, "Core") as core:
            core.return_value.call.return_value = {"value": document}
            result = reopen.scan()
        self.assertEqual(result, {"document": document, "sessions": {}})
        core.return_value.call.assert_called_once_with("doc.get", name="herdr-app")
        core.return_value.close.assert_called_once()

    def test_mac_process_identity_uses_only_an_exact_open_session_path(self):
        identity = "11111111-1111-4111-8111-111111111111"
        with TemporaryDirectory() as directory:
            home = Path(directory)
            session = home / ".codex" / "sessions" / f"rollout-{identity}.jsonl"
            request = {"program": "codex", "pid": 42}
            with patch.object(reopen.subprocess, "run") as call:
                call.return_value.returncode = 0
                call.return_value.stdout = f"p42\nn{session}\nn{home / 'unrelated.jsonl'}\n"
                self.assertEqual(reopen.exact_session(request, home), identity)
                self.assertEqual(call.call_args.args[0], ["lsof", "-a", "-p", "42", "-Fn"])
                call.return_value.stdout += f"n{session.with_name('rollout-22222222-2222-4222-8222-222222222222.jsonl')}\n"
                self.assertIsNone(reopen.exact_session(request, home))
