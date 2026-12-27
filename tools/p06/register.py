"""P06: record in registers/operations.csv which v2 command now does each legacy operation, and how it is proved.

Usage: python -I tools/p06/register.py          check: the register says what this file says (exit 1 if not)
       python -I tools/p06/register.py --write  rewrite the rows this file covers (no rows are added or removed)

A row is marked parity-verified only if the operation's parity family exercises it at least once accepted and at least
once refused in parity/<family>.json, with the legacy outcome recorded in fixtures/parity/<family>.json (the v2 side is
compared step by step, and replayed, by packages/modules/test/parity.test.ts). Deliberate differences are the steps
that carry "differs"; they are listed in the decision column.
"""
import csv, io, json, sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MODEL = {'yes': 'model may propose it (as v1)', 'no': 'never from the model (as v1): player, rules or engine only'}
# legacy op: (module@version, v2 command, model, family)
MAP = {
    'place.add': ('place@1.2.0', 'place.create', 'yes', 'geography'),
    'place.set': ('place@1.2.0', 'place.update', 'yes', 'geography'),
    'place.remove': ('place@1.2.0', 'place.remove', 'no', 'geography'),
    'door.set': ('place@1.2.0', 'place.door', 'yes', 'geography'),
    'map.set': ('place@1.2.0', 'place.map', 'no', 'geography'),
    'scene.set': ('scene@1.0.0', 'scene.set', 'yes', 'spatial'),
    'pos.set': ('posture@1.0.0', 'posture.set', 'yes', 'spatial'),
    'item.add': ('item@2.0.0', 'item.create', 'yes', 'inventory'),
    'item.move': ('item@2.0.0', 'item.move', 'yes', 'inventory'),
    'item.set': ('item@2.0.0', 'item.update', 'yes', 'inventory'),
    'item.lend': ('item@2.0.0', 'item.lend', 'yes', 'inventory'),
    'item.return': ('item@2.0.0', 'item.return', 'yes', 'inventory'),
    'item.split': ('item@2.0.0', 'item.split', 'yes', 'inventory'),
    'item.merge': ('item@2.0.0', 'item.merge', 'yes', 'inventory'),
    'item.remove': ('item@2.0.0', 'item.remove', 'yes', 'inventory'),
    'wear.set': ('clothing@1.0.0', 'clothing.wear', 'yes', 'clothing'),
    'wear.off': ('clothing@1.0.0', 'clothing.strip', 'yes', 'clothing'),
    'outfit.prefer': ('clothing@1.0.0', 'clothing.prefer', 'no', 'clothing'),
    'outfit.config': ('clothing@1.0.0', 'clothing.config', 'no', 'clothing'),
    'outfit.pick': ('clothing@1.0.0', 'clothing.pick', 'no', 'clothing'),
    'outfit.tried': ('clothing@1.0.0', 'clothing.tried', 'no', 'clothing'),
    'outfit.shown': ('clothing@1.0.0', 'clothing.shown', 'yes', 'clothing'),
}
# Behaviour v2 deliberately does differently (also see the "differs" steps): legacy op -> what changed and why.
REDESIGNED = {
    'place.add': 'v2 ids are the engine\'s (no id field); opening hours belong to the business module',
    'place.set': 'opening hours belong to the business module',
    'door.set': 'the place is always named (v1 fell back to the scene\'s)',
    'map.set': 'an unknown street kind is refused, not turned into "street"',
    'scene.set': 'an unknown place is refused, not guessed from similar names or made up; a summary is never read for clothing; a campaign setting the stage says carry: false',
    'pos.set': 'a model placing two people together while one is elsewhere is refused with the reason (v1 moved the player)',
    'item.add': 'a name two things share never picks one; a model naming a thing the story has is told to move it (v1 moved it silently); ids are the engine\'s',
    'item.move': 'a name two things share never picks one (v1 guessed by who was near); a model\'s take from beyond the seat\'s reach is refused at once (v1 held it for Review)',
}

def coverage():
    seen = defaultdict(lambda: {'ok': 0, 'refused': 0, 'differs': []})
    for f in sorted((ROOT / 'parity').glob('*.json')):
        spec = json.loads(f.read_text(encoding='utf-8'))
        rec = json.loads((ROOT / 'fixtures/parity' / f.name).read_text(encoding='utf-8'))
        for sc, rs in zip(spec['scenarios'], rec['recorded']):
            for st, r in zip(sc['steps'], rs['steps']):
                c = seen[(spec['family'], st['legacy']['op'])]
                c['ok' if r['ok'] else 'refused'] += 1
                if 'differs' in st: c['differs'].append(st['differs'])
    return seen

def main():
    path = ROOT / 'registers/operations.csv'
    raw = path.read_bytes().decode('utf-8')
    rows = list(csv.DictReader(io.StringIO(raw)))
    seen = coverage()
    problems = []
    names = {r['legacyOp'] for r in rows}
    for op_, (mod, cmd, model, fam) in MAP.items():
        if op_ not in names: problems.append(f'{op_}: not in the register'); continue
        c = seen.get((fam, op_))
        if not c or not c['ok'] or not c['refused']: problems.append(f'{op_}: parity/{fam}.json needs an accepted and a refused step (has {dict(c) if c else "none"})')
    for r in rows:
        m = MAP.get(r['legacyOp'])
        if not m: continue
        mod, cmd, model, fam = m
        c = seen.get((fam, r['legacyOp']), {'ok': 0, 'refused': 0, 'differs': []})
        r['targetOp'] = f'{mod}:{cmd}'
        r['module'] = mod.split('@')[0]
        r['modelPermission'] = MODEL[model]
        r['status'] = 'parity-verified'
        r['positiveTest'] = f'parity/{fam}.json ({c["ok"]} accepted steps)'
        r['negativeTest'] = f'parity/{fam}.json ({c["refused"]} refused steps)'
        r['replayTest'] = 'packages/modules/test/parity.test.ts (replay of every scenario)'
        r['decision'] = f'redesigned: {REDESIGNED[r["legacyOp"]]}' if r['legacyOp'] in REDESIGNED else 'preserved'
    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=list(rows[0].keys()), lineterminator='\n')
    w.writeheader(); w.writerows(rows)
    if problems:
        print('\n'.join(problems)); print(f'register: {len(problems)} problems'); return 1
    if '--write' in sys.argv:
        if out.getvalue() != raw: path.write_bytes(out.getvalue().encode('utf-8')); print('wrote registers/operations.csv')
    elif out.getvalue() != raw:
        print('registers/operations.csv differs from tools/p06/register.py: run it with --write and review the diff'); print('register: 1 problem'); return 1
    done = sum(1 for r in rows if r['status'] == 'parity-verified')
    print(f'register: 0 problems; {done} of {len(rows)} legacy operations parity-verified')
    return 0

sys.exit(main())
