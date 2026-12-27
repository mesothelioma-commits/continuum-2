"""P04.5 gate: P04.1-P04.4 verified with their evidence present and a tested commit; the history, server and gate
tests green; every planted bug caught; the browser tests all passing; CI passing from a clean checkout.
Exit 0 only when all hold. Run: python -I tools/p04/gate_check.py
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
problems = []
backlog = json.loads((ROOT / 'registers/backlog.json').read_text(encoding='utf8'))
tasks = {t['id']: t for p in backlog['phases'] for t in p['tasks']}
for i in range(1, 5):
    t = tasks[f'P04.{i}']
    if not t['status'].startswith('verified'): problems.append(f'P04.{i}: {t["status"]}')
    if not re.fullmatch(r'[0-9a-f]{40}', t.get('commit') or ''): problems.append(f'P04.{i}: no tested commit')
    if not t.get('evidence'): problems.append(f'P04.{i}: no evidence listed')
    for e in t.get('evidence', []):
        if not (ROOT / e).exists(): problems.append(f'P04.{i}: evidence {e} missing')
ev = ROOT / 'evidence/P04'
read = lambda p: (ev / p).read_text(encoding='utf8') if (ev / p).exists() else ''
for f in ['P04-history-tests.txt', 'P04-server-tests.txt', 'P04-all-tests.txt']:
    text = read(f)
    if not re.search(r'ℹ fail 0', text) or not re.search(r'ℹ pass [1-9]', text): problems.append(f'{f}: missing or failing')
gate = read('P04-server-tests.txt')
if 'P04.5 gate' not in gate or not re.search(r'✔ P04\.5 gate', gate): problems.append('the P04.5 gate test did not pass')
mut = read('mutants.txt')
if 'CAUGHT' not in mut or 'SURVIVED' in mut: problems.append('mutants: not all caught')
if not re.search(r'^\s*8 passed', read('P04-browser.txt'), re.M): problems.append('browser tests: not 8/8')
if not re.search(r'^ci: PASS [0-9a-f]{40}$', read('P04.5-ci.txt'), re.M): problems.append('CI: no PASS line')
print(f'P04 gate: {len(problems)} problems')
for p in problems: print(' -', p)
sys.exit(1 if problems else 0)
