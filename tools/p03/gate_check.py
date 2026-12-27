"""P03.5 gate: P03.1-P03.4 verified with their evidence present, the CI run passing at a recorded commit, the
Compose check passing, the browser and server tests all green. Exit 0 only when all hold.
Run: python -I tools/p03/gate_check.py
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
problems = []
backlog = json.loads((ROOT / 'registers/backlog.json').read_text(encoding='utf8'))
tasks = {t['id']: t for p in backlog['phases'] for t in p['tasks']}
for i in range(1, 5):
    t = tasks[f'P03.{i}']
    if not t['status'].startswith('verified'): problems.append(f'P03.{i}: {t["status"]}')
    if not re.fullmatch(r'[0-9a-f]{40}', t.get('commit') or ''): problems.append(f'P03.{i}: no tested commit')
    for e in t.get('evidence', []):
        if not (ROOT / e).exists(): problems.append(f'P03.{i}: evidence {e} missing')
read = lambda p: (ROOT / 'evidence/P03' / p).read_text(encoding='utf8')
if not re.search(r'^ci: PASS [0-9a-f]{40}$', read('P03.5-ci.txt'), re.M): problems.append('CI: no PASS line')
if 'compose check: PASS' not in read('P03.2-compose.txt') or 'FAIL' in read('P03.2-compose.txt'): problems.append('compose check did not pass')
for f in ['P03.3-tests.txt', 'P03.4-server.txt', 'P03.2-tests.txt']:
    if not re.search(r'ℹ fail 0', read(f)): problems.append(f'{f}: failures')
if not re.search(r'^\s*7 passed', read('P03.4-browser.txt'), re.M): problems.append('browser tests: not 7/7')
print(f'P03 gate: {len(problems)} problems')
for p in problems: print(' -', p)
sys.exit(1 if problems else 0)
