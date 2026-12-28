"""P07.5 gate: P07.1-P07.4 verified with their evidence present and a tested commit; the gate test (a six-month
callback for one person, for nobody else) passing; retrieval scored on the corpus with no leak; the senses family
recorded from the legacy engine; the whole suite green; every P07 planted bug caught; CI passing from a clean checkout.
Exit 0 only when all hold. Run: python -I tools/p07/gate_check.py
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
problems = []
backlog = json.loads((ROOT / 'registers/backlog.json').read_text(encoding='utf8'))
tasks = {t['id']: t for p in backlog['phases'] for t in p['tasks']}
for i in range(1, 5):
    t = tasks[f'P07.{i}']
    if not t['status'].startswith('verified'): problems.append(f'P07.{i}: {t["status"]}')
    if not re.fullmatch(r'[0-9a-f]{40}', t.get('commit') or ''): problems.append(f'P07.{i}: no tested commit')
    if not t.get('evidence'): problems.append(f'P07.{i}: no evidence listed')
    for e in t.get('evidence', []):
        if not (ROOT / e).exists(): problems.append(f'P07.{i}: evidence {e} missing')

ev = ROOT / 'evidence/P07'
read = lambda p: (ev / p).read_text(encoding='utf8') if (ev / p).exists() else ''
tests = read('P07.5-tests.txt')
if not re.search(r'^ℹ fail 0$', tests, re.M) or not re.search(r'^ℹ pass [1-9]', tests, re.M): problems.append('P07.5-tests.txt: missing or failing')
for name in ['P07.5 gate: a six-month callback for Robin, and for nobody else', 'P07.3 private material is excluded before ranking']:
    if not re.search(r'^ok \d+ - ' + re.escape(name), tests, re.M) and not re.search(r'^✔ ' + re.escape(name), tests, re.M): problems.append(f'not passing: {name}')
evalt = read('P07.3-eval.txt')
for mode in ['lexical', 'hybrid']:
    m = re.search(rf'^{mode}: recall ([\d.]+), precision ([\d.]+), .*privacy leaks (\d+), no-match (\d+)/(\d+)$', evalt, re.M)
    if not m: problems.append(f'eval: no {mode} line'); continue
    if float(m.group(1)) < 0.95 or float(m.group(2)) < 0.9 or m.group(3) != '0' or m.group(4) != m.group(5): problems.append(f'eval {mode}: {m.group(0)}')
if re.search(r'privacy leaks [1-9]', evalt): problems.append('eval: a leak in some mode')
legacy = read('P07.2-legacy.txt')
if 'legacy-record: 0 problems' not in legacy or not re.search(r'^senses: \d+ scenarios', legacy, re.M): problems.append('senses: not recorded from the legacy engine without problems')
if not (ROOT / 'fixtures/parity/senses.json').exists(): problems.append('fixtures/parity/senses.json missing')
mut = read('P07.5-mutants.txt')
m = re.search(r'^(\d+)/(\d+) caught', mut, re.M)
if not m or m.group(1) != m.group(2) or 'MISSED' in mut or 'BROKEN' in mut: problems.append('mutants: not all caught')
if not re.search(r'^ci: PASS [0-9a-f]{40}$', read('P07.5-ci.txt'), re.M): problems.append('CI: no PASS line')
print(f'P07 gate: {len(problems)} problems')
for p in problems: print(' -', p)
sys.exit(1 if problems else 0)
