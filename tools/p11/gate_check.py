"""Audit P11 offline evidence and dependencies. Run from any directory with python -I."""
import json
from pathlib import Path
import re
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
ev = root / 'evidence/P11'
problems = []


def check(ok, reason):
    if not ok:
        problems.append(reason)


def read(path):
    if not path.is_file() or not path.stat().st_size:
        problems.append('Missing ' + path.name)
        return ''
    return path.read_text(encoding='utf8')


phases = {p['id']: p for p in json.loads(read(root / 'registers/backlog.json'))['phases']}
phase = phases['P11']
ci = read(ev / 'P11.5-ci.txt')
passed = re.search(r'ci: PASS ([a-f0-9]{40})\s*\Z', ci)
commit = passed[1] if passed else ''
check(commit and ci.startswith('ci: ' + commit + ' '), 'Clean CI does not identify one passing commit')
if commit:
    check(subprocess.run(['git', 'diff', '--quiet', commit, '--', 'apps', 'packages', 'package-lock.json'], cwd=root).returncode == 0,
          'Runtime or tests differ from CI')
check(re.search(r'^.+ fail 0$', ci, re.M) and re.search(r'^.+ pass [1-9]\d*$', ci, re.M), 'Node suite')
check(re.search(r'^\s+[1-9]\d* passed \(', ci, re.M), 'Browser suite')
check(any(' ok ' in line and 'P11.1-4: membership' in line for line in ci.splitlines()), 'Browser party journey')
for title in ['only a seat can revise', 'competing GM locks', 'five separate submissions', 'same frozen item',
              'ordered seats', 'cycles block', 'pending call is unique', 'length-limited alternatives',
              'revoke during generation', 'no private version', 'server restart mid-generation',
              'newer unrelated parties', '50 five-player rounds per world']:
    check(any('P11.' in line and title in line and '\u2714' in line for line in ci.splitlines()), 'Missing check: ' + title)
pilot = re.search(r'P11 pilot (\{.*\})', ci)
check(pilot and json.loads(pilot[1]) == dict(worlds=2, seats=5, rounds=100, awards=100, prompts=100,
                                           playerDeliveries=500, gmDeliveries=100, retries=300), 'Early-T23 audience matrix')
acceptance = read(ev / 'P11.5-acceptance.txt').splitlines()
check(acceptance and acceptance[0] == commit, 'Acceptance build')
for ending in ('length', 'max_tokens', 'max_output_tokens', 'content_filter', 'incomplete', 'stop'):
    check('finish ' + ending + (' approved' if ending == 'stop' else ' held') in acceptance, 'PARTY-602: ' + ending)
check('PASS 51 unique receipts, changed head blocked, rejoined seat isolated' in acceptance, 'Cursor and rejoin isolation')
mutants = read(ev / 'P11.5-mutants.txt')
check(mutants.startswith('commit ' + commit + ',') and '4/4 caught' in mutants and 'MISSED' not in mutants and 'BROKEN' not in mutants, 'Fault run')
for letter in 'abcd':
    check(re.search(r'^CAUGHT  p11' + letter + r' .+\n    by: .*P11\.', mutants, re.M), 'No party test for fault ' + letter)
for ticket in phase['tasks'][:4]:
    check(ticket['status'] == 'verified-offline' and ticket['commit'] == commit and ticket['evidence'], ticket['id'] + ' verification')
    for path in ticket['evidence']:
        read(root / path)
for dep in phase['dependsOn']:
    check(all(t['status'].startswith('verified') for t in phases[dep]['tasks']), dep + ' prerequisite gate is open')
print(f'P11 gate: {len(problems)} problems')
for message in problems:
    print(' -', message)
sys.exit(bool(problems))
