"""Check P13 offline evidence, the prior gates and standalone operation."""
from pathlib import Path
import json
import re
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
ev = root / 'evidence/P13'
problems = []


def check(ok, issue):
    if not ok:
        problems.append(issue)


def read(name):
    path = ev / name
    return path.read_text(encoding='utf8') if path.is_file() else ''


phases = {p['id']: p for p in json.loads((root / 'registers/backlog.json').read_text(encoding='utf8'))['phases']}
phase = phases['P13']
ci = read('P13.5-ci.txt')
result = re.search(r'ci: PASS ([a-f0-9]{40})\s*\Z', ci)
commit = result[1] if result else ''
check(commit and ci.startswith('ci: ' + commit + ' '), 'Clean CI with matching commit')
if commit:
    check(subprocess.run(['git','diff','--quiet',commit,'--','apps','packages','package-lock.json','tools/p05/mutants.py'],cwd=root).returncode == 0, 'Build differs from evidence')
check(re.search(r'^.+ fail 0$', ci, re.M) and re.search(r'^\s+[1-9]\d* passed \(', ci, re.M), 'Node and Chromium suites')
for phrase in ('P13.1 and P13.3 wrong account','P13.2 duplicate tokens','P13.3 private library',
               'P13.3 Early-T15 9.8B', 'P13.3 cancelled and revoked', 'P13.3 injected ComfyUI',
               'P13.3 picture deletion', 'P13.4 public and seat'):
    check(any('\u2714' in line and phrase in line for line in ci.splitlines()), phrase)
for phrase in ('P13.1-2 G10 two native clients', 'P13.3 Assets at phone width'):
    check(any(' ok ' in line and phrase in line for line in ci.splitlines()), phrase)
faults = read('P13.5-mutants.txt')
check(faults.startswith('commit ' + commit + ',') and '4/4 caught' in faults and 'MISSED' not in faults and 'BROKEN' not in faults, 'Planted faults on tested build')
def detected(report, suffix, title):
    block = re.search(r'^CAUGHT  p13' + suffix + r' [^\n]+\n((?:    by: [^\n]+\n?)+)', report, re.M)
    return block is not None and any(line.startswith('    by: ' + title) for line in block[1].splitlines())


expected = {'a': 'P13.2 duplicate tokens', 'b': 'P13.3 private library',
            'c': 'P13.3 cancelled and revoked', 'd': 'P13.4 public and seat'}
for suffix, title in expected.items():
    check(detected(faults, suffix, title), 'Expected P13 detection for ' + suffix)
for ticket in phase['tasks'][:4]:
    check(ticket['status'] == 'verified-offline' and ticket['commit'] == commit and ticket['evidence'] and all((root / n).is_file() for n in ticket['evidence']), ticket['id'] + ' verification')
for dep in phase['dependsOn']:
    check(all(t['status'].startswith('verified') for t in phases[dep]['tasks']), dep + ' prerequisite gate is open')
print(f'P13 gate: {len(problems)} problems')
for problem in problems:
    print(' -', problem)
sys.exit(bool(problems))
