"""Check P12 offline evidence, the prior gates and a separate author observation."""
from pathlib import Path
import json
import re
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
ev = root / 'evidence/P12'
problems = []


def check(ok, issue):
    if not ok:
        problems.append(issue)


def read(name):
    path = ev / name
    return path.read_text(encoding='utf8') if path.is_file() else ''


phases = {p['id']: p for p in json.loads((root / 'registers/backlog.json').read_text(encoding='utf8'))['phases']}
phase = phases['P12']
ci = read('P12.5-ci.txt')
result = re.search(r'ci: PASS ([a-f0-9]{40})\s*\Z', ci)
commit = result[1] if result else ''
check(commit and ci.startswith('ci: ' + commit + ' '), 'Clean CI with matching commit')
if commit:
    check(subprocess.run(['git','diff','--quiet',commit,'--','apps','packages','package-lock.json','tools/p05/mutants.py'],cwd=root).returncode == 0, 'Build differs from evidence')
check(re.search(r'^.+ fail 0$', ci, re.M) and re.search(r'^\s+[1-9]\d* passed \(', ci, re.M), 'Node and Chromium suites')
for phrase in ('P12.1 standalone world', 'P12.1 no story', 'P12.2 distinct branches', 'P12.3 broken dependency', 'P12.4 Early-T24'):
    check(any('\u2714' in line and phrase in line for line in ci.splitlines()), phrase)
for phrase in ('P12.1 author a world', 'P12.2-4 Early-T24 branching campaign, Early-T30 keyboard room'):
    check(any(' ok ' in line and phrase in line for line in ci.splitlines()), phrase)
faults = read('P12.5-mutants.txt')
check(faults.startswith('commit ' + commit + ',') and '4/4 caught' in faults and 'MISSED' not in faults and 'BROKEN' not in faults, 'Planted faults on tested build')
for suffix in 'abcd':
    check(re.search(r'^CAUGHT  p12' + suffix + r' .+\n    by: .*P12\.', faults, re.M), 'Expected P12 detection for ' + suffix)
for ticket in phase['tasks'][:4]:
    check(ticket['status'].startswith('verified') and ticket['evidence'] and all((root / n).is_file() for n in ticket['evidence']), ticket['id'] + ' verification')
for dep in phase['dependsOn']:
    check(all(t['status'].startswith('verified') for t in phases[dep]['tasks']), dep + ' prerequisite gate is open')
study = read('P12.5-observed.json')
if study:
    record = json.loads(study)
    check(record.get('commit') == commit and all(record.get(k) is True for k in ('nondeveloper','vehicle','optionalObjective','branches','shared','installed')) and record.get('notes'), 'Incomplete author observation')
else:
    problems.append('Nondeveloper authoring and sharing observation outstanding')
print(f'P12 gate: {len(problems)} problems')
for problem in problems:
    print(' -', problem)
sys.exit(bool(problems))
