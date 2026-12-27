"""P05.5 gate: P05.1-P05.4 verified with their evidence present and a tested commit; the module, storage, server
and gate tests green; the generated reference in step with the definitions; every planted bug caught; the browser
tests all passing; CI passing from a clean checkout. Exit 0 only when all hold. Run: python -I tools/p05/gate_check.py
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
problems = []
backlog = json.loads((ROOT / 'registers/backlog.json').read_text(encoding='utf8'))
tasks = {t['id']: t for p in backlog['phases'] for t in p['tasks']}
for i in range(1, 5):
    t = tasks[f'P05.{i}']
    if not t['status'].startswith('verified'): problems.append(f'P05.{i}: {t["status"]}')
    if not re.fullmatch(r'[0-9a-f]{40}', t.get('commit') or ''): problems.append(f'P05.{i}: no tested commit')
    if not t.get('evidence'): problems.append(f'P05.{i}: no evidence listed')
    for e in t.get('evidence', []):
        if not (ROOT / e).exists(): problems.append(f'P05.{i}: evidence {e} missing')
ev = ROOT / 'evidence/P05'
read = lambda p: (ev / p).read_text(encoding='utf8') if (ev / p).exists() else ''
for f in ['P05-module-tests.txt', 'P05-server-tests.txt', 'P05-all-tests.txt']:
    text = read(f)
    if not re.search(r'ℹ fail 0', text) or not re.search(r'ℹ pass [1-9]', text): problems.append(f'{f}: missing or failing')
if not re.search(r'✔ P05\.5 gate', read('P05-server-tests.txt')): problems.append('the P05.5 gate test did not pass')
if not re.search(r'^gen-modules: 0 problems$', read('P05-generated.txt'), re.M): problems.append('generated reference: drift')
mut = read('mutants.txt')
m = re.search(r'^(\d+)/(\d+) caught$', mut, re.M)
if not m or m.group(1) != m.group(2) or 'MISSED' in mut or 'BROKEN' in mut: problems.append('mutants: not all caught')
if not re.search(r'^\s*9 passed', read('P05-browser.txt'), re.M): problems.append('browser tests: not 9/9')
if not re.search(r'^ci: PASS [0-9a-f]{40}$', read('P05.5-ci.txt'), re.M): problems.append('CI: no PASS line')
print(f'P05 gate: {len(problems)} problems')
for p in problems: print(' -', p)
sys.exit(1 if problems else 0)
