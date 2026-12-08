#!/usr/bin/env python3
"""Refresh the compact STALZONE autocomplete index from the official database repository."""
import datetime
import io
import json
import os
import shutil
import tempfile
import urllib.request
import zipfile
from collections import defaultdict
from pathlib import Path

REPOSITORY_ARCHIVE = 'https://codeload.github.com/EXBO-Studio/stalzone-database/zip/refs/heads/main'
OUTPUT = Path(__file__).resolve().parents[1] / 'public' / 'items-index.json'


def main() -> None:
    request = urllib.request.Request(REPOSITORY_ARCHIVE, headers={'User-Agent': 'stalzone-tma-item-index-sync/1.0'})
    temp_name = ''
    try:
        with urllib.request.urlopen(request, timeout=180) as response:
            with tempfile.NamedTemporaryFile(prefix='stalzone-db-', suffix='.zip', delete=False) as temp:
                temp_name = temp.name
                shutil.copyfileobj(response, temp, length=1024 * 1024)
        realms: dict[str, dict[str, dict[str, str]]] = defaultdict(dict)
        with zipfile.ZipFile(temp_name) as archive:
            for file_name in archive.namelist():
                prefix = 'stalzone-database-main/'
                if not file_name.startswith(prefix) or not file_name.endswith('.json'):
                    continue
                parts = file_name[len(prefix):].split('/')
                if len(parts) < 4 or parts[0] not in {'ru', 'global'} or parts[1] != 'items' or '_variants' in parts:
                    continue
                try:
                    raw = json.loads(archive.read(file_name))
                except (UnicodeDecodeError, json.JSONDecodeError):
                    continue
                localized = raw.get('name') or {}
                lines = localized.get('lines', {}) if isinstance(localized, dict) else {}
                if not isinstance(lines, dict):
                    lines = {}
                item_id = str(raw.get('id') or '')
                if not item_id:
                    continue
                realms[parts[0]][item_id] = {
                    'id': item_id,
                    'name': str(lines.get('ru') or lines.get('en') or item_id),
                    'nameEn': str(lines.get('en') or lines.get('ru') or item_id),
                    'color': str(raw.get('color') or 'DEFAULT'),
                    'category': str(raw.get('category') or ''),
                }
        compact = {
            name: sorted(items.values(), key=lambda item: (item['name'].casefold(), item['id']))
            for name, items in realms.items()
        }
        if not compact.get('ru') or not compact.get('global'):
            raise RuntimeError('The official archive did not contain both global and ru item databases.')
        data = {
            'source': 'https://github.com/EXBO-Studio/stalzone-database',
            'generatedAt': datetime.datetime.now(datetime.timezone.utc).isoformat().replace('+00:00', 'Z'),
            'realms': compact,
        }
        OUTPUT.parent.mkdir(parents=True, exist_ok=True)
        temp_output = OUTPUT.with_suffix('.json.tmp')
        temp_output.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        os.replace(temp_output, OUTPUT)
        print(f"Wrote {OUTPUT}: " + ', '.join(f'{realm}={len(items)}' for realm, items in compact.items()))
    finally:
        if temp_name and os.path.exists(temp_name):
            os.unlink(temp_name)


if __name__ == '__main__':
    main()
