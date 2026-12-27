"""P02.5 gate: decisions recorded and accepted, every P02 task verified with its evidence present, every risk owned
and no owner decision left open, the licence in place, the spikes' results on file. Exit 0 only when all hold.
Run: python -I tools/p02/gate_check.py
"""
import csv, json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
problems = []

for n in range(1, 6):
    f = next((ROOT / 'decisions').glob(f'ADR-000{n}-*.md'), None)
    if not f: problems.append(f'ADR-000{n} missing'); continue
    head = f.read_text(encoding='utf8').split('\n\n')[1]
    if 'Accepted' not in head or 'Proposed' in head: problems.append(f'{f.name}: not accepted')

backlog = json.loads((ROOT / 'registers/backlog.json').read_text(encoding='utf8'))
tasks = {t['id']: t for p in backlog['phases'] for t in p['tasks']}
for i in range(1, 5):
    t = tasks[f'P02.{i}']
    if not t['status'].startswith('verified'): problems.append(f'P02.{i}: {t["status"]}')
    if not re.fullmatch(r'[0-9a-f]{40}', t.get('commit') or ''): problems.append(f'P02.{i}: no tested commit')
    for e in t.get('evidence', []):
        if not (ROOT / e).exists(): problems.append(f'P02.{i}: evidence {e} missing')

with (ROOT / 'registers/risks.csv').open(encoding='utf8', newline='') as fh:
    risks = list(csv.DictReader(fh))
for r in risks:
    if not r['owner'].strip(): problems.append(f'risk {r["id"]}: no owner')
    if r['owner'] == 'owner' and r['releaseBlocking'] == 'yes' and not r['status'].startswith('decided'):
        problems.append(f'risk {r["id"]}: owner decision open')
with (ROOT / 'registers/decision-tickets.csv').open(encoding='utf8', newline='') as fh:
    for t in csv.DictReader(fh):
        if t['status'] == 'open': problems.append(f'{t["id"]}: open')

if 'MIT License' not in (ROOT / 'LICENSE').read_text(encoding='utf8'): problems.append('LICENSE: not MIT')
db = json.loads((ROOT / 'evidence/P02/db-compare.json').read_text(encoding='utf8'))
if not all(s['check']['ok'] for s in db['scenarios'] + db['crashes']) or any(c['acknowledgedButLost'] for c in db['crashes']): problems.append('db-compare: a check failed or a turn was lost')
if not re.search(r'^\s*16 passed', (ROOT / 'evidence/P02/spike-ui.txt').read_text(encoding='utf8'), re.M): problems.append('spike-ui: not 16/16')

print(f'P02 gate: {len(risks)} risks, {sum(r["releaseBlocking"] == "yes" for r in risks)} release-blocking; {len(problems)} problems')
for p in problems: print(' -', p)
sys.exit(1 if problems else 0)
