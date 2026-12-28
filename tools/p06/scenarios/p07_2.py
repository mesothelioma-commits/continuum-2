# P07.2 parity scenarios: seeing and feeling are knowing (the senses module against Continuum Next 0.99.160's
# sightPass, touchReveal and learnFromContact). Run: python -I tools/p06/scenarios/p07_2.py
# then node tools/p06/legacy-record.mjs <reference checkout> --write senses, and review both diffs.
# Made-up people and places only.
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from lib import *  # noqa: E402,F403


def L(op, **kw): return {'op': op, **kw}
def fact(text, src='user', **kw):
    ex = split(kw)
    return S(L('fact.add', text=text, **kw), [V('knowledge.add', {'text': text, **kw})], src=src, **ex)
def body_set(who, src='user', **kw):
    ex = split(kw)
    return S(L('body.set', who=who, **kw), [V('physique.measure', {'who': who, **kw})], src=src, **ex)
def contact(a, b, kind, src='user', **kw):
    ex = split(kw)
    return S(L('contact.set', a=a, b=b, kind=kind, **kw), [V('touch.set', {'a': a, 'b': b, 'kind': kind, **kw})], src=src, **ex)
def light(lt, place=None, **kw):
    p = {'place': place} if place else {}
    return S(L('light.set', light=lt, **p), [V('environment.light', {'light': lt, **p})], **kw)
def turn(**kw): return S({'op': '@turn'}, [V('touch.settle', {}), V('bed.pass', {}), V('senses.look', {})], src='campaign', **kw)
KN = ['knows']
TATTOO, NAVEL, SCAR = 'Sam has a fox tattoo on the left thigh', 'Sam has a pierced navel', 'Sam has a thin scar along the hairline'
SCAR2, INK = 'Sam has a small raised scar above the left hip bone', 'Sam has a blue star tattooed on the stomach'
body = lambda text, zone, **kw: fact(text, about='Sam', tags=['body'], zone=zone, knownBy=['Sam'], **kw)

senses_ = [
    {'name': 'seeing is knowing: what is uncovered, lit and turned toward someone', 'steps': [
        place('Bedroom'), place('Hall'), char('Sam', 'Bedroom', player=True), char('Robin', 'Bedroom'), char('Jo', 'Hall'),
        item('Jeans', wornBy='Sam'), item('Tank top', wornBy='Sam'),
        body(TATTOO, 'legs', expect='ok'), body(NAVEL, 'waist', expect='ok'),
        fact(SCAR, about='Sam', tags=['body', 'told'], zone='head', knownBy=['Sam'], expect='ok'),
        turn(expect='ok', observe=KN, note='covered: nobody else knows'),
        imove('Jeans', at='Bedroom', expect='ok'), imove('Tank top', at='Bedroom', expect='ok'),
        pos('Sam', to='Robin', facing='away', expect='ok'),
        turn(expect='ok', observe=KN, note='Robin sees the thigh, not the front Sam has turned away; Jo is in the hall; a told fact is never seen'),
        pos('Sam', to='Robin', facing='toward', expect='ok'),
        turn(expect='ok', observe=KN, note='turned toward Robin: the navel too'),
        light('dark', place='Bedroom', expect='ok'), move('Jo', 'Bedroom'),
        turn(expect='ok', observe=KN, note='in the dark Jo sees nothing'),
        light('lit', place='Bedroom', expect='ok'),
        turn(expect='ok', observe=KN, note='with the light on, Jo sees both'),
    ]},
    {'name': 'feeling is knowing: a hand learns what it touches, and the bodies\' measurements', 'steps': [
        place('Lounge'), char('Sam', 'Lounge', player=True), char('Robin', 'Lounge'),
        item('Sweater', wornBy='Sam'), item('Jeans', wornBy='Sam'),
        body(SCAR2, 'waist', expect='ok'), body(INK, 'waist', expect='ok'),
        body_set('Robin', values={'handLength': 7.5, 'height': 64}, unit='in', expect='ok'),
        body_set('Sam', values={'waist': 30, 'height': 70}, unit='in', expect='ok'),
        body_set('Sam', field='weight', value=170, unit='lb', expect='ok'), body_set('Robin', field='weight', value=130, unit='lb', expect='ok'),
        turn(expect='ok', observe=KN, note='under the sweater nothing shows'),
        contact('Robin', 'Sam', 'hug', src='model', expect='ok', observe=KN, note='a hug teaches nothing new'),
        contact('Robin', 'Sam', 'hand-waist', src='model', expect='ok', observe=KN, note='the scar is felt; ink is only seen; two hands span part of the waist'),
        contact('Robin', 'Sam', 'lap', src='model', expect='ok', observe=KN, note='on the lap: weight and eye height'),
        contact('Robin', 'Sam', 'hand-waist', src='model', expect='ok', observe=KN, note='felt once: nothing new'),
    ]},
]
family('senses', ['fact.add', 'contact.set', 'body.set', 'light.set', 'pos.set'], senses_, bundle='P07')
print('ok senses')
