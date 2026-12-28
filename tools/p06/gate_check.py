"""P06.5 gate: P06.1-P06.4 verified with their evidence present and a tested commit; every registered legacy operation
family has its scenarios and a differential fixture, and the recordings are still what the pinned engine does; every
legacy operation parity-verified and every follow-up owned (tools/p06/register.py); the whole suite green; every planted
bug caught; CI passing from a clean checkout. Exit 0 only when all hold. Run: python -I tools/p06/gate_check.py
"""
import json, re, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
problems = []
backlog = json.loads((ROOT / 'registers/backlog.json').read_text(encoding='utf8'))
tasks = {t['id']: t for p in backlog['phases'] for t in p['tasks']}
for i in range(1, 5):
    t = tasks[f'P06.{i}']
    if not t['status'].startswith('verified'): problems.append(f'P06.{i}: {t["status"]}')
    if not re.fullmatch(r'[0-9a-f]{40}', t.get('commit') or ''): problems.append(f'P06.{i}: no tested commit')
    if not t.get('evidence'): problems.append(f'P06.{i}: no evidence listed')
    for e in t.get('evidence', []):
        if not (ROOT / e).exists(): problems.append(f'P06.{i}: evidence {e} missing')

# Every family the register names has its scenarios and a recording of the legacy engine.
reg = (ROOT / 'tools/p06/register.py').read_text(encoding='utf8')
families = set(re.findall(r"^    '[^']+': \('[^']+', '[^']+', '(?:yes|no)', '([^']+)'\),", reg, re.M))
for f in sorted(families):
    if not (ROOT / f'parity/{f}.json').exists(): problems.append(f'family {f}: no scenarios (parity/{f}.json)')
    if not (ROOT / f'fixtures/parity/{f}.json').exists(): problems.append(f'family {f}: no legacy recording (fixtures/parity/{f}.json)')
# P06's own families: a family a later phase adds names its bundle (P07) and is checked by that phase's gate.
scenarios = {p.stem for p in (ROOT / 'parity').glob('*.json') if 'bundle' not in json.loads(p.read_text(encoding='utf-8'))}
for f in sorted(scenarios - {p.stem for p in (ROOT / 'fixtures/parity').glob('*.json')}): problems.append(f'parity/{f}.json: never recorded')

r = subprocess.run([sys.executable, '-I', str(ROOT / 'tools/p06/register.py')], capture_output=True, text=True, encoding='utf8')
m = re.search(r'register: 0 problems; (\d+) of (\d+) legacy operations parity-verified', r.stdout)
if r.returncode or not m or m.group(1) != m.group(2): problems.append('register: ' + (r.stdout.strip().splitlines() or ['no output'])[-1])

ev = ROOT / 'evidence/P06'
read = lambda p: (ev / p).read_text(encoding='utf8') if (ev / p).exists() else ''
legacy = read('P06.5-legacy.txt')
recorded = set(re.findall(r'^([a-z]+): \d+ scenarios', legacy, re.M))
if 'legacy-record: 0 problems' not in legacy or recorded != scenarios: problems.append(f'legacy recordings: checked {len(recorded)} of {len(scenarios)} families, or with problems')
tests = read('P06.5-tests.txt')
if not re.search(r'^ℹ fail 0$', tests, re.M) or not re.search(r'^ℹ pass [1-9]', tests, re.M): problems.append('P06.5-tests.txt: missing or failing')
mut = read('P06.5-mutants-all.txt')
m = re.search(r'^(\d+)/(\d+) caught$', mut, re.M)
if not m or m.group(1) != m.group(2) or 'MISSED' in mut or 'BROKEN' in mut: problems.append('mutants: not all caught')
if not re.search(r'^ci: PASS [0-9a-f]{40}$', read('P06.5-ci.txt'), re.M): problems.append('CI: no PASS line')
print(f'P06 gate: {len(problems)} problems')
for p in problems: print(' -', p)
sys.exit(1 if problems else 0)
