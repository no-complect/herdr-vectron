"""Read recent local Codex quota observations. Emit only timestamps and numeric limits."""
import datetime
import json
import math
from pathlib import Path

MAX_FILES = 24
TAIL_BYTES = 512 * 1024


def sample(root):
    # Only conventional session files, without following symlinked session paths.
    if not root.is_dir() or root.is_symlink():
        return None
    days = []
    for year in root.iterdir():
        if not year.is_dir() or year.is_symlink() or not year.name.isdigit():
            continue
        for month in year.iterdir():
            if not month.is_dir() or month.is_symlink() or not month.name.isdigit():
                continue
            for day in month.iterdir():
                if day.is_dir() and not day.is_symlink() and day.name.isdigit():
                    days.append(day)
    paths = []
    for day in sorted(days, reverse=True)[:7]:
        for path in day.glob('*.jsonl'):
            try:
                if path.is_file() and not path.is_symlink():
                    paths.append((path.stat().st_mtime, path))
            except OSError:
                continue
    best = None
    for _, path in sorted(paths, reverse=True)[:MAX_FILES]:
        try:
            with path.open('rb') as file:
                size = path.stat().st_size
                file.seek(max(0, size - TAIL_BYTES))
                if size > TAIL_BYTES:
                    file.readline()
                lines = file.read(TAIL_BYTES).splitlines()
            for line in reversed(lines):
                try:
                    row = json.loads(line)
                    payload = row.get('payload') or {}
                    if row.get('type') != 'event_msg' or payload.get('type') != 'token_count':
                        continue
                    limits = payload.get('rate_limits') or {}
                    if limits.get('limit_id') not in (None, 'codex'):
                        continue
                    timestamp = datetime.datetime.fromisoformat(row['timestamp'].replace('Z', '+00:00'))
                    if timestamp.tzinfo is None:
                        continue
                    windows = []
                    for name in ('primary', 'secondary'):
                        window = limits.get(name) or {}
                        values = {key: window.get(key) for key in ('used_percent', 'window_minutes', 'resets_at')}
                        if all(type(x) in (int, float) and math.isfinite(x) for x in values.values()) and 0 <= values['used_percent'] <= 100 and values['window_minutes'] > 0 and values['resets_at'] > 0:
                            windows.append(values)
                    if windows and (best is None or timestamp > best[0]):
                        best = (timestamp, windows)
                    if windows:
                        break
                except (ValueError, TypeError, KeyError, AttributeError, OverflowError):
                    continue
        except OSError:
            continue
    return {'at': best[0].isoformat(), 'windows': best[1]} if best else None


if __name__ == '__main__':
    try:
        print(json.dumps(sample(Path.home() / '.codex' / 'sessions')))
    except OSError:
        print('null')
