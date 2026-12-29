"""Offline evidence audit. Run python -I tools/p10/gate_check.py from any directory."""
import csv
import json
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[2]
ev = root / 'evidence/P10'
problems = []


def read(path):
    if not path.is_file() or not path.stat().st_size:
        problems.append(f'empty or missing: {path.name}')
        return ''
    return path.read_text(encoding='utf8')


def require(ok, reason):
    if not ok:
        problems.append(reason)


phases = {p['id']: p for p in json.loads(read(root / 'registers/backlog.json'))['phases']}
tasks = {t['id']: t for p in phases.values() for t in p['tasks']}
ci = read(ev / 'P10.5-ci.txt')
passed = re.search(r'ci: PASS ([a-f0-9]{40})\s*\Z', ci)
commit = passed[1] if passed else ''
require(commit and ci.startswith('ci: ' + commit + ' '), 'clean checkout CI missing or inconsistent')
require(re.search(r'^.+ fail 0$', ci, re.M) and re.search(r'^.+ pass [1-9]\d*$', ci, re.M), 'Node suite')
require(re.search(r'^\s+[1-9]\d* passed \(', ci, re.M), 'browser suite')
for tid in [p + '.5' for p in phases['P10']['dependsOn']] + [f'P10.{i}' for i in range(1, 5)]:
    t = tasks[tid]
    require(t['status'].startswith('verified'), tid + ': ' + t['status'] + ' ' + ' '.join(t['blockers']))
    require(re.fullmatch('[0-9a-f]{40}', t['commit'] or '') and t['evidence'], tid + ': no evidence or commit')
    for path in t['evidence']:
        read(root / path)
    if tid.startswith('P10.'):
        require(t['commit'] == commit, tid + ': different build')

destinations = [line.split('|')[1].split('\u00b7')[0].strip() for line in read(root / 'docs/ux/design/Screens.md').splitlines() if line.startswith('| ')][1:14]
rows = list(csv.DictReader(read(ev / 'destinations.csv').splitlines()))
require(len(rows) == 13 and [r['destination'] for r in rows] == destinations, 'Early-T36: destination list')
later = {'World Studio': 'P12.1', 'Campaign Studio': 'P12.2', 'Assets': 'P13.3'}
for r in rows:
    name, ticket = r['destination'], r['ticket']
    require(ticket in tasks and r['scope'], 'untracked: ' + name)
    if name in later:
        require(ticket == later[name] and name in tasks[ticket]['action'], 'dependency: ' + name)
    else:
        require(ticket.startswith('P10.') and r['suite'] and any(' ok ' in line and r['suite'] in line for line in ci.splitlines()), 'missing browser result: ' + name)

require(any(' ok ' in l and 'INT-14:' in l for l in ci.splitlines()), 'INT-14: rollback')
mut = read(ev / 'P10.5-mutants.txt')
require(mut.startswith('commit ' + commit + ',') and 'MISSED' not in mut and 'BROKEN' not in mut and '4/4 caught' in mut, 'mutant summary')
for letter in 'abcd':
    require(re.search(r'^CAUGHT  p10' + letter + r' .+\n    by: .+', mut, re.M), 'missing detection p10' + letter)

hour = read(ev / 'P10.5-hour.txt')
samples = {s['stage']: s for s in (json.loads(x) for x in re.findall(r'SAMPLE (\{.+\})', hour))}
# A test-only follow-up can reuse the measurement if every runtime file and the exercise match.
import subprocess
measured = hour.splitlines()[0] if hour else ''
unchanged = re.fullmatch('[a-f0-9]{40}', measured) and commit and subprocess.run(
    ['git', 'diff', '--quiet', measured, commit, '--', 'apps/web', 'apps/server/src', 'packages', 'package-lock.json'],
    cwd=root).returncode == 0
require(unchanged and '1 passed' in hour and samples.get('end', {}).get('seconds', 0) >= 3600, '11-T14: full hour')
for stage in ('start', 'minute-30', 'end', 'cleanup'):
    s = samples.get(stage, {})
    require(s.get('heap') and s.get('nodes') and 'medianMs' in s, '11-T14: ' + stage)
if 'cleanup' in samples:
    require(samples['cleanup']['turns'] > 0 and samples['cleanup']['laps'] > 0, '11-T14: activity')

states = list(csv.DictReader(read(ev / 'states.csv').splitlines()))
contract = list(csv.DictReader(read(root / 'docs/ux/reference/UX01-05/contracts/States.csv').splitlines()))
expected = {(r['Component'], k) for r in contract for k in r if k != 'Component'}
require(len(states) == len(expected) and {(r['component'], r['state']) for r in states} == expected, '11-T15: state matrix')
cues = {(r['Component'], k): r[k] for r in contract for k in r if k != 'Component'}
require(all(r['cue'] == cues.get((r['component'], r['state'])) for r in states), '11-T15: state cues differ from the contract')
missing = 0
for r in states:
    require(r['evidence'] and r['result'] in ('observed', 'deferred', 'open', 'inapplicable'), '11-T15: unsupported state row')
    if r['result'] == 'observed':
        require(any(' ok ' in line and r['evidence'] in line for line in ci.splitlines()), '11-T15: ' + r['evidence'])
    elif r['result'] == 'open':
        missing += 1
require(not missing, f'11-T15: {missing} state checks still open')
# Verify the generated browser index against its source, suites, screenshots and state rows.
index = subprocess.run([sys.executable, '-I', str(root / 'tools/p10/gallery.py')], cwd=root, capture_output=True)
require(index.returncode == 0, 'Early-T36: run python -I tools/p10/gallery.py to check the fixture index')
gallery = read(ev / 'gallery.md')
for family in csv.DictReader(read(root / 'docs/ux/reference/UX01-05/contracts/Components.csv').splitlines()):
    require('| ' + family['Family'] + ' |' in gallery, 'Early-T36 gallery: ' + family['Family'])
for path in re.findall(r'!\[.*?\]\((.*?)\)', gallery):
    require((ev / path).is_file(), 'missing gallery image ' + path)
require('incomplete' not in gallery.lower(), 'Early-T36: gallery incomplete')
print(f'P10 gate: {len(problems)} problems')
for problem in problems:
    print(' -', problem)
sys.exit(bool(problems))
