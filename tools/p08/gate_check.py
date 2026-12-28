"""P08.5 gate: P08.1-P08.4 verified with their evidence present and a tested commit; each of the fourteen
responsibilities in docs/AI-ORCHESTRATION.md with its input, output, failure and evaluation case passing; the test that
shows each ticket's criterion passing; no P06 follow-up left to P08; the whole suite green; every P08 planted bug
caught; CI passing from a clean checkout. Exit 0 only when all hold. Run: python -I tools/p08/gate_check.py
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
problems = []
backlog = json.loads((ROOT / 'registers/backlog.json').read_text(encoding='utf8'))
tasks = {t['id']: t for p in backlog['phases'] for t in p['tasks']}
for i in range(1, 5):
    t = tasks[f'P08.{i}']
    if not t['status'].startswith('verified'): problems.append(f'P08.{i}: {t["status"]}')
    if not re.fullmatch(r'[0-9a-f]{40}', t.get('commit') or ''): problems.append(f'P08.{i}: no tested commit')
    if not t.get('evidence'): problems.append(f'P08.{i}: no evidence listed')
    for e in t.get('evidence', []):
        if not (ROOT / e).exists(): problems.append(f'P08.{i}: evidence {e} missing')

ev = ROOT / 'evidence/P08'
read = lambda p: (ev / p).read_text(encoding='utf8') if (ev / p).exists() else ''
tests = read('P08.5-tests.txt')
if not re.search(r'^ℹ fail 0$', tests, re.M) or not re.search(r'^ℹ pass [1-9]', tests, re.M): problems.append('P08.5-tests.txt: missing or failing')
passing = lambda name: re.search(r'^✔ ' + re.escape(name) + r' \([\d.]+ms\)$', tests, re.M)

spec = (ROOT / 'docs/AI-ORCHESTRATION.md').read_text(encoding='utf8').split('\n')
start = next(i for i, l in enumerate(spec) if l.startswith('| Responsibility |'))
names = []
for l in spec[start + 2:]:
    if not l.startswith('|'): break
    names.append(l.split('|')[1].strip())
if len(names) != 14: problems.append(f'{len(names)} responsibilities in the specification, not 14')
for n in names:
    for part in ('input', 'output', 'failure', 'evaluation'):
        if not passing(f'P08.5 {n}: {part}'): problems.append(f'not passing: {n}, {part}')
for name in [
    'P08.1 every adapter gives the same receipt for the same answer: stream, usage and ending',
    "LLM-105, LLM-109, LLM-206, LLM-307: the newest message goes out whole, last, as the player's own, however long the talk",
    'LLM-501, ST-303, ST-404: what was read from words since changed touches neither the story nor Review',
    'LLM-303, LLM-304: results that come back out of order are each planned on the story as it is then; none is lost or written twice',
]:
    if not passing(name): problems.append(f'not passing: {name}')

for l in (ROOT / 'evidence/P06/follow-ups.md').read_text(encoding='utf8').split('\n'):
    c = [x.strip() for x in l.strip().strip('|').split(' | ')]
    if len(c) == 4 and 'P08' in c[2] and re.match(r'(open|$)', c[3]): problems.append(f'follow-up still open: {c[0][:80]}')

mut = read('P08.5-mutants.txt')
runs = re.findall(r'^(\d+)/(\d+) caught', mut, re.M)
if sum(int(b) for _, b in runs) < 16 or any(a != b for a, b in runs) or 'MISSED' in mut or 'BROKEN' in mut: problems.append('mutants: not all caught')
if not re.search(r'^ci: PASS [0-9a-f]{40}$', read('P08.5-ci.txt'), re.M): problems.append('CI: no PASS line')
print(f'P08 gate: {len(problems)} problems')
for p in problems: print(' -', p)
sys.exit(1 if problems else 0)
