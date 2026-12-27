"""P01.2: map every legacy operation, pack and setting to a v2 contract with a migration or approval path.

operations.csv: targetOp is '<module>:<legacy op>', the op compatibility map entry (the canonical v2 command name is
chosen when the module is built, P06); modelPermission keeps v1's (legacy allowed or not) as the proposal, to be
confirmed in the module's review; the three test columns name the planned v2 test and the legacy tests that use the
op (by name, from the reference's tests). packs.csv and settings.csv get an owner and a path.

Run: python -I tools/p01/map_operations.py
"""
import csv, re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REF = ROOT.parent / 'continuum-next-reference'
MODULE = {
    'clock': 'time', 'calendar': 'time', 'event': 'time', 'timer': 'time', 'await': 'time',
    'weather': 'environment', 'climate': 'environment', 'light': 'environment',
    'place': 'geography', 'door': 'geography', 'map': 'geography', 'travel': 'vehicles', 'pos': 'spatial', 'scene': 'spatial',
    'char': 'characters', 'person': 'characters', 'npc': 'characters', 'resident': 'society', 'anatomy': 'physiology',
    'item': 'inventory', 'wear': 'inventory', 'outfit': 'inventory', 'gear': 'vehicles', 'kit': 'media',
    'trait': 'personality', 'persona': 'personality', 'habit': 'personality', 'drive': 'personality', 'voice': 'narrative',
    'rel': 'relationships', 'love': 'relationships', 'stance': 'relationships', 'permit': 'relationships', 'limit': 'relationships',
    'milestone': 'relationships', 'deal': 'relationships',
    'body': 'physiology', 'physical': 'physiology', 'cycle': 'physiology', 'fluid': 'intimacy', 'bed': 'intimacy', 'act': 'intimacy',
    'substance': 'health', 'mark': 'physiology', 'meter': 'objectives', 'upkeep': 'physiology',
    'fact': 'knowledge', 'belief': 'knowledge', 'memory': 'knowledge', 'privacy': 'knowledge', 'slip': 'narrative', 'thread': 'narrative',
    'contact': 'communication', 'message': 'communication', 'social': 'communication', 'encounter': 'autonomy',
    'account': 'economy', 'money': 'economy', 'debt': 'economy', 'bill': 'economy', 'order': 'economy', 'price': 'economy',
    'sale': 'economy', 'job': 'economy', 'venue': 'property', 'service': 'society', 'business': 'society',
    'goal': 'autonomy', 'plan': 'autonomy', 'offscreen': 'autonomy', 'push': 'autonomy', 'autopilot': 'media',
    'skill': 'objectives', 'task': 'objectives', 'game': 'objectives', 'capacity': 'rules', 'macro': 'rules', 'rule': 'rules',
    'narration': 'narrative', 'notes': 'narrative', 'text': 'narrative',
    'city': 'society', 'citylife': 'autonomy', 'news': 'society', 'population': 'society', 'world': 'core',
}
MEDIA = {'ad', 'ads', 'audience', 'camera', 'comment', 'fan', 'fans', 'live', 'marketing', 'media', 'outlet', 'platform', 'post', 'project',
         'promo', 'request', 'shoot', 'sponsor', 'tube'}


def legacy_tests():
    found = {}
    for f in sorted((REF / 'tests').glob('*.test.js')):
        for op in set(re.findall(r"op: '([a-z]+\.[a-zA-Z.]+)'", f.read_text(encoding='utf8'))):
            found.setdefault(op, []).append(f.name)
    return found


def main():
    tests = legacy_tests()
    p = ROOT / 'registers/operations.csv'
    with p.open(encoding='utf8', newline='') as f:
        r = csv.DictReader(f); fields = r.fieldnames; rows = list(r)
    for extra in ['module', 'owner', 'legacyTests']:
        if extra not in fields: fields.append(extra)
    for row in rows:
        op = row['legacyOp']; pre = op.split('.')[0]
        mod = 'media' if pre in MEDIA else MODULE.get(pre)
        if not mod: raise SystemExit(f'no module for {op}')
        allowed = row['legacyModelAllowed'] == 'true'
        used = tests.get(op, [])
        row.update(
            module=mod, owner='P04 Core' if mod == 'core' else 'P06 Simulation',
            targetOp=f'{mod}:{op}',
            modelPermission='propose (as v1); confirm in the module review' if allowed else 'never from the model (as v1): player, rules or engine only',
            status='mapped',
            positiveTest=f'packages/modules/{mod}/test/{op}.positive',
            negativeTest=f'packages/modules/{mod}/test/{op}.refused',
            replayTest=f'packages/modules/{mod}/test/{op}.replay',
            legacyTests=' '.join(used[:6]) + (f' (+{len(used) - 6})' if len(used) > 6 else '') if used else 'none found by name',
            decision=row['decision'] or 'preserve semantics')
    with p.open('w', encoding='utf8', newline='') as f:
        w = csv.DictWriter(f, fieldnames=fields, lineterminator='\n'); w.writeheader(); w.writerows(rows)
    print('operations:', len(rows), Counter(r['module'] for r in rows).most_common(), 'without a legacy test by name:', sum(r['legacyTests'] == 'none found by name' for r in rows))

    p = ROOT / 'registers/packs.csv'
    with p.open(encoding='utf8', newline='') as f:
        r = csv.DictReader(f); fields = r.fieldnames; packs = list(r)
    if 'owner' not in fields: fields.append('owner')
    for row in packs:
        row.update(owner='P05 Core', status='mapped',
                   decision=row['decision'] or 'migrate',
                   evidence='P05: load through the v2 module and pack registry; dependency resolution, install, update and rollback tests per pack (P12 for build scripts)')
    with p.open('w', encoding='utf8', newline='') as f:
        w = csv.DictWriter(f, fieldnames=fields, lineterminator='\n'); w.writeheader(); w.writerows(packs)
    print('packs:', len(packs))


if __name__ == '__main__':
    main()
