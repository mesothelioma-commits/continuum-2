"""P09.5 gate: P09.1-P09.4 verified with their evidence present and a tested commit; the tests that show each ticket's
criterion and the phase's own passing; the legacy world findings passing; no follow-up left to P09; the measurements
saved and the target at 10,000 residents met; the whole suite green; every P09 planted bug caught; CI passing from a
clean checkout. Exit 0 only when all hold. Run: python -I tools/p09/gate_check.py
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
problems = []
backlog = json.loads((ROOT / 'registers/backlog.json').read_text(encoding='utf8'))
tasks = {t['id']: t for p in backlog['phases'] for t in p['tasks']}
for i in range(1, 5):
    t = tasks[f'P09.{i}']
    if not t['status'].startswith('verified'): problems.append(f'P09.{i}: {t["status"]}')
    if not re.fullmatch(r'[0-9a-f]{40}', t.get('commit') or ''): problems.append(f'P09.{i}: no tested commit')
    if not t.get('evidence'): problems.append(f'P09.{i}: no evidence listed')
    for e in t.get('evidence', []):
        if not (ROOT / e).exists(): problems.append(f'P09.{i}: evidence {e} missing')

ev = ROOT / 'evidence/P09'
read = lambda p: (ev / p).read_text(encoding='utf8') if (ev / p).exists() else ''
tests = read('P09.5-tests.txt')
if not re.search(r'^ℹ fail 0$', tests, re.M) or not re.search(r'^ℹ pass [1-9]', tests, re.M): problems.append('P09.5-tests.txt: missing or failing')
passing = lambda name: re.search(r'^✔ ' + re.escape(name) + r' \([\d.]+ms\)$', tests, re.M)

for name in [
    'promotion and demotion preserve identity and debts',
    "nobody acts on what they do not know, and why is not told to them",
    'someone asked says yes, or no, or another time, from their own calendar and feelings',
    'P09.3 two stories claim one thing: one holds it, both agree at every revision, and the other is told',
    "P09.4 every module: what its examples leave behind is the same after twelve days, in one jump or in steps",
    'P09.4 a full story: people with lives, money, plans, the city and things coming due are the same after three months',
    'a server that stops in the middle goes on from where the clock stands: no step twice, and the story ends as it would have',
    'P09.5 two campaigns share a public closure while its private cause stays private',
    'P09.5 a plan made, asked, agreed and moved is followed through a restart: nothing is sent, done or paid twice',
    'P09.5 rollback: pause the world, and start it again from its last consistent watermark',
]:
    if not passing(name): problems.append(f'not passing: {name}')

for l in (ROOT / 'evidence/P06/follow-ups.md').read_text(encoding='utf8').split('\n'):
    c = [x.strip() for x in l.strip().strip('|').split(' | ')]
    if len(c) == 4 and 'P09' in c[2] and re.match(r'(open|$)', c[3]): problems.append(f'follow-up still open: {c[0][:80]}')

import csv
for x in csv.DictReader(open(ROOT / 'registers/historical-scenarios.csv', encoding='utf8', newline='')):
    if x['owner'].startswith('P09'):
        if not x['status'].startswith('passing'): problems.append(f"{x['reference']}: {x['status']}")
        if not re.search(r'^✔ [^\n]*' + x['reference'] + r'\b', tests, re.M): problems.append(f"not passing: {x['reference']}")

p95 = lambda l: sorted(l)[-(-len(l) * 95 // 100) - 1]
measured = json.loads(read('P09.4-population.json') or '{"runs": 0, "results": []}')
big = {r['engine']: r for r in measured['results'] if r['n'] == 10000}
if measured['runs'] < 30 or set(big) != {'v1', 'v2'}: problems.append('population: not measured')
elif big['v2']['build'] > 0.7 * big['v1']['build'] or p95(big['v2']['hours']) > 0.7 * p95(big['v1']['hours']): problems.append('population: the target at 10,000 residents is not met')

mut = read('P09.5-mutants.txt')
runs = re.findall(r'^(\d+)/(\d+) caught', mut, re.M)
if sum(int(b) for _, b in runs) < 16 or any(a != b for a, b in runs) or 'MISSED' in mut or 'BROKEN' in mut: problems.append('mutants: not all caught')
if not re.search(r'^ci: PASS [0-9a-f]{40}$', read('P09.5-ci.txt'), re.M): problems.append('CI: no PASS line')
print(f'P09 gate: {len(problems)} problems')
for p in problems: print(' -', p)
sys.exit(1 if problems else 0)
