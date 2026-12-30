"""Check clean-build results and every release obligation. Never close on totals alone."""
import json
from pathlib import Path
import runpy
import subprocess
import sys

here = Path(__file__).resolve().parent
root = here.parents[1]
ev = root / 'evidence/P15'
issues = []


def read(name):
    p = ev/name
    return p.read_text(encoding='utf8') if p.is_file() else ''


def check(ok, title):
    if not ok:
        issues.append(title)


run = subprocess.run([sys.executable,'-I',str(here/'report.py')],capture_output=True,text=True)
if run.returncode:
    issues.append('Parity evidence missing or inconsistent: '+run.stderr.strip())
else:
    data = json.loads(read('manifest.json'))
    build = data['build']
    faults = read('P15.5-mutants.txt')
    caught = runpy.run_path(str(here/'faults.py'))['caught']
    check(caught(faults,build),'Missing tracking fault detection')
    phases = {p['id']:p for p in json.loads((root/'registers/backlog.json').read_bytes())['phases']}
    for ticket in phases['P15']['tasks'][:4]:
        check(ticket['status'].startswith('verified') and ticket['commit']==build and ticket['evidence']
              and all((root/n).is_file() for n in ticket['evidence']),ticket['id']+' verification')
    for dep in phases['P15']['dependsOn']:
        check(all(t['status'].startswith('verified') for t in phases[dep]['tasks']),dep+' prerequisite gate is open')
    for group,counts in data['summary'].items():
        if counts.get('blocked'):
            issues.append(group+' open: '+str(counts['blocked']))
    check(data['release'],'Functional parity has not been established')
print(f'P15 gate: {len(issues)} problems')
for issue in issues:
    print(' -',issue)
sys.exit(bool(issues))
