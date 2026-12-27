"""P01.5 gate: no unknown lacks a decision ticket and no feature is silently removed.

Checks every P01 register row for a disposition (or decision), an owner and a v2 path; every unresolved, superseded
or retired row for a decision ticket; every retirement or supersession for the owner's acceptance; and the paired
host capture for agreement. Exit 0 only when all hold. Run: python -I tools/p01/gate_check.py
"""
import csv, fnmatch, json, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DISPOSITIONS = {'preserved', 'redesigned', 'superseded', 'retired', 'unresolved'}
problems, pending, counts = [], [], {}


def rows(name):
    with (ROOT / 'registers' / name).open(encoding='utf8', newline='') as f:
        out = list(csv.DictReader(f))
    counts[name] = len(out)
    return out


def need(name, row, key, *cols):
    for c in cols:
        if not (row.get(c) or '').strip():
            problems.append(f'{name} {row[key]}: no {c}')


tickets = rows('decision-tickets.csv')


def ticket_for(path):
    for t in tickets:
        for part in t['rows'].split(';'):
            pat = part.strip().split(' (')[0]
            if pat and (pat == path or fnmatch.fnmatch(path, pat)):
                return t
    return None


for name in ['source-index.csv', 'source-delta.csv']:
    for r in rows(name):
        need(name, r, 'path', 'disposition', 'owner', 'mappedTo')
        d = r['disposition']
        if d not in DISPOSITIONS:
            problems.append(f'{name} {r["path"]}: disposition {d!r}')
        if d in ('unresolved', 'superseded', 'retired'):
            t = ticket_for(r['path'])
            if not t:
                problems.append(f'{name} {r["path"]}: {d} without a decision ticket')
            elif d in ('superseded', 'retired') and t['status'] != 'accepted':
                pending.append(f'{t["id"]} {d}: {r["path"]}')
for r in rows('journeys.csv'):
    need('journeys', r, 'id', 'disposition', 'owner', 'legacySource')
    if r['disposition'] not in DISPOSITIONS: problems.append(f'journeys {r["id"]}: disposition {r["disposition"]!r}')
for r in rows('settings.csv'):
    need('settings', r, 'key', 'disposition', 'owner', 'migration')
for r in rows('operations.csv'):
    need('operations', r, 'legacyOp', 'targetOp', 'module', 'owner', 'modelPermission', 'positiveTest', 'negativeTest', 'replayTest', 'decision')
for r in rows('authorization.csv'):
    need('authorization', r, 'id', 'who', 'can', 'v2Contract', 'owner', 'disposition', 'negativeTest')
for r in rows('packs.csv'):
    need('packs', r, 'id', 'decision', 'owner', 'evidence')
for r in rows('historical-scenarios.csv'):
    need('historical-scenarios', r, 'reference', 'owner', 'v2Test', 'legacyTests')
for r in rows('historical-tests.csv'):
    need('historical-tests', r, 'id', 'owner', 'v2Test')
for r in rows('features.csv'):
    need('features', r, 'id', 'target', 'decision')
    if 'retire' in r['decision'].lower() or 'remove' in r['decision'].lower():
        problems.append(f'features {r["id"]}: removal needs its own decision ticket')
for t in tickets:
    if t['status'] not in ('open', 'awaiting owner', 'accepted', 'declined'):
        problems.append(f'{t["id"]}: status {t["status"]!r}')
    if t['status'] == 'accepted' and not (t['decidedBy'] and t['decidedOn']):
        problems.append(f'{t["id"]}: accepted without who and when')

for t in tickets:
    if t['status'] == 'awaiting owner':
        pending.append(f'{t["id"]} {t["subject"]}')
pending = sorted(set(pending))

paired = json.loads((ROOT / 'evidence/P01/paired/summary.json').read_text(encoding='utf8'))
for p in paired:
    bad = [k for k in ('agree', 'version1Restores', 'version2Restores', 'sameWorldAsWithIds') if k in p and p[k] is not True]
    if bad or p.get('error') or p.get('extErr') or p.get('appErr'):
        problems.append(f'paired {p["fixture"]}: {bad or p}')
states = {p['fixture'] for p in paired}
for s in ['empty', 'duplicate', 'branched', 'group', 'legacy-no-ids']:
    if s not in states: problems.append(f'paired: no {s} capture')

print('rows checked:', counts)
print('decision tickets:', {t['id']: t['status'] for t in tickets})
for p in problems: print('PROBLEM', p)
for p in pending: print('AWAITING OWNER', p)
print('gate:', 'PASS' if not problems and not pending else f'FAIL ({len(problems)} problems, {len(pending)} awaiting the owner)')
sys.exit(0 if not problems and not pending else 1)
