import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

ENTRY = Path(__file__).resolve().parents[1] / 'vectron-ai-usage' / 'local-quota.py'
SPEC = importlib.util.spec_from_file_location('local_quota', ENTRY)
quota = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(quota)


class LocalQuotaTests(unittest.TestCase):
    def test_only_numeric_quota_metadata_is_emitted(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            day = root / '2026' / '12' / '23'
            day.mkdir(parents=True)
            entry = {'type': 'event_msg', 'timestamp': '2026-12-23T08:00:00Z', 'payload': {
                'type': 'token_count', 'private_text': 'fixture private message',
                'rate_limits': {'primary': {'used_percent': 42, 'window_minutes': 300, 'resets_at': 1800000000, 'account': 'fixture'}}}}
            (day / 'session.jsonl').write_text(json.dumps(entry) + '\n')
            result = quota.sample(root)
            self.assertEqual(result['windows'], [{'used_percent': 42, 'window_minutes': 300, 'resets_at': 1800000000}])
            self.assertEqual(result['at'], '2026-12-23T08:00:00+00:00')
            self.assertNotIn('fixture', json.dumps(result))
