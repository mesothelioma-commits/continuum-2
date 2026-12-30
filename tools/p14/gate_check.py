"""Check P14 offline evidence, the prior gates and matching recovery runs."""
from pathlib import Path
import json
import re
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
ev = root / 'evidence/P14'
problems = []


def check(ok, issue):
    if not ok:
        problems.append(issue)


def read(name):
    path = ev / name
    return path.read_text(encoding='utf8') if path.is_file() else ''


phases = {p['id']: p for p in json.loads((root / 'registers/backlog.json').read_text(encoding='utf8'))['phases']}
phase = phases['P14']
ci = read('P14.5-ci.txt')
result = re.search(r'ci: PASS ([a-f0-9]{40})\s*\Z', ci)
commit = result[1] if result else ''
check(commit and ci.startswith('ci: ' + commit + ' '), 'Clean CI with matching commit')
if commit:
    check(subprocess.run(['git','diff','--quiet',commit,'--','apps','packages','package-lock.json','tools/p05/mutants.py','tools/p14','tools/test/recovery.test.ts'],cwd=root).returncode == 0, 'Build differs from evidence')
check(re.search(r'^.+ fail 0$', ci, re.M) and re.search(r'^\s+[1-9]\d* passed \(', ci, re.M), 'Node and Chromium suites')
for phrase in ('P14.1 UTC daily','P14.2 pictures and isolated','P14.2 the pinned public',
               'P14.3 backup interruptions','P14.3 story export','P14.4 staged restore'):
    check(any('\u2714' in line and phrase in line for line in ci.splitlines()), phrase)
for phrase in ('P13.1-2 G10 two native clients','P14.2 picture restore','9.9B:'):
    check(any(' ok ' in line and phrase in line for line in ci.splitlines()), phrase)
try:
    build, prior, first, second, rollback = read('P14.5-rehearsal.txt').splitlines()
    a, b = (json.loads(s.split(' ',2)[2]) for s in (first, second))
    check(build == commit and prior == 'Previous build 84ef70fcad38bfca8674325b290ad041542374df schema 20 and story format 1 verified', 'Previous version')
    check(first.startswith('Recovery 1 ') and second.startswith('Recovery 2 ') and a == b and
          a['tables'] >= 47 and a['lines'] == 6 and all(re.fullmatch('[0-9a-f]{64}',a[k]) for k in ('story','state','totals')), 'Recovery equality')
    check(rollback == 'PASS old build opened separate rollback, newer play and all totals preserved', 'Rollback')
except (KeyError, IndexError, ValueError, TypeError):
    problems.append('Missing or invalid rehearsal')
faults = read('P14.5-mutants.txt')
check(faults.startswith('commit ' + commit + ',') and '4/4 caught' in faults and 'MISSED' not in faults and 'BROKEN' not in faults, 'Planted faults on tested build')
for suffix in 'abcd':
    check(re.search(r'^CAUGHT  p14' + suffix + r' .+\n    by: .*P14\.', faults, re.M), 'Expected P14 detection for ' + suffix)
for ticket in phase['tasks'][:4]:
    check(ticket['status'] == 'verified-offline' and ticket['commit'] == commit and ticket['evidence'] and all((root / n).is_file() for n in ticket['evidence']), ticket['id'] + ' verification')
for dep in phase['dependsOn']:
    check(all(t['status'].startswith('verified') for t in phases[dep]['tasks']), dep + ' prerequisite gate is open')
print(f'P14 gate: {len(problems)} problems')
for problem in problems:
    print(' -', problem)
sys.exit(bool(problems))
