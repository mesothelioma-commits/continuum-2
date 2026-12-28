# Helpers for writing parity/<family>.json (P06). An authoring aid: the JSON files it writes are the reviewed source,
# and tools/p06/legacy-record.mjs records what the legacy engine does with them.
import json
from pathlib import Path

def V(kind, payload, schema=1): return {'kind': kind, 'schema': schema, 'payload': payload}
EXTRA = ('observe', 'ask', 'differs', 'v2expect', 'v2seen', 'expect', 'note')
def S(legacy, v2, src='user', role=None, observe=None, ask=None, expect=None, differs=None, v2expect=None, v2seen=None, note=None):
    st = {'legacy': legacy, 'src': src, 'v2': v2, 'role': role or {'user': 'owner', 'model': 'model', 'campaign': 'system', 'world': 'system'}[src]}
    if note: st['note'] = note
    if expect: st['expect'] = expect
    if differs: st['differs'] = differs; st['v2expect'] = v2expect
    if v2seen: assert differs, 'v2seen needs differs (the reason)'; st['v2seen'] = v2seen
    if observe: st['observe'] = observe
    if ask: st['ask'] = ask
    return st
def split(kw):
    return {k: kw.pop(k) for k in EXTRA if k in kw}
def place(name, parent=None, kind=None, **kw):
    lg = {'op': 'place.add', 'name': name, **({'parent': parent} if parent else {}), **({'kind': kind} if kind else {})}
    v = {'name': name, **({'parent': parent} if parent else {}), **({'sort': kind} if kind else {})}
    if 'seats' in kw: lg['seats'] = kw['seats']; v['seats'] = kw['seats']
    if 'discovered' in kw: lg['discovered'] = kw['discovered']; v['hidden'] = not kw['discovered']
    return S(lg, [V('place.create', v, 2)], expect='ok')
def char(name, at=None, player=False):
    lg = {'op': 'char.add', 'name': name, **({'location': at} if at else {}), **({'player': True} if player else {})}
    v = [V('actor.create', {'name': name})] + ([V('scene.player', {'actor': name})] if player else []) + ([V('place.move', {'actor': name, 'to': at})] if at else [])
    return S(lg, v, expect='ok')
def move(name, to, src='user', **kw): return S({'op': 'char.move', 'char': name, 'to': to}, [V('place.move', {'actor': name, 'to': to})], src=src, **kw)
HOLD = {'carriedBy': 'carried', 'wornBy': 'worn', 'in': 'in', 'on': 'on', 'at': 'place'}
def where(kw):
    for k, kind in HOLD.items():
        if k in kw: return {k: kw.pop(k)}, {'kind': kind, 'ref': None}
    if kw.pop('nowhere', False): return {'nowhere': True}, {'kind': 'nowhere'}
    return {}, None
def holder(lw, vw):
    if vw and 'ref' in vw: vw['ref'] = next(iter(lw.values()))
    return vw
def item(name, src='user', expect='ok', **kw):
    ex = split(kw); ex.setdefault('expect', expect)
    lw, vw = where(kw); vw = holder(lw, vw)
    lg = {'op': 'item.add', 'name': name, **lw}
    v = {'name': name, **({'holder': vw} if vw else {})}
    for k, vk in [('owner', 'owner'), ('qty', 'qty'), ('unit', 'unit'), ('capacity', 'capacity'), ('kind', 'sort'), ('detail', 'detail'), ('condition', 'condition')]:
        if k in kw: lg[k] = kw[k]; v[vk] = kw[k]
    return S(lg, [V('item.create', v, 2)], src=src, **ex)
def imove(name, src='user', hands=None, **kw):
    ex = split(kw)
    lw, vw = where(kw); vw = holder(lw, vw)
    lg = {'op': 'item.move', 'item': name, **lw, **({'hands': hands} if hands is not None else {})}
    v = {'item': name, **({'to': vw} if vw else {}), **({'hands': hands} if hands is not None else {})}
    return S(lg, [V('item.move', v)], src=src, **ex)
def iset(ref, v2=None, src='user', **kw):
    ex = split(kw)
    v = dict(kw) if v2 is None else v2
    if 'kind' in v: v['sort'] = v.pop('kind')
    return S({'op': 'item.set', 'item': ref, **kw}, [V('item.update', {'item': ref, **v})], src=src, **ex)
def pos(who, src='user', **kw):
    ex = split(kw)
    return S({'op': 'pos.set', 'who': who, **kw}, [V('posture.set', {'who': who, **kw})], src=src, **ex)
def scene(src='user', carry=True, **kw):
    ex = split(kw)
    lg = {'op': 'scene.set', **({'location': kw['location']} if 'location' in kw else {}), **({'summary': kw['summary']} if 'summary' in kw else {})}
    v = {**({'place': kw['location']} if 'location' in kw else {}), **({'summary': kw['summary']} if 'summary' in kw else {}), **({} if carry else {'carry': False})}
    return S(lg, [V('scene.set', v)], src=src, **ex)
def door(a, b, src='user', **kw):
    ex = split(kw)
    return S({'op': 'door.set', 'place': a, 'to': b, **kw}, [V('place.door', {'place': a, 'to': b, **kw})], src=src, **ex)
def clock(minutes): return S({'op': 'clock.advance', 'minutes': minutes}, [V('clock.advance', {'minutes': minutes})], expect='ok')

ROOT = Path(__file__).resolve().parents[3]

def family(name, ops, scenarios, bundle=None):
    used = {st['legacy']['op'] for sc in scenarios for st in sc['steps']}
    missing = [o for o in ops if o not in used]
    assert not missing, (name, missing)
    (ROOT / 'parity' / f'{name}.json').write_bytes((json.dumps({'family': name, 'ops': ops, **({'bundle': bundle} if bundle else {}), 'scenarios': scenarios}, indent=2, ensure_ascii=False) + '\n').encode())
