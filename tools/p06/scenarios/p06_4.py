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

# ---- rules and progression ----
def campaign(rules=(), capacity=None, macros=(), v2rules=(), v2happen=(), **kw):
    lg = {'op': '@campaign', 'rules': list(rules), 'capacity': capacity, 'macros': list(macros)}
    return S(lg, [V('rules.load', {'rules': list(v2rules), **({'capacity': capacity} if capacity else {}), 'happenings': list(v2happen)})], src='campaign', **kw)
def rpass(ids, **kw): return S({'op': '@rules'}, [V('rules.run', {'rule': i}) for i in ids], src='campaign', **kw)
def rset(rule, enabled, src='user', **kw): return S(L('rule.set', rule=rule, enabled=enabled), [V('rules.enable', {'rule': rule, 'enabled': enabled})], src=src, **kw)
def capset(when, src='user', **kw): return S(L('capacity.set', when=when), [V('rules.capacity', {'when': when} if when else {})], src=src, **kw)
def macro(id, src='model', **kw):
    ex = split(kw)
    return S(L('macro', id=id, **kw), [V('rules.happen', {'id': id, **({'params': kw} if kw else {})})], src=src, **ex)
def madd(m, delta, owner, src='user', **kw): return S(L('meter.add', meter=m, delta=delta, owner=owner), [V('meter.add', {'meter': m, 'delta': delta, 'owner': owner})], src=src, **kw)

TIRED = {'id': 'tired', 'when': {'meter': 'Energy', 'owner': '*', 'below': 20}}
EVENING = {'id': 'evening', 'when': {'hour': {'from': 18, 'to': 23}}, 'note': 'It is evening.'}
LATE = {'id': 'late', 'when': {'after': '2026-01-03T09:00'}}
MS = ['meters', 'ruleLog']
rules_ = [
    {'name': 'when a condition turns true, its operations run once', 'steps': [
        place('Home'), cadd('Robin', location='Home'), cadd('Sam', location='Home', player=True),
        mdef('Energy', rest=50, expect='ok'), mdef('Stress', expect='ok'), mset('Energy', 30, owner='Robin'),
        campaign([{**TIRED, 'then': [{'op': 'meter.add', 'meter': 'Stress', 'owner': '{{owner}}', 'delta': 10}]}, EVENING,
                  {**LATE, 'repeat': True, 'then': [{'op': 'meter.add', 'meter': 'Stress', 'owner': 'Sam', 'delta': 1}]}],
                 capacity={'meter': 'Energy', 'owner': '*', 'below': 5},
                 v2rules=[{**TIRED, 'then': [V('meter.add', {'meter': 'Stress', 'owner': '{{owner}}', 'delta': 10})]}, EVENING,
                          {**LATE, 'repeat': True, 'then': [V('meter.add', {'meter': 'Stress', 'owner': 'Sam', 'delta': 1})]}],
                 expect='ok', observe=['ruleset']),
        rpass(['tired', 'evening', 'late'], expect='ok', observe=MS, note='nothing holds yet'),
        mset('Energy', 10, owner='Robin'),
        rpass(['tired', 'evening', 'late'], expect='ok', observe=MS, note='Robin is tired: once'),
        rpass(['tired', 'evening', 'late'], expect='ok', observe=MS, note='still tired: not again'),
        mset('Energy', 40, owner='Robin'), rpass(['tired', 'evening', 'late'], expect='ok'),
        mset('Energy', 10, owner='Robin'),
        rpass(['tired', 'evening', 'late'], expect='ok', observe=MS, note='a rule that does not repeat fired for good'),
        rset('tired', False, expect='ok', observe=['ruleset']),
        rset('tired', True, src='model', expect='refused'),
        rset('nope', False, expect='refused'),
        rset('tired', True, expect='ok', observe=['ruleset']),
        adv(60 * 48, expect='ok'),
        rpass(['tired', 'evening', 'late'], expect='ok', observe=MS, note='late holds: Sam\'s stress'),
        rpass(['tired', 'evening', 'late'], expect='ok', observe=MS),
        capset({'meter': 'Energy', 'owner': '*', 'below': 3}, expect='ok', observe=['ruleset']),
        capset(None, src='model', expect='refused'),
        capset(None, expect='ok', observe=['ruleset']),
    ]},
    {'name': 'happenings', 'steps': [
        place('Home'), cadd('Robin', location='Home'),
        mdef('Energy', rest=50, expect='ok'),
        campaign(macros=[{'id': 'shower', 'label': 'Shower', 'describe': 'someone showers', 'params': ['who'], 'cooldown': 60, 'ops': [{'op': 'meter.set', 'meter': 'Energy', 'owner': '{{who}}', 'value': 60}, {'op': 'clock.advance', 'minutes': 15}]}],
                 v2happen=[{'id': 'shower', 'label': 'Shower', 'describe': 'someone showers', 'params': ['who'], 'cooldown': 60, 'ops': [V('meter.set', {'meter': 'Energy', 'owner': '{{who}}', 'value': 60}), V('clock.advance', {'minutes': 15})]}], expect='ok'),
        macro('shower', who='Robin', expect='ok', observe=['meters', 'clock']),
        macro('Shower', who='Robin', expect='refused', note='the story twice within the hour'),
        macro('shower', src='user', who='Robin', expect='ok', observe=['clock'], note='by hand, no cooldown'),
        macro('shower', expect='refused', note='who is needed'),
        macro('bath', who='Robin', expect='refused'),
        macro('shower', who='Nobody', expect='refused'),
    ]},
]
family('rules', ['rule.set', 'capacity.set', 'macro'], rules_)

def note(text, src='user', **kw): return S(L('notes.set', text=text), [V('notes.set', {'text': text})], src=src, **kw)
def vset(who, src='user', **kw):
    ex = split(kw)
    return S(L('voice.set', who=who, **kw), [V('voice.set', {'who': who, **kw})], src=src, **ex)
def tic(who, phrase, src='user', **kw):
    ex = split(kw)
    return S(L('voice.tic', who=who, phrase=phrase, **kw), [V('voice.tic', {'who': who, 'phrase': phrase, **kw})], src=src, **ex)
def narr(src='user', **kw):
    ex = split(kw)
    return S(L('narration.set', **kw), [V('voice.narration', kw)], src=src, **ex)
def hand(game, summary, src='user', **kw):
    ex = split(kw)
    return S(L('game.hand', game=game, summary=summary, **kw), [V('game.hand', {'game': game, 'summary': summary, **kw})], src=src, **ex)
VO = ['voices']
words_ = [
    {'name': 'voices, narration, notes and card games', 'steps': [
        place('Home'), cadd('Robin', location='Home'), cadd('Sam', location='Home', player=True),
        vset('Robin', dialect='Coastal', manner='dry, unhurried', phrases='no worries; right then', habits=['coffee, tea: has strong views on brewing'], tone={'signs': ['wry'], 'drift': ['gushing']}, expect='ok', observe=VO),
        vset('Robin', phrases=['a'] * 12, examples='x' * 250, expect='ok', observe=VO, note='what does not fit is noted'),
        vset('Robin', habits=['just talks a lot'], expect='refused', note='a habit needs its topics'),
        vset('Robin', src='model', manner='blunt', expect='refused'),
        vset('Sam', dialect='', expect='refused', note='a voice needs something'),
        vset('Nobody', dialect='x', expect='refused'),
        tic('Robin', '"A Beat"', forms=['beats'], expect='ok', observe=VO),
        tic('Robin', 'you know', ban=False, expect='ok', observe=VO),
        tic('Robin', '  ', expect='refused'),
        tic('Robin', 'x', src='model', expect='refused'),
        vset('Robin', clear=True, expect='ok', observe=VO),
        narr(voice='close third, dry', avoid='suddenly; a beat', expect='ok', observe=['narration']),
        narr(humor='', expect='ok', observe=['narration']),
        narr(src='model', voice='purple', expect='refused'),
        narr(voice='', rhythm='', expect='ok', observe=['narration'], note='what to avoid is still there'),
        narr(clear=True, expect='ok', observe=['narration']),
        note('Ask about the key on Friday.', expect='ok', observe=['notes']),
        note('x' * 4100, expect='ok', observe=['notes']),
        note('', expect='ok', observe=['notes']),
        note('x', src='model', expect='refused', note='not the story\'s'),
        hand('high-card', 'Robin K, Sam 9. Robin wins the hand.', winners=['Robin'], stake='the dishes', expect='ok', observe=['games']),
        hand('dice', 'Sam 11, Robin 11. They tie.', winners=['Robin', 'Sam'], expect='ok', observe=['games']),
        adv(60 * 7, expect='ok'),
        hand('draw', 'Sam wins with two pair.', winners='Sam', expect='ok', observe=['games'], note='a new evening, a new tally'),
        hand('bridge', 'x', expect='refused'),
        hand('dice', '', expect='refused'),
        hand('dice', 'x', winners=['Nobody'], expect='refused'),
        hand('dice', 'x', src='model', expect='refused'),
    ]},
]
family('words', ['voice.set', 'voice.tic', 'narration.set', 'notes.set', 'game.hand'], words_)

def sset(who, skill, level, src='user', **kw):
    ex = split(kw)
    return S(L('skill.set', who=who, skill=skill, level=level, **kw), [V('skill.set', {'who': who, 'skill': skill, 'level': level, **kw})], src=src, **ex)
def prac(who, skill, hours, src='model', **kw): return S(L('skill.practice', who=who, skill=skill, hours=hours), [V('skill.practice', {'who': who, 'skill': skill, 'hours': hours})], src=src, **kw)
def tdef(src='user', **kw):
    ex = split(kw)
    return S(L('task.define', **kw), [V('skill.defineTask', kw)], src=src, **ex)
def tdo(task, src='model', **kw):
    ex = split(kw)
    return S(L('task.do', task=task, **kw), [V('skill.task', {'task': task, **kw})], src=src, **ex)
def hset(who, what, src='user', **kw):
    ex = split(kw)
    return S(L('habit.set', who=who, what=what, **kw), [V('habit.set', {'who': who, 'what': what, **kw})], src=src, **ex)
def hdone(h, src='model', **kw): return S(L('habit.done', habit=h), [V('habit.done', {'habit': h})], src=src, **kw)
SK = ['meters', 'skills']
skills_ = [
    {'name': 'skills, practice, rust and skilled jobs', 'steps': [
        place('Home'), place('Gym'), cadd('Robin', location='Home'), cadd('Sam', location='Home', player=True),
        mdef('Stress', expect='ok'),
        sset('Robin', 'Cooking', 45, note='learned from her gran', expect='ok', observe=SK + ['meterDefs']),
        sset('Robin', 'cooking', 90, src='model', expect='refused'),
        sset('Nobody', 'cooking', 10, expect='refused'),
        sset('Sam', 'camerawork', 150, last='2026-01-01T08:00:00', expect='ok', observe=SK, note='kept within 0-100; camerawork is film'),
        prac('Robin', 'guitar', 2, expect='ok', observe=SK),
        prac('Robin', 'guitar', 20, expect='ok', observe=SK, note='at most twelve hours'),
        prac('Nobody', 'guitar', 2, expect='refused'),
        hset('Robin', 'baking', perWeek=3, days=[1, 3, 5], hours={'from': 7, 'to': 8}, place='Home', expect='ok', observe=['habits']),
        tdef(id='bread', name='Bake bread', skill='cooking', difficulty=30, hours=2, good='a good loaf', botched='a brick', partsCents=300,
             timer={'what': 'bread in the oven', 'minutes': 40, 'overAfter': 10, 'done': 'golden', 'over': 'burnt'}, effects={'Stress': -5}, botchedEffects={'Stress': 15}, habit='baking', expect='ok', observe=['tasks']),
        tdef(id='weld', skill='welding', difficulty=200, hours=100, expect='ok', observe=['tasks'], note='kept within range'),
        tdef(id='x', skill='', expect='refused'),
        tdef(id='y', skill='z', src='model', expect='refused'),
        tdo('bread', who='Robin', expect='ok', observe=SK + ['tries', 'timers', 'habits']),
        tdo('Bake bread', who='Robin', expect='ok', observe=['tries', 'meters', 'habits'], note='by name; counted once an hour'),
        tdo('bread', who='Robin', outcome='botched', expect='ok', observe=['tries', 'meters']),
        tdo('weld', who='Sam', expect='ok', observe=['tries']),
        tdo('weld', by='shop', expect='ok', observe=['tries']),
        tdo('sew', who='Robin', expect='refused'),
        tdo('bread', who='Nobody', expect='refused'),
        adv(90, expect='ok'),
        hdone('robin-baking', expect='ok', observe=['habits']),
        hdone('Robin-Baking', expect='refused', note='once an hour'),
        hdone('baking', expect='refused', note='by its id'),
        hdone('knitting', expect='refused'),
        hset('Robin', 'baking', src='model', expect='refused'),
        hset('Robin', '', expect='refused'),
        adv(60 * 24 * 40, expect='ok', observe=SK + ['habits'], note='rust after a month idle; a long skip is ordinary life'),
        adv(60 * 24 * 10, expect='ok', observe=SK),
    ]},
]
family('skills', ['skill.set', 'skill.practice', 'task.define', 'task.do', 'habit.set', 'habit.done'], skills_)
print('ok people')
