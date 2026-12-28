# P06.4 parity scenarios. Run: python -I tools/p06/scenarios/p06_4.py
# then node tools/p06/legacy-record.mjs <reference checkout> --write <families>, and review both diffs.
# Stories in both engines begin on Thursday 1 January 2026 at 9 AM. Made-up people and places only.
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from lib import *  # noqa: E402,F403


def L(op, **kw): return {'op': op, **kw}
def same(lop, kind, payload, src='user', **kw):
    """A legacy operation and its v2 command with the same fields."""
    return S(L(lop, **payload), [V(kind, payload)], src=src, **kw)
def adv(minutes, src='user', **kw): return same('clock.advance', 'clock.advance', {'minutes': minutes}, src, **kw)
def cset(at, src='user', **kw): return S(L('clock.set', at=at), [V('clock.set', {'at': at})], src=src, **kw)
def mdef(name, src='user', **kw):
    ex = split(kw)
    return S(L('meter.define', name=name, **kw), [V('meter.define', {'name': name, **kw})], src=src, **ex)
def mset(m, value, owner=None, src='user', **kw):
    o = {'owner': owner} if owner else {}
    return S(L('meter.set', meter=m, value=value, **o), [V('meter.set', {'meter': m, 'value': value, **o})], src=src, **kw)

# ---- characters ----
FIELDS = ('posture', 'appearance', 'mood', 'activity', 'notes', 'description', 'visual')
def details(kw): return {k: kw[k] for k in FIELDS if k in kw}
def cadd(name, src='user', location=None, player=False, **kw):
    ex = split(kw)
    lg = L('char.add', name=name, **({'location': location} if location else {}), **({'player': True} if player else {}), **kw)
    v = [V('actor.create', {'name': name})]
    if details(kw): v.append(V('person.set', {'who': name, **details(kw)}))
    if player and src != 'model': v.append(V('scene.player', {'actor': name}))
    if location: v.append(V('place.move', {'actor': name, 'to': location}))
    return S(lg, v, src=src, **ex)
def cset2(ref, src='user', name=None, location=None, **kw):
    ex = split(kw)
    lg = L('char.set', char=ref, **({'name': name} if name else {}), **({'location': location} if location is not None else {}), **kw)
    v, who = [], ref
    if name: v.append(V('actor.rename', {'actor': ref, 'name': name})); who = name
    if location is not None: v.append(V('place.move', {'actor': who, 'to': location}) if location else V('place.leave', {'actor': who}))
    if details(kw): v.append(V('person.set', {'who': who, **details(kw)}))
    return S(lg, v, src=src, **ex)
def cmove(ref, to=None, src='user', **kw):
    ex = split(kw)
    lg = L('char.move', char=ref, **({'to': to} if to else {}), **kw)
    v = [V('place.move', {'actor': ref, **({'to': to} if to else {})})]
    if details(kw): v.append(V('person.set', {'who': ref, **details(kw)}))
    return S(lg, v, src=src, **ex)
def profile(ref, text, src='user', **kw): return S(L('char.profile', char=ref, text=text), [V('person.profile', {'who': ref, 'text': text})], src=src, **kw)
def cremove(ref, src='user', **kw): return S(L('char.remove', char=ref), [V('person.remove', {'who': ref})], src=src, **kw)
def pos(who, src='user', **kw):
    ex = split(kw)
    return S(L('pos.set', who=who, **kw), [V('posture.set', {'who': who, **kw})], src=src, **ex)

PD, PL, IT, PP, DR = ['details'], ['people'], ['items'], ['player'], ['dress']
characters = [
    {'name': 'people come, change, move and leave', 'steps': [
        place('Flat', kind='apartment'), place('Kitchen', parent='Flat', kind='room'), place('Bedroom', parent='Flat', kind='room'), place('Cafe'),
        cadd('Sam', location='Kitchen', player=True, appearance='tall, grey hoodie', mood='calm', expect='ok', observe=PD + PL + PP),
        cadd('Robin', src='model', location='Kitchen', mood='curious', description='a neighbour', expect='ok', observe=PD + PL),
        cadd('robin', src='model', expect='refused'),
        cadd('Mara', src='model', player=True, notes='works nights', expect='ok', observe=PD + PP, note='a model never makes anyone the player'),
        cadd('Ari', src='model', visual='short, red hair', expect='refused', note='the picture look is by hand'),
        cadd('', expect='refused'),
        item('Grey dress', wornBy='Robin', kind='clothing'), item('Silver ring', wornBy='Robin', kind='jewelry'), item('Mug', carriedBy='Robin', owner='Robin'),
        cset2('Robin', src='model', activity='making tea', posture='leaning on the counter; mood: amused', expect='ok', observe=PD),
        cset2('Robin', src='model', posture='stretched out naked on the counter', expect='ok', observe=PD + IT + DR, note='the dress comes off; the ring stays'),
        cset2('Sam', name='Samuel', notes='likes the window seat', expect='ok', observe=PD + PL),
        cset2('Robin', src='model', location='Bedroom', activity='reading', expect='ok', observe=PD + PL, note='a new place, and what they do there'),
        cset2('Robin', src='model', location='', expect='refused', note='a model says where to'),
        cset2('Mara', location='', expect='ok', observe=PL, note='by hand: nowhere for now'),
        cset2('Nobody', mood='sad', expect='refused'),
        cset2('Robin', src='model', visual='tall', expect='refused'),
        cmove('Samuel', 'Cafe', activity='ordering', posture='standing at the counter', expect='ok', observe=PD + PL),
        cmove('Robin', 'Kitchen', src='model', expect='ok', observe=PD + PL, note='what she was doing stays in the bedroom'),
        cmove('Robin', src='model', expect='refused', note='a move says where to'),
        cmove('Nobody', 'Cafe', expect='refused'),
        profile('Robin', 'Soft-spoken, dry humour; grew up by the sea.', expect='ok', observe=PD),
        profile('Robin', 'x', src='model', expect='refused'),
        profile('Robin', '', expect='ok', observe=PD, note='an empty profile clears it'),
        profile('Nobody', 'x', expect='refused'),
        cmove('Samuel', 'Kitchen', expect='ok'),
        pos('Robin', pose='seated'),
        pos('Samuel', to='Robin', facing='toward', distance='close'),
        cset2('Robin', src='model', posture='lying on the floor', expect='ok', observe=PL, note='the pose follows the words'),
        mdef('Hunger', expect='ok'), mset('Hunger', 40, owner='Robin', expect='ok'), mset('Hunger', 20, owner='Samuel', expect='ok'),
        cremove('Robin', src='model', expect='refused'),
        cremove('Nobody', expect='refused'),
        cremove('Robin', expect='ok', observe=PD + PL + IT + ['meters'], note='what she carried and wore stays in the kitchen, ownerless',
                differs='v1 leaves Samuel facing the Robin who left (a dangling reference); v2 ends positions relative to someone who leaves', v2expect='ok',
                v2seen={'people': {'Mara': {'place': None}, 'Samuel': {'place': 'Kitchen'}}}),
        cremove('Samuel', expect='ok', observe=PD + PL + PP, note='the player can leave too'),
    ]},
    {'name': 'by hand, a second person with a name already taken', 'steps': [
        place('Hall'),
        cadd('Jo', location='Hall', expect='ok'),
        cadd('Jo', expect='refused', differs='v1 refuses a second Jo even by hand; v2 allows people to share a name (a bare name then asks which), and refuses it only from the story', v2expect='ok'),
    ]},
    {'name': 'somewhere the story has not got', 'steps': [
        place('Hall'),
        cadd('Jo', location='Hall', expect='ok'),
        cmove('Jo', 'Harbour Lane', src='model', expect='ok', differs='v1 makes up a place the story does not have; v2 refuses it, as for the scene', v2expect='refused'),
    ]},
]
family('characters', ['char.add', 'char.set', 'char.move', 'char.profile', 'char.remove'], characters)
print('ok people')
