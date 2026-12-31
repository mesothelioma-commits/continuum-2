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
def after_move(reading=False, ordering=False, profile=None, removed=False):
    blank = dict(posture='', appearance='', mood='', activity='', notes='', description='', visual='', profile=None)
    details = {'Mara': dict(blank, notes='works nights'),
               'Samuel': dict(blank, appearance='tall, grey hoodie', mood='calm', notes='likes the window seat',
                              activity='ordering' if ordering else '', posture='standing at the counter' if ordering else '')}
    if not removed:
        details['Robin'] = dict(blank, mood='amused', description='a neighbour', activity='reading' if reading else '', profile=profile)
    return dict(differs='V2 clears the previous room posture on movement.', v2expect='ok', v2seen={'details': details})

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
        cset2('Robin', src='model', location='Bedroom', activity='reading', expect='ok', observe=PD + PL, note='a new place, and what they do there', **after_move(reading=True)),
        cset2('Robin', src='model', location='', expect='refused', note='a model says where to'),
        cset2('Mara', location='', expect='ok', observe=PL, note='by hand: nowhere for now'),
        cset2('Nobody', mood='sad', expect='refused'),
        cset2('Robin', src='model', visual='tall', expect='refused'),
        cmove('Samuel', 'Cafe', activity='ordering', posture='standing at the counter', expect='ok', observe=PD + PL, **after_move(reading=True, ordering=True)),
        cmove('Robin', 'Kitchen', src='model', expect='ok', observe=PD + PL, note='what she was doing stays in the bedroom', **after_move(ordering=True)),
        cmove('Robin', src='model', expect='refused', note='a move says where to'),
        cmove('Nobody', 'Cafe', expect='refused'),
        profile('Robin', 'Soft-spoken, dry humour; grew up by the sea.', expect='ok', observe=PD, **after_move(ordering=True, profile='Soft-spoken, dry humour; grew up by the sea.')),
        profile('Robin', 'x', src='model', expect='refused'),
        profile('Robin', '', expect='ok', observe=PD, note='an empty profile clears it', **after_move(ordering=True)),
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
                v2seen={**after_move(removed=True)['v2seen'], 'people': {'Mara': {'place': None}, 'Samuel': {'place': 'Kitchen'}}}),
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

# ---- residents, personality, goals ----
def pair(lop, v2kind, /, src='user', **kw):
    """A legacy operation and a v2 command with the same fields under another name."""
    ex = split(kw)
    return S(L(lop, **kw), [V(v2kind, kw)], src=src, **ex)
RS = ['residents']
residents_ = [
    {'name': 'residents and the population', 'steps': [
        place('Town'), place('Bakery', parent='Town'), place('Flat', parent='Town'),
        pair('resident.add', 'resident.add', name='Nina Hale', age=34, job='baker', look='flour on her sleeves', manner='brisk', about='runs the bakery', home='Flat', work='Bakery',
             routine=[{'days': 'mon-sat', 'from': '06:00', 'to': '14:00', 'place': 'Bakery', 'doing': 'baking'}], ties=[{'to': 'Sam', 'text': 'old school friend'}], expect='ok', observe=RS),
        pair('resident.add', 'resident.add', src='model', name='Ola Brandt', job='courier', expect='ok', observe=RS),
        pair('resident.add', 'resident.add', name='nina hale', expect='refused'),
        pair('resident.add', 'resident.add', name='', expect='refused'),
        pair('resident.add', 'resident.add', name='Pim', routine=[{'from': '6am', 'to': '2pm'}], expect='refused'),
        pair('resident.add', 'resident.add', name='Pim', routine=[{'days': 'someday', 'from': '06:00', 'to': '07:00'}], expect='refused'),
        pair('resident.add', 'resident.add', name='Pim', home='Harbour Lane', expect='refused'),
        pair('resident.add', 'resident.add', name='Pim', ties=[{'to': 'Sam'}], expect='refused'),
        pair('resident.add', 'resident.add', name='Pim', age=300, expect='ok', observe=RS, note='age kept within 0-120'),
        S(L('resident.set', resident='Nina', job='head baker', age=35), [V('resident.update', {'resident': 'Nina', 'job': 'head baker', 'age': 35})], src='model', expect='ok', observe=RS),
        S(L('resident.set', resident='Nina', about='x'), [V('resident.update', {'resident': 'Nina', 'about': 'x'})], src='model', expect='refused'),
        S(L('resident.set', resident='Nina Hale', name='Nina Hale-Ross', routine=[]), [V('resident.update', {'resident': 'Nina Hale', 'name': 'Nina Hale-Ross', 'routine': []})], expect='ok', observe=RS),
        S(L('resident.set', resident='Nobody', job='x'), [V('resident.update', {'resident': 'Nobody', 'job': 'x'})], expect='refused'),
        pair('resident.note', 'resident.note', src='model', resident='Nina', text='Her shop flooded.', expect='ok', observe=RS),
        pair('resident.note', 'resident.note', src='model', resident='Nina', text='Her shop flooded.', expect='ok', observe=RS, note='the same note once'),
        pair('resident.note', 'resident.note', resident='Nina', text='', expect='refused'),
        pair('resident.note', 'resident.note', resident='Nobody', text='x', expect='refused'),
        S(L('population.meet'), [V('resident.meet', {})], expect='refused', note='no population yet'),
        S(L('population.set', count=40000, seed='harbour'), [V('resident.population', {'count': 40000, 'seed': 'harbour'})], expect='ok', observe=['population']),
        S(L('population.set', count=-1), [V('resident.population', {'count': -1})], expect='refused'),
        S(L('population.set', count=5), [V('resident.population', {'count': 5})], src='model', expect='refused'),
        S(L('population.meet', **{'as': 'the barista at the cafe'}), [V('resident.meet', {'as': 'the barista at the cafe'})], expect='ok', observe=RS + ['population']),
        S(L('population.meet', n=7, name='Tove'), [V('resident.meet', {'n': 7, 'name': 'Tove'})], expect='ok', observe=RS + ['population']),
        S(L('population.meet', n=7), [V('resident.meet', {'n': 7})], expect='ok', observe=['population'], note='met already'),
        S(L('population.meet', n=50000), [V('resident.meet', {'n': 50000})], expect='refused'),
        S(L('population.meet'), [V('resident.meet', {})], src='model', expect='refused'),
        cadd('Nina Hale-Ross', location='Bakery', expect='ok', observe=PD, note='a resident walks in with her record\'s looks'),
        cadd('Ola Brandt', src='model', location='Town', appearance='in a hi-vis vest', expect='ok', observe=PD, differs='v1 keeps the record\'s looks over what the story writes on arrival; v2 takes the story\'s words', v2expect='ok',
             v2seen={'details': {'Nina Hale-Ross': {'posture': '', 'appearance': '35. flour on her sleeves.', 'mood': '', 'activity': '', 'notes': '', 'description': 'head baker. runs the bakery. Manner: brisk.', 'visual': '', 'profile': None},
                                 'Ola Brandt': {'posture': '', 'appearance': 'in a hi-vis vest', 'mood': '', 'activity': '', 'notes': '', 'description': 'courier.', 'visual': '', 'profile': None}}}),
    ]},
]
family('residents', ['resident.add', 'resident.set', 'resident.note', 'population.set', 'population.meet'], residents_)

TR = ['traits']
personality_ = [
    {'name': 'traits, personality and drives', 'steps': [
        place('Home'), cadd('Robin', location='Home'), cadd('Sam', location='Home', player=True),
        pair('trait.set', 'trait.set', src='model', who='Robin', group='Likes', name='tea', value='green tea, no sugar', keys=['Tea', 'kettle'], expect='ok', observe=TR),
        pair('trait.set', 'trait.set', who='Robin', group='Body', name='tattoo', value='a swallow', zone='back', shared=True, expect='ok', observe=TR),
        pair('trait.set', 'trait.set', src='model', who='Robin', group='Body', name='tattoo', value='a faded swallow', expect='ok', observe=TR, note='keeps its zone and keys'),
        pair('trait.set', 'trait.set', src='model', who='Robin', group='Body', name='scar', value='x', zone='back', expect='refused'),
        pair('trait.set', 'trait.set', who='Robin', group='Body', name='scar', value='x', zone='elbow', expect='refused'),
        pair('trait.set', 'trait.set', who='Nobody', name='x', value='y', expect='refused'),
        pair('trait.set', 'trait.set', who='Sam', name='hobby', value='climbing', expect='ok', observe=TR, note='Traits if no group'),
        pair('trait.remove', 'trait.remove', who='Robin', group='Likes', name='tea', expect='ok', observe=TR),
        pair('trait.remove', 'trait.remove', who='Robin', group='Likes', name='tea', expect='refused'),
        pair('trait.core', 'trait.core', who='Robin', trait='Patient', text='waits people out', expect='ok', observe=['development']),
        pair('trait.core', 'trait.core', src='model', who='Robin', trait='patient', text='x', expect='refused'),
        pair('trait.evidence', 'trait.evidence', src='model', who='Robin', trait='patient', dir=-1, why='snapped at Sam', expect='ok', observe=['development'], note='a core trait waits for review'),
        pair('trait.evidence', 'trait.evidence', src='model', who='Robin', trait='patient', dir=-1, expect='ok', observe=['development']),
        pair('trait.rules', 'trait.rules', threshold=2, days=2, window=10, expect='ok', observe=['development']),
        pair('trait.rules', 'trait.rules', src='model', threshold=1, expect='refused'),
        pair('trait.evidence', 'trait.evidence', src='model', who='Robin', trait='confident', dir=1, why='spoke up', expect='ok'),
        pair('trait.evidence', 'trait.evidence', src='model', who='Robin', trait='confident', dir=1, why='spoke up again', expect='ok', observe=['development'], note='two pieces on one day: not yet'),
        adv(60 * 24, expect='ok'),
        pair('trait.evidence', 'trait.evidence', src='model', who='Robin', trait='confident', dir=1, why='led the meeting', expect='ok', observe=['development'], note='a second day: it moves'),
        pair('trait.evidence', 'trait.evidence', src='model', who='Robin', trait='', expect='refused'),
        S(L('trait.core', who='Robin', trait='patient', remove=True), [V('trait.core', {'who': 'Robin', 'trait': 'patient', 'remove': True})], expect='ok', observe=['development']),
        S(L('drive.set', who='Robin', drive='Wander Lust', level=40, grow=0.5, floor=10, act='looks at flights'), [V('trait.drive', {'who': 'Robin', 'drive': 'Wander Lust', 'level': 40, 'grow': 0.5, 'floor': 10, 'act': 'looks at flights'})], expect='ok', observe=['drives']),
        S(L('drive.set', who='Robin', drive='x'), [V('trait.drive', {'who': 'Robin', 'drive': 'x'})], src='model', expect='refused'),
        S(L('drive.set', who='Robin', drive=''), [V('trait.drive', {'who': 'Robin', 'drive': ''})], expect='refused'),
        S(L('drive.set', who='Sam', drive='rest', level=150, grow=40), [V('trait.drive', {'who': 'Sam', 'drive': 'rest', 'level': 150, 'grow': 40})], expect='ok', observe=['drives'], note='kept within range'),
        adv(120, expect='ok', observe=['drives'], note='drives grow with time'),
        S(L('drive.shift', who='Robin', drive='wander lust', delta=-45, why='a long weekend away'), [V('trait.shift', {'who': 'Robin', 'drive': 'wander lust', 'delta': -45, 'why': 'a long weekend away'})], src='model', expect='ok', observe=['drives'], note='never below the floor'),
        S(L('drive.shift', who='Robin', drive='wander-lust', delta=60), [V('trait.shift', {'who': 'Robin', 'drive': 'wander-lust', 'delta': 60})], src='model', expect='refused'),
        S(L('drive.shift', who='Robin', drive='wander-lust', delta=0), [V('trait.shift', {'who': 'Robin', 'drive': 'wander-lust', 'delta': 0})], src='model', expect='refused'),
        S(L('drive.shift', who='Robin', drive='hunger', delta=5), [V('trait.shift', {'who': 'Robin', 'drive': 'hunger', 'delta': 5})], src='model', expect='refused'),
        S(L('drive.set', who='Sam', drive='rest', remove=True), [V('trait.drive', {'who': 'Sam', 'drive': 'rest', 'remove': True})], expect='ok', observe=['drives']),
    ]},
]
family('personality', ['trait.set', 'trait.remove', 'trait.core', 'trait.rules', 'trait.evidence', 'drive.set', 'drive.shift'], personality_)

GO = ['goals']
goals_ = [
    {'name': 'goals and the off-screen ledger', 'steps': [
        place('Town'), place('Home', parent='Town'), place('Market', parent='Town'), place('Gym', parent='Town'),
        cadd('Robin', location='Town'), cadd('Sam', location='Home', player=True), cadd('Ari', location='Home'),
        pair('goal.set', 'goal.set', src='model', who='Robin', title='open a bakery', kind='ambition', motive='her gran\'s recipes', priority=9, deadline='2026-06-01', needs={'cents': 500000, 'place': 'Market', 'with': ['Ari'], 'minutes': 2}, alternatives=[{'title': 'sell at the market', 'needs': {'place': 'Market'}}], expect='ok', observe=GO),
        pair('goal.set', 'goal.set', src='model', who='Robin', title='Open a bakery', priority=2, expect='ok', observe=GO, note='the same open goal'),
        pair('goal.set', 'goal.set', src='model', who='Sam', title='win the race', expect='refused'),
        pair('goal.set', 'goal.set', who='Sam', title='win the race', kind='promise', expect='ok', observe=GO),
        pair('goal.set', 'goal.set', src='model', goal='win the race', priority=1, expect='refused'),
        pair('goal.set', 'goal.set', src='model', who='Robin', title='x', kind='dream', expect='refused'),
        pair('goal.set', 'goal.set', src='model', who='Robin', title='x', deadline='next week', expect='refused'),
        pair('goal.set', 'goal.set', src='model', who='Robin', title='x', auto=True, expect='refused'),
        pair('goal.set', 'goal.set', src='model', goal='nothing', expect='refused'),
        pair('goal.set', 'goal.set', who='Robin', title='gym with Ari', kind='appointment', at='2026-01-01T18:00', needs={'minutes': 90}, auto=True, abandonIf={'after': '2026-01-02', 'text': 'if it rains'}, expect='ok', observe=GO),
        pair('goal.set', 'goal.set', src='model', goal='Open a bakery', status='postponed', why='no money yet', expect='ok', observe=GO),
        pair('goal.set', 'goal.set', src='model', goal='Open a bakery', status='someday', expect='refused'),
        S(L('offscreen.add', who='Robin', **{'from': '2026-01-01T10:00', 'to': '2026-01-01T11:00'}, what='went to the market', where='Market', buys=['basket of plums'], **{'with': ['Ari']}),
          [V('goal.offscreen', {'who': 'Robin', 'from': '2026-01-01T10:00', 'to': '2026-01-01T11:00', 'what': 'went to the market', 'where': 'Market', 'buys': ['basket of plums'], 'with': ['Ari']})], expect='ok', observe=['away', 'items']),
        S(L('offscreen.add', who='Robin', **{'from': '2026-01-01T10:30', 'to': '2026-01-01T12:00'}, what='x'), [V('goal.offscreen', {'who': 'Robin', 'from': '2026-01-01T10:30', 'to': '2026-01-01T12:00', 'what': 'x'})], expect='refused', note='already away then'),
        S(L('offscreen.add', who='Robin', **{'from': '2026-01-01T17:30', 'to': '2026-01-01T18:30'}, what='x'), [V('goal.offscreen', {'who': 'Robin', 'from': '2026-01-01T17:30', 'to': '2026-01-01T18:30', 'what': 'x'})], expect='refused', note='the gym appointment'),
        S(L('offscreen.add', who='Sam', **{'from': '2026-01-01T07:00', 'to': '2026-01-01T08:00'}, what='x'), [V('goal.offscreen', {'who': 'Sam', 'from': '2026-01-01T07:00', 'to': '2026-01-01T08:00', 'what': 'x'})], expect='refused'),
        S(L('offscreen.add', who='Ari', **{'from': '2026-01-01T08:00', 'to': '2026-01-01T10:00'}, what='x'), [V('goal.offscreen', {'who': 'Ari', 'from': '2026-01-01T08:00', 'to': '2026-01-01T10:00', 'what': 'x'})], expect='refused', note='Ari is in the scene now'),
        S(L('offscreen.add', who='Robin', **{'from': '2026-01-01T13:00', 'to': '2026-01-01T12:00'}, what='x'), [V('goal.offscreen', {'who': 'Robin', 'from': '2026-01-01T13:00', 'to': '2026-01-01T12:00', 'what': 'x'})], expect='refused'),
        S(L('offscreen.add', who='Robin', **{'from': '2026-01-01T13:00', 'to': '2026-01-01T14:00'}, what='x', cents=5000), [V('goal.offscreen', {'who': 'Robin', 'from': '2026-01-01T13:00', 'to': '2026-01-01T14:00', 'what': 'x', 'cents': 5000})], expect='refused', note='cannot pay'),
        item('Grey coat', wornBy='Robin'),
        S(L('offscreen.add', who='Robin', **{'from': '2026-01-01T13:00', 'to': '2026-01-01T14:00'}, what='changed at the gym', where='Gym', wears=['track suit'], private=True),
          [V('goal.offscreen', {'who': 'Robin', 'from': '2026-01-01T13:00', 'to': '2026-01-01T14:00', 'what': 'changed at the gym', 'where': 'Gym', 'wears': ['track suit'], 'private': True})], expect='ok', observe=['away', 'items']),
        S(L('offscreen.add', who='Robin', **{'from': '2026-01-01T15:00', 'to': '2026-01-01T16:00'}, what='x'), [V('goal.offscreen', {'who': 'Robin', 'from': '2026-01-01T15:00', 'to': '2026-01-01T16:00', 'what': 'x'})], src='model', expect='refused'),
        S(L('offscreen.reveal', who='Robin'), [V('goal.reveal', {'who': 'Robin'})], src='model', expect='refused', note='nothing finished yet'),
        pair('goal.set', 'goal.set', goal='gym with Ari', auto=False, expect='ok', note='the off-screen planner is a follow-up'),
        adv(60 * 6, expect='ok'),
        S(L('offscreen.reveal', who='Robin'), [V('goal.reveal', {'who': 'Robin'})], src='model', expect='ok', observe=['away'], note='Sam learns the latest'),
        S(L('offscreen.reveal', who='Robin', to='Ari'), [V('goal.reveal', {'who': 'Robin', 'to': 'Ari'})], src='model', expect='ok', observe=['away']),
        S(L('offscreen.reveal', entry='nope'), [V('goal.reveal', {'entry': 'nope'})], expect='refused'),
    ]},
]
family('goals', ['goal.set', 'offscreen.add', 'offscreen.reveal'], goals_)

PR = ['profiles']
PERSONA = {'core': {'belief': 'people leave', 'attachment': 'anxious'}, 'contradictions': ['warm but guarded', 'tidy but always late'], 'situations': {'stressed': 'cleans', 'hurt': 'goes quiet', 'conflict': 'jokes', 'jealous': 'withdraws'}, 'history': ['grew up by the sea'], 'growth': {'toward': 'trusting people'}, 'new': ['core.belief', 'growth.nowhere']}
profiles_ = [
    {'name': 'NPC profiles, people and personalities', 'steps': [
        place('Home'), cadd('Robin', location='Home'), cadd('Sam', location='Home', player=True),
        pair('npc.config', 'profile.npcConfig', on=True, auto=True, expect='ok', observe=PR),
        pair('npc.config', 'profile.npcConfig', src='model', on=False, expect='refused'),
        cadd('Ari', location='Home'),
        pair('npc.profile', 'profile.npc', who='Ari', age=31, gender='nonbinary', pronouns='they/them', job='florist  and   baker', conflicts=['owes her sister money', ''], expect='ok', observe=PR),
        pair('npc.profile', 'profile.npc', who='Ari', age=12, expect='refused'),
        pair('npc.profile', 'profile.npc', src='model', who='Ari', age=40, expect='refused'),
        pair('npc.tried', 'profile.npcTried', who='Ari', expect='ok'),
        pair('npc.tried', 'profile.npcTried', who='Ari', expect='ok', observe=PR),
        pair('npc.profile', 'profile.npc', who='Ari', clear=True, expect='ok', observe=PR),
        pair('person.config', 'profile.peopleConfig', on=True, expect='ok'),
        pair('person.config', 'profile.peopleConfig', src='model', on=False, expect='refused'),
        pair('person.set', 'profile.person', who='Robin', age=31, pronouns='she/her', looks='tall, freckles', assumed=['looks'], expect='ok', observe=PR, note='set by the player: no longer assumed'),
        pair('person.set', 'profile.person', who='Robin', by='model', gender='woman', assumed=['gender'], expect='ok', observe=PR),
        pair('person.set', 'profile.person', who='Robin', notAssumed=['gender'], clear=['looks'], expect='ok', observe=PR),
        pair('person.set', 'profile.person', who='Robin', gender='other', expect='refused'),
        pair('person.set', 'profile.person', who='Robin', age=15, expect='refused'),
        pair('person.set', 'profile.person', src='model', who='Robin', age=30, expect='refused'),
        pair('person.tried', 'profile.personTried', who='Ari', expect='ok', observe=PR),
        pair('persona.suggest', 'profile.suggest', src='model', who='Robin', change='x', expect='refused', note='the pack is off'),
        pair('persona.config', 'profile.personaConfig', on=True, expect='ok', observe=PR, note='who is there now is the campaign\'s'),
        pair('persona.config', 'profile.personaConfig', src='model', on=False, expect='refused'),
        S(L('persona.set', who='Robin', **PERSONA), [V('profile.persona', {'who': 'Robin', **PERSONA})], expect='ok', observe=PR),
        pair('persona.set', 'profile.persona', who='Sam', core={'belief': ''}, expect='refused'),
        pair('persona.set', 'profile.persona', src='model', who='Robin', history=['x'], expect='refused'),
        pair('persona.tried', 'profile.personaTried', who='Ari', expect='ok', observe=PR),
        pair('persona.suggest', 'profile.suggest', src='model', who='Robin', change='Trusts Sam now', why='he kept his word', expect='ok', observe=PR),
        pair('persona.suggest', 'profile.suggest', src='model', who='Robin', change='trusts sam now', expect='ok', observe=PR, note='the same once'),
        pair('persona.suggest', 'profile.suggest', src='model', who='Robin', change='laughs more', expect='ok'),
        pair('persona.suggest', 'profile.suggest', src='model', who='Ari', change='x', expect='refused', note='no personality yet'),
        pair('persona.suggest', 'profile.suggest', src='model', who='Robin', change='', expect='refused'),
        pair('persona.answer', 'profile.answer', suggestion='ps1', answer='accept', expect='ok', observe=PR),
        pair('persona.answer', 'profile.answer', suggestion='ps2', answer='maybe', expect='refused'),
        pair('persona.answer', 'profile.answer', src='model', suggestion='ps2', answer='dismiss', expect='refused'),
        pair('persona.answer', 'profile.answer', suggestion='ps2', answer='accept', text='laughs at Sam\'s jokes', expect='ok', observe=PR),
        pair('persona.answer', 'profile.answer', suggestion='ps2', answer='dismiss', expect='refused'),
        pair('persona.set', 'profile.persona', who='Robin', clear=True, expect='ok', observe=PR),
        pair('npc.tried', 'profile.npcTried', who='Nobody', expect='refused'),
        pair('person.tried', 'profile.personTried', who='Nobody', expect='refused'),
        pair('persona.tried', 'profile.personaTried', who='Nobody', expect='refused'),
    ]},
]
family('profiles', ['npc.config', 'npc.profile', 'npc.tried', 'person.config', 'person.set', 'person.tried', 'persona.config', 'persona.set', 'persona.tried', 'persona.suggest', 'persona.answer'], profiles_)

TH = ['threads']
stories_ = [
    {'name': 'threads and continuity slips', 'steps': [
        pair('thread.add', 'story.thread', src='model', title='Who sent the letter', detail='no return address', kind='mystery', expect='ok', observe=TH),
        pair('thread.add', 'story.thread', src='model', title='who sent the letter', expect='refused'),
        pair('thread.add', 'story.thread', title=1984, expect='ok', observe=TH, note='a number is read as text'),
        pair('thread.add', 'story.thread', title='  ', expect='refused'),
        pair('thread.add', 'story.thread', src='model', title='The promise', detail='', expect='ok', observe=TH),
        S(L('thread.set', thread='Who sent the letter', status='done', detail='it was Ari'), [V('story.update', {'thread': 'Who sent the letter', 'status': 'done', 'detail': 'it was Ari'})], src='model', expect='ok', observe=TH),
        S(L('thread.set', thread='WHO  SENT THE LETTER', status='dropped'), [V('story.update', {'thread': 'WHO  SENT THE LETTER', 'status': 'dropped'})], src='model', expect='ok', observe=TH),
        S(L('thread.set', thread='the promise', status='paused'), [V('story.update', {'thread': 'the promise', 'status': 'paused'})], src='model', expect='refused'),
        S(L('thread.set', thread='nothing', status='done'), [V('story.update', {'thread': 'nothing', 'status': 'done'})], expect='refused'),
        S(L('thread.set', thread='the promise', title=''), [V('story.update', {'thread': 'the promise', 'title': ''})], expect='refused'),
        S(L('thread.set', thread='the promise', title='The broken promise', detail=''), [V('story.update', {'thread': 'the promise', 'title': 'The broken promise', 'detail': ''})], expect='ok', observe=TH),
        pair('thread.add', 'story.thread', src='model', title='who sent the letter', expect='ok', observe=TH, note='the old one is closed'),
        S(L('thread.set', thread='who sent the letter', status='done'), [V('story.update', {'thread': 'who sent the letter', 'status': 'done'})], expect='refused', note='two answer to it'),
        pair('slip.add', 'story.slip', src='model', said='the kettle is broken', truth='the kettle works', find='broken kettle', fix='kettle', expect='ok', observe=['slips']),
        pair('slip.add', 'story.slip', src='model', said='The kettle is broken', truth='x', expect='refused'),
        pair('slip.add', 'story.slip', src='model', said='Sam is in Paris', truth='Sam is at home', whole=True, expect='ok', observe=['slips']),
        pair('slip.add', 'story.slip', src='model', said='x', truth='', expect='refused'),
        pair('slip.add', 'story.slip', src='model', said='Ari wore red', truth='Ari wore green', find='red', fixed=True, expect='ok', observe=['slips']),
    ]},
    {'name': 'only the latest twenty slips', 'steps': [
        *[pair('slip.add', 'story.slip', src='model', said=f'slip {i}', truth=f'truth {i}', expect='ok') for i in range(22)],
        pair('slip.add', 'story.slip', src='model', said='slip 21', truth='x', expect='refused', observe=['slips']),
    ]},
]
family('stories', ['thread.add', 'thread.set', 'slip.add'], stories_)

CY = ['city']
def claim(src='user', legacy=None, **kw):
    ex = split(kw)
    v2 = {k: v for k, v in kw.items()}
    return S(L('world.claim', **(legacy or {}), **kw), [V('city.claim', {**v2, **{ {'_chat': 'chat', '_rank': 'rank'}[k]: v for k, v in (legacy or {}).items()}})], src=src, **ex)
world_ = [
    {'name': 'happenings, news and the city\'s life', 'steps': [
        place('Harbour'),
        pair('city.event', 'city.event', src='model', text='  The harbour bridge is closed for repairs.  ', place='Harbour', expect='ok', observe=CY),
        pair('city.event', 'city.event', src='model', text='The harbour bridge is closed for repairs.', expect='ok', observe=CY, note='the same words at the same time once'),
        pair('city.event', 'city.event', text='Fire at the mill.', place='Nowhere', expect='ok', observe=CY, note='an unknown place is left out'),
        pair('city.event', 'city.event', src='model', text='', expect='refused'),
        pair('city.event', 'city.event', src='world', text='A festival on the pier.', at='2025-12-31T20:00:00', **{'from': 'Night shift'}, expect='ok', observe=CY),
        pair('city.event', 'city.event', src='model', text='A parade.', at='2025-12-31T20:00:00', expect='ok', observe=CY, note='the story\'s own happen now'),
        pair('news.add', 'city.news', src='model', headline='Bakery wins a prize', text='The corner bakery took first place.', at='2025-01-01T00:00:00', place='Harbour', expect='ok', observe=CY, note='the story cannot backdate news'),
        pair('news.add', 'city.news', src='campaign', headline='Old mill sold', at='2025-11-02T09:30:00', expect='ok', observe=CY, note='in date order'),
        pair('news.add', 'city.news', src='model', text='Rain all week', expect='ok', observe=CY),
        pair('news.add', 'city.news', src='model', headline='Rain all week', text='x', expect='ok', observe=CY, note='the same headline once'),
        pair('news.add', 'city.news', src='world', headline='Ferry strike', **{'from': 'Night shift'}, expect='ok', observe=CY),
        pair('news.add', 'city.news', src='model', headline='  ', expect='refused'),
        pair('citylife.start', 'city.life', since='2026-08-26', rate=0.5, trips=['to the lake'], expect='ok', observe=CY, note='the Monday before; the rate kept within 0-0.3'),
        pair('citylife.start', 'city.life', since='2026-08-24T10:00', off=True, expect='ok', observe=CY),
        pair('citylife.start', 'city.life', since='next week', expect='refused'),
        pair('citylife.start', 'city.life', src='model', since='2026-08-24', expect='refused'),
    ]},
    {'name': 'scarce things in a shared world', 'steps': [
        claim(resource='Loft 4B', what='a lease', expect='ok', observe=CY),
        claim(src='model', resource='loft 4b', what='again', expect='ok', observe=CY, note='this story holds it already'),
        claim(src='world', legacy={'_chat': 'c2', '_rank': 3}, resource='Loft 4B', **{'from': 'Night shift'}, expect='refused', note='a conflict, never merged'),
        claim(resource='Loft 4B', release=True, expect='ok', observe=CY),
        claim(src='world', legacy={'_chat': 'c2', '_rank': 3}, resource='Loft 4B', **{'from': 'Night shift'}, expect='ok', observe=CY),
        claim(src='world', legacy={'_chat': 'c3', '_rank': 5}, resource='Loft 4B', **{'from': 'Day shift'}, expect='ok', observe=CY, note='published later: it takes it'),
        claim(src='world', legacy={'_chat': 'c2', '_rank': 4}, resource='Loft 4B', **{'from': 'Night shift'}, expect='ok', observe=CY, note='published before the holder\'s: settled already'),
        claim(src='world', legacy={'_chat': 'c2', '_rank': 6}, resource='Loft 4B', release=True, **{'from': 'Night shift'}, expect='refused', note='a release by a story that does not hold it'),
        claim(src='world', legacy={'_chat': 'c3', '_rank': 7}, resource='Loft 4B', release=True, **{'from': 'Day shift'}, expect='ok', observe=CY),
        claim(src='world', legacy={'_chat': 'c3', '_rank': 6}, resource='Loft 4B', **{'from': 'Day shift'}, expect='ok', observe=CY, note='a claim before its own release is let go already'),
        claim(src='model', resource='Plot 9', expect='ok'),
        claim(src='model', resource=' ', expect='refused'),
    ]},
]
family('world', ['city.event', 'news.add', 'world.claim', 'citylife.start'], world_)

TR2 = ['trips', 'people']
VAN = dict(id='van', name='Van', kind='vehicle', economy={'city': 20, 'highway': 25},
    stats=[{'id': 'fuel', 'name': 'Fuel', 'unit': 'gal', 'max': 15}, {'id': 'odometer', 'unit': 'mi'}],
    parts=[{'id': 'tyres', 'name': 'Tyres', 'by': 'miles', 'life': 10, 'symptom': 'the tyres are bald', 'failure': 'a tyre blows', 'failRate': 3},
           {'id': 'clutch', 'name': 'Clutch', 'by': 'miles', 'life': 100000, 'failure': 'the clutch is gone', 'blocks': True}])
def gx(lop, vop, src='user', **kw):
    ex = split(kw)
    return S(L(lop, **kw), [V(vop, dict(kw))], src=src, **ex)
travel_ = [
    {'name': 'the map, fares and trips', 'steps': [
        place('Harbour'), place('Hill'), place('Far Point'), place('Pier', parent='Harbour'), place('Cafe', parent='Harbour'), place('Garage', parent='Hill', kind='parking'), place('Flat', parent='Hill'),
        cadd('Sam', location='Pier', player=True), cadd('Robin', location='Pier'), cadd('Ari', location='Pier'),
        gx('account.add', 'money.account', name='Robin card', owner='Robin', cents=10000, expect='ok'),
        pair('travel.map', 'travel.map', coords={'Harbour': [0, 0], 'Hill': [3, 4], 'Far Point': [30, 40]}, road=5, local=0.8, fares={'bus': 300}, expect='ok', observe=['trips']),
        pair('travel.map', 'travel.map', src='model', road=2, expect='refused'),
        pair('travel.map', 'travel.map', coords={'Moon': [9, 9]}, expect='refused'),
        pair('travel', 'travel.go', src='model', who='Sam', to='Cafe', by='walk', expect='ok', observe=TR2, note='a hop inside the district'),
        pair('travel', 'travel.go', src='model', who='Sam and Robin', to='Flat', by='bus', expect='ok', observe=TR2 + ['accounts'], note='Robin pays both fares'),
        pair('travel', 'travel.go', src='model', who=['Sam', 'Robin'], to='Far Point', by='rideshare', payFrom='Robin', expect='ok', observe=TR2 + ['accounts']),
        pair('travel', 'travel.go', src='model', who='Ari', to='Far Point', by='Ferry', expect='ok', observe=TR2 + ['accounts'], note='nobody with an account: no fare'),
        pair('travel', 'travel.go', src='model', who='Ari', to='Nowhere', expect='refused'),
        pair('travel', 'travel.go', src='model', who='Nobody', to='Hill', expect='refused'),
        pair('travel', 'travel.go', src='model', who='', to='Hill', expect='refused'),
        pair('travel', 'travel.go', src='model', who='Ari', to='Hill', by='hovercraft', expect='refused'),
        pair('travel', 'travel.go', src='model', who='Ari', to='Hill', by='car', miles=5000, expect='ok', observe=TR2, note='miles kept within 3000'),
        cset('2026-01-02T08:00:00', expect='ok'),
        pair('travel', 'travel.go', src='model', who='Ari', to='Pier', by='bike', expect='ok', observe=['trips'], note='rush hour does not slow a bike'),
        pair('travel', 'travel.go', src='model', who='Ari', to='Hill', by='car', expect='ok', observe=['trips'], note='but a car'),
    ]},
    {'name': 'a van that burns fuel and wears', 'steps': [
        place('Harbour'), place('Hill'), place('Garage', parent='Hill', kind='parking'), place('Flat', parent='Hill'), place('Pier', parent='Harbour'),
        cadd('Sam', location='Pier', player=True),
        pair('travel.map', 'travel.map', coords={'Harbour': [0, 0], 'Hill': [3, 4]}, expect='ok'),
        gx('gear.define', 'gear.define', **VAN, expect='ok'),
        item('Van', at='Pier'), item('Toaster', at='Pier'),
        gx('gear.fit', 'gear.fit', item='Van', profile='van', stats={'fuel': 1, 'odometer': 1000}, parts={'tyres': 9}, expect='ok'),
        pair('travel', 'travel.go', src='model', who='Sam', to='Flat', by='Toaster', expect='refused', note='not a vehicle'),
        pair('travel', 'travel.go', src='model', who='Sam', to='Flat', by='Van', expect='ok', observe=TR2 + ['gear', 'items'], note='parked in the garage'),
        pair('travel', 'travel.go', src='model', who='Sam', to='Pier', by='Van', miles=40, expect='refused', note='not enough fuel'),
        gx('gear.fill', 'gear.fill', item='Van', expect='ok'),
        pair('travel', 'travel.go', src='model', who='Sam', to='Pier', by='Van', expect='ok', observe=TR2 + ['gear', 'items']),
        S(L('char.move', char='Sam', to='Flat'), [V('place.move', {'actor': 'Sam', 'to': 'Flat'})], expect='ok'),
        pair('travel', 'travel.go', src='model', who='Sam', to='Pier', by='Van', expect='refused', note='the van is at the pier'),
        S(L('char.move', char='Sam', to='Pier'), [V('place.move', {'actor': 'Sam', 'to': 'Pier'})], expect='ok'),
        gx('gear.set', 'gear.update', item='Van', part='clutch', failed=True, expect='ok'),
        pair('travel', 'travel.go', src='model', who='Sam', to='Flat', by='Van', expect='refused', note='the clutch is gone'),
    ]},
]
family('travel', ['travel.map', 'travel'], travel_)

FP = ['floorplans']
def sq(x, y=0, w=4, h=4): return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
def fplan(src='user', **kw):
    ex = split(kw)
    return S(L('plan.set', **kw), [V('floorplan.set', dict(kw))], src=src, **ex)
FLAT = dict(building='Flat', levels=[{'id': 'g', 'name': 'Ground'}, {'id': 1}], entrance='Hall',
    rooms={'Hall': {'polygon': sq(0)}, 'Kitchen': {'polygon': sq(4), 'capacity': 900}, 'Bedroom': {'level': '1', 'polygon': sq(0), 'private': True}},
    anchors={'Sofa': {'room': 'Hall', 'at': [1.234, 1], 'kind': 'seat'}, 'Counter': {'room': 'Kitchen', 'at': [5, 1], 'kind': 'shelf'}},
    portals=[{'kind': 'door', 'between': ['Hall', 'Kitchen'], 'at': [4, 2]}, {'kind': 'stairs', 'between': ['Hall', 'Bedroom'], 'at': [1, 3], 'private': True}],
    underlay={'url': 'plan.png', 'calibration': {'scale': 2, 'offset': [1, 1]}})
plans_ = [
    {'name': 'a building\'s plan', 'steps': [
        place('Flat'), place('Hall', parent='Flat'), place('Kitchen', parent='Flat'), place('Bedroom', parent='Flat'), place('Sofa', parent='Hall'), place('Counter', parent='Kitchen'), place('Shed'),
        door('Hall', 'Kitchen', expect='ok'),
        fplan(**FLAT, expect='ok', observe=FP),
        fplan(src='model', **FLAT, expect='refused'),
        fplan(**{**FLAT, 'rooms': {**FLAT['rooms'], 'Kitchen': {'polygon': [[4, 0], [8, 4], [8, 0], [4, 4]]}}}, expect='refused', note='an outline that crosses itself'),
        fplan(**{**FLAT, 'rooms': {**FLAT['rooms'], 'Kitchen': {'polygon': [[4, 0], [5, 0], [6, 0]]}}}, expect='refused', note='no area'),
        fplan(**{**FLAT, 'anchors': {'Sofa': {'room': 'Hall', 'at': [9, 9]}}}, expect='refused', note='drawn outside its room'),
        fplan(**{**FLAT, 'anchors': {'Sofa': {'room': 'Kitchen', 'at': [5, 1]}}}, expect='refused', note='not in that room in the story'),
        fplan(**{**FLAT, 'portals': [{'kind': 'window', 'between': ['Hall', 'Kitchen'], 'at': [4, 2]}, FLAT['portals'][1]]}, expect='refused', note='a window does not let you in'),
        fplan(**{**FLAT, 'portals': [FLAT['portals'][0], {'kind': 'door', 'between': ['Hall', 'Bedroom'], 'at': [1, 3]}]}, expect='refused', note='a door between levels, and not in the story'),
        fplan(**{**FLAT, 'portals': [{'kind': 'hatch', 'between': ['Hall', 'Kitchen'], 'at': [4, 2]}]}, expect='refused'),
        fplan(**{**FLAT, 'underlay': {'url': 'plan.png'}}, expect='refused', note='a picture alone is not the geometry'),
        fplan(**{**FLAT, 'levels': []}, expect='refused'),
        fplan(**{**FLAT, 'rooms': {**FLAT['rooms'], 'Garden': {'polygon': sq(9)}}}, expect='refused', note='an unknown place'),
        fplan(building='Shed', levels=[{'name': 'Only'}], rooms={'Shed': {'polygon': sq(0, 0, 2, 2)}}, expect='ok', observe=FP, note='level ids from their order'),
        fplan(building='Flat', remove=True, expect='ok', observe=FP),
        fplan(building='Nowhere', remove=True, expect='refused'),
    ]},
]
family('plans', ['plan.set'], plans_)

HR = ['hours']
def hset(place_, hours, src='user', **kw):
    return S(L('place.set', place=place_, hours=hours), [V('hours.set', {'place': place_, 'hours': hours})], src=src, **kw)
hours_ = [
    {'name': 'opening hours as people write them', 'steps': [
        place('Cafe'), place('Bar'), place('Shop'), place('Club'), place('Office'), place('Depot'), place('Kiosk'),
        hset('Cafe', '07:00–17:00 weekdays', expect='ok', observe=HR),
        hset('Bar', '16–01', src='model', expect='ok', observe=HR),
        hset('Shop', 'mon-fri 9-17; sat 10-14', expect='ok', observe=HR),
        hset('Club', '24h', expect='ok'), hset('Office', 'Private', expect='ok'), hset('Depot', 'closed', expect='ok'),
        hset('Kiosk', 'whenever', expect='refused'),
        hset('Kiosk', '25-30', expect='refused'),
        hset('Nowhere', '24h', expect='refused'),
        hset('Kiosk', '10 – 18 weekends', expect='ok', observe=HR),
        adv(60 * 8, expect='ok', observe=HR, note='5 PM on a Thursday'),
        adv(60 * 9, expect='ok', observe=HR, note='2 AM on Friday'),
        cset('2026-01-03T12:00:00', expect='ok', observe=HR, note='Saturday noon'),
        hset('Club', '', expect='ok', observe=HR),
        S(L('place.remove', place='Depot'), [V('place.remove', {'place': 'Depot'})], expect='ok', observe=HR),
    ]},
]
family('hours', ['place.set'], hours_)

EN = ['encounters', 'residents']
def enc(src='user', **kw):
    ex = split(kw)
    return S(L('encounter.config', **kw), [V('encounter.config', dict(kw))], src=src, **ex)
def eend(src='user', **kw):
    ex = split(kw)
    return S(L('encounter.end', **kw), [V('encounter.end', dict(kw))], src=src, **ex)
def epass(**kw): return S({'op': '@encounters'}, [V('encounter.pass', {})], src='campaign', **kw)
POOL = {'first': ['Mara'], 'last': ['Holt'], 'looks': ['tall, short dark hair', 'freckled'], 'styles': ['a leather jacket'], 'manners': ['dry humour'], 'reasons': ['Out with a friend who left early.', 'Celebrating a new job.'],
        'jobs': ['nurse', 'architect'], 'interests': ['live music', 'old films', 'climbing', 'board games', 'cooking'], 'limits': ['no phones out', 'nothing in public']}
encounters_ = [
    {'name': 'a chance meeting at a bar', 'steps': [
        place('Street'), place('Blue Bar', kind='bar'), place('Booth', parent='Blue Bar'), place('Jazz Club', kind='club'),
        hset('Jazz Club', '20–02', expect='ok'),
        cadd('Sam', location='Street', player=True), cadd('Robin', location='Street'),
        enc(id='bar', kinds=['Bar'], chance=1, needs=['Robin'], drawnTo=[{'who': 'Sam', 'from': 30}, {'who': 'Robin'}], ages=[25, 30], interestsPick=3, limitsPick=9, pool=POOL, note='Keep it light.', expect='ok', observe=['encounters']),
        enc(src='model', id='bar', kinds=['bar'], pool=POOL, expect='refused'),
        enc(id='x', kinds=['bar'], pool={'last': ['Holt']}, expect='refused'),
        enc(id='x', pool=POOL, expect='refused', note='say where'),
        enc(id='x', kinds=['bar'], ages=[18, 30], pool=POOL, expect='refused'),
        enc(id='x', places=['Moon'], pool=POOL, expect='refused'),
        enc(id='x', kinds=['bar'], needs=['Nobody'], pool=POOL, expect='refused'),
        enc(id='club', places=['Jazz Club'], chance=7, pool=POOL, expect='ok', observe=['encounters'], note='chance kept within 0-1'),
        epass(expect='ok', observe=['encounters'], note='out on the street: nothing'),
        move('Sam', 'Booth', expect='ok'), epass(expect='ok', observe=['encounters'], note='Robin is not there yet'),
        move('Robin', 'Booth', expect='ok'), epass(expect='ok', observe=EN, note='one roll for this visit: someone is there'),
        epass(expect='ok', observe=['encounters'], note='no second roll'),
        eend(src='model', expect='refused'),
        eend(who='Nobody', expect='refused'),
        cadd('Mara Holt', location='Booth', expect='ok'),
        move('Sam', 'Street', expect='ok'), move('Robin', 'Street', expect='ok'), move('Mara Holt', 'Street', expect='ok'),
        epass(expect='ok', observe=['encounters'], note='she came along'),
        eend(expect='refused', note='nothing going on'),
        move('Sam', 'Jazz Club', expect='ok'), epass(expect='ok', observe=['encounters'], note='the club is closed at this hour'),
        adv(60 * 11, expect='ok'), epass(expect='ok', observe=['encounters'], note='open now: it rolls'),
        move('Sam', 'Blue Bar', expect='ok'), move('Robin', 'Blue Bar', expect='ok'), epass(expect='ok', observe=EN, note='a new visit: another stranger, another name'),
        eend(who='mara holt', expect='refused', note='not her'),
        eend(expect='ok', observe=['encounters']),
        move('Sam', 'Street', expect='ok'), epass(expect='ok', observe=['encounters']),
        enc(id='club', off=True, expect='ok', observe=['encounters']),
    ]},
]
family('encounters', ['encounter.config', 'encounter.end'], encounters_)

# ---- media: outlets, projects and sales; the gallery ----
def M(lop, vop, src='user', **kw):
    ex = split(kw)
    return S(L(lop, **kw), [V(vop, dict(kw))], src=src, **ex)
OU, PR2, GA = ['outlets'], ['projects'], ['gallery']
outlets_ = [
    {'name': 'platforms, projects, sales and payouts', 'steps': [
        place('Home'), cadd('Sam', location='Home', player=True), cadd('Robin', location='Home'),
        gx('account.add', 'money.account', name='Checking', owner='Sam', cents=0, expect='ok'),
        M('outlet.add', 'media.outlet', name='Fansite', feePct=20, holdHours=48, payoutAccount='Checking', priceCents=1500, metrics={'followers': 10}, suggested=['price'], detail='a fan site', expect='ok', observe=OU),
        M('outlet.add', 'media.outlet', src='model', name='Other', expect='refused'),
        M('outlet.add', 'media.outlet', name='fansite', expect='refused'),
        M('outlet.add', 'media.outlet', name='Bad', feePct=150, expect='refused'),
        M('outlet.add', 'media.outlet', name='Bad', payoutAccount='Nowhere', expect='refused'),
        M('outlet.add', 'media.outlet', name='Bad', suggested=['tip'], expect='refused'),
        M('outlet.add', 'media.outlet', name='Clips', settleHour=9, minPayoutCents=5000, holdHours=24, payoutAccount='Checking', priceCents=1000, expect='ok'),
        M('outlet.add', 'media.outlet', name='Tips jar', priceCents=2000, expect='ok'),
        M('outlet.set', 'media.outletUpdate', src='model', outlet='Fansite', priceCents=1200, handle='@sam', expect='ok', observe=OU),
        M('outlet.set', 'media.outletUpdate', src='model', outlet='Fansite', feePct=5, expect='refused'),
        M('outlet.set', 'media.outletUpdate', src='model', outlet='Fansite', suggested=False, expect='refused'),
        M('outlet.set', 'media.outletUpdate', outlet='Fansite', registered=True, expect='ok', observe=OU),
        M('outlet.set', 'media.outletUpdate', outlet='Fansite', settleHour='', expect='refused', observe=OU, differs='v1 takes null for no settle hour and refuses ""; v2 takes "" (an explicit null is refused everywhere)', v2expect='ok'),
        M('outlet.set', 'media.outletUpdate', outlet='Fansite', subPriceCents=999, expect='refused'),
        M('outlet.set', 'media.outletUpdate', outlet='Nowhere', handle='x', expect='refused'),
        M('outlet.metric', 'media.metric', src='model', outlet='Fansite', key='Followers', delta=5, expect='ok', observe=OU),
        M('outlet.metric', 'media.metric', src='model', outlet='Fansite', key='likes', value=40, expect='ok'),
        M('outlet.metric', 'media.metric', src='model', outlet='Fansite', key='Bad Name!', value=1, expect='refused'),
        M('outlet.metric', 'media.metric', src='model', outlet='Clips', key='views', value=1, expect='refused', note='not registered'),
        M('project.add', 'media.project', src='model', title='Beach Day', participants=['Sam', 'Robin'], notes='golden hour', expect='ok', observe=PR2),
        M('project.add', 'media.project', title='beach day', expect='refused'),
        M('project.add', 'media.project', src='model', title='Beach day take 2', expect='ok', observe=PR2, note='the same project, named another way'),
        M('project.add', 'media.project', title='Late', stage='released', expect='refused'),
        M('project.add', 'media.project', title='Late', participants=['Nobody'], expect='refused'),
        M('project.add', 'media.project', title='Late', deal='Nope', expect='refused'),
        M('project.set', 'media.projectUpdate', src='model', project='Beach Day', priceCents=900, access='ppv', script='a walk, a swim', stage='editing', expect='ok', observe=PR2),
        M('project.set', 'media.projectUpdate', project='Beach Day', access='bogus', expect='refused'),
        M('project.set', 'media.projectUpdate', project='Beach Day', stage='recording', expect='refused'),
        M('project.set', 'media.projectUpdate', project='Beach Day', stage='released', expect='refused'),
        M('project.asset', 'media.asset', src='model', project='Beach Day', kind='edit', label='Rough cut', expect='ok'),
        M('project.asset', 'media.asset', project='Beach Day', kind='edit', expect='refused'),
        M('project.record', 'media.record', src='model', project='Beach Day', on=True, expect='ok', observe=PR2),
        M('project.record', 'media.record', src='model', project='Beach Day', on=True, expect='refused'),
        adv(30, expect='ok'),
        M('project.record', 'media.record', src='model', project='Beach Day', expect='ok', observe=PR2 + GA, note='a take, and the footage on the camera'),
        M('project.record', 'media.record', src='model', project='Beach Day', expect='refused'),
        M('project.record', 'media.record', src='model', project='night-swim', on=True, expect='ok', observe=PR2, note='a project that did not exist yet'),
        M('project.release', 'media.release', src='model', project='Night Swim', outlet='Fansite', expect='refused', note='still recording'),
        M('project.release', 'media.release', src='model', project='Beach Day', outlet='Clips', handle='@clips', expect='ok', observe=PR2 + OU + GA, note='posting registers the account'),
        M('project.release', 'media.release', src='model', project='Beach Day', outlet='Fansite', expect='refused'),
        M('project.set', 'media.projectUpdate', src='model', project='Beach Day', title='Another', expect='refused'),
        M('project.set', 'media.projectUpdate', src='model', project='Beach Day', access='subscribers', expect='refused'),
        M('project.set', 'media.projectUpdate', project='Beach Day', title='Beach Day!', priceCents=1100, expect='ok', observe=PR2),
        M('sale.record', 'media.sale', src='model', project='Beach Day!', count=3, expect='ok', observe=OU + PR2),
        M('sale.record', 'media.sale', src='model', outlet='Fansite', count=2, priceCents=500, memo='tips', expect='ok'),
        M('sale.record', 'media.sale', src='model', project='Night Swim', expect='refused'),
        M('sale.record', 'media.sale', src='model', outlet='Fansite', priceCents=0, expect='refused'),
        M('sale.record', 'media.sale', src='model', outlet='Tips jar', count=1, expect='ok'),
        M('outlet.payout', 'media.payout', src='model', outlet='Fansite', expect='refused', note='nothing has cleared'),
        adv(60 * 49, expect='ok', observe=OU + ['accounts'], note='Fansite pays as each sale clears; Clips at 9 AM from $50'),
        M('sale.record', 'media.sale', src='model', project='Beach Day!', count=2, expect='ok'),
        cset('2026-01-06T10:00:00', expect='ok', observe=OU + ['accounts'], note='$55 cleared on Clips: paid at 9 AM'),
        M('outlet.payout', 'media.payout', outlet='Tips jar', expect='refused', note='no payout account'),
        M('outlet.set', 'media.outletUpdate', outlet='Tips jar', payoutAccount='Checking', expect='ok'),
        M('outlet.payout', 'media.payout', src='model', outlet='Tips jar', expect='ok', observe=OU + ['accounts']),
    ]},
]
family('outlets', ['outlet.add', 'outlet.set', 'outlet.metric', 'outlet.payout', 'project.add', 'project.set', 'project.asset', 'project.record', 'project.release', 'sale.record'], outlets_)

gallery_ = [
    {'name': 'photos, videos and every copy', 'steps': [
        place('Home'), cadd('Sam', location='Home', player=True), cadd('Robin', location='Home'),
        item('Phone', carriedBy='Sam', owner='Sam'), item('Laptop', at='Home', owner='Robin'), item('Thumb drive', at='Home'),
        pair('resident.add', 'resident.add', name='Nina Hale', expect='ok'),
        M('media.add', 'media.add', src='model', kind='photo', title='Sunset', by='Sam', expect='ok', observe=GA),
        M('media.add', 'media.add', src='model', kind='video', title='Dance', by='Sam and Robin', shows='Robin', on='Laptop', minutes=3.4, purpose='channel', detail='in the kitchen', expect='ok', observe=GA),
        M('media.add', 'media.add', src='model', kind='audio', title='Voice note', holder='Nina', on="Nina's phone", expect='ok', observe=GA),
        M('media.add', 'media.add', src='model', title='Selfie', expect='ok', observe=GA, note='by the player, on their phone'),
        M('media.add', 'media.add', src='model', kind='hologram', title='x', expect='refused'),
        M('media.add', 'media.add', src='model', title=' ', expect='refused'),
        M('media.add', 'media.add', src='model', title='x', purpose='secret', expect='refused'),
        M('media.add', 'media.add', src='model', title='x', project='Nope', expect='refused'),
        M('media.add', 'media.add', src='model', title='sunset', expect='refused', note='already recorded'),
        M('media.set', 'media.update', src='model', media='Selfie', title='Selfie at home', purpose='other', shows='Robin, Nina', expect='ok', observe=GA),
        M('media.set', 'media.update', media='Selfie at home', purpose='secret', expect='refused'),
        M('media.set', 'media.update', media='Selfie at home', title='', expect='refused'),
        M('media.copy', 'media.copy', src='model', media='Sunset', to='Laptop', expect='ok', observe=GA),
        M('media.copy', 'media.copy', src='model', media='Sunset', to='Laptop', expect='refused'),
        M('media.copy', 'media.copy', src='model', media='Sunset', to="Robin's tablet", expect='ok'),
        M('media.copy', 'media.copy', src='model', media='Sunset', to='Thumb drive', move=True, expect='refused'),
        M('media.copy', 'media.copy', src='model', media='Sunset', to='Thumb drive', from_='x', expect='refused') if False else M('media.copy', 'media.copy', src='model', media='Sunset', to='Thumb drive', **{'from': 'Thumb drive'}, move=True, expect='refused'),
        M('media.copy', 'media.copy', src='model', media='Sunset', to='Thumb drive', **{'from': 'Laptop'}, move=True, expect='ok', observe=GA),
        M('media.send', 'media.send', src='model', media='Sunset', to='Robin', caption='look!', expect='ok', observe=GA + ['texts']),
        M('media.send', 'media.send', src='model', media='Sunset', to='Robin', caption='look!', expect='refused', note='that text was already sent'),
        M('media.send', 'media.send', src='model', media='Sunset', **{'from': 'Robin'}, to='Robin', expect='refused'),
        M('media.send', 'media.send', src='model', media='Voice note', **{'from': 'Nina'}, to='Sam', via='airdrop', expect='ok', observe=GA),
        M('media.send', 'media.send', src='model', media='Dance', **{'from': 'Nina'}, to='Sam', via='airdrop', expect='refused', note='she has no copy'),
        M('media.send', 'media.send', src='model', media='Sunset', to='Robin', via='pigeon', expect='refused'),
        M('media.send', 'media.send', src='model', media='Sunset', to='Ola', via='email', expect='ok', observe=GA),
        M('media.upload', 'media.upload', src='model', media='Dance', to='Cloud', public=True, expect='ok', observe=GA),
        M('media.upload', 'media.upload', src='model', media='Dance', to='Cloud', expect='refused'),
        M('media.delete', 'media.delete', src='model', media='Sunset', **{'from': 'Thumb drive'}, expect='ok', observe=GA),
        M('media.delete', 'media.delete', src='model', media='Sunset', **{'from': 'Thumb drive'}, expect='refused'),
        M('media.delete', 'media.delete', src='model', media='Sunset', all=True, expect='ok', observe=GA),
        M('media.delete', 'media.delete', src='model', media='Sunset', all=True, expect='refused'),
        M('media.copy', 'media.copy', src='model', media='Sunset', to='Laptop', expect='refused'),
        M('media.upload', 'media.upload', src='model', media='Sunset', to='Cloud', expect='refused'),
        M('media.delete', 'media.delete', src='model', media='Nope', all=True, expect='refused'),
    ]},
]
family('gallery', ['media.add', 'media.set', 'media.copy', 'media.send', 'media.upload', 'media.delete'], gallery_)

AU = ['outlets', 'projects']
audience_ = [
    {'name': 'releases find an audience; subscribers renew', 'steps': [
        place('Home'), cadd('Sam', location='Home', player=True), cadd('Robin', location='Home'),
        item('Camera', carriedBy='Sam', owner='Sam'), item('Mic', carriedBy='Sam', owner='Sam'),
        gx('account.add', 'money.account', name='Checking', owner='Sam', cents=0, expect='ok'),
        M('outlet.add', 'media.outlet', name='Fansite', feePct=20, holdHours=24, payoutAccount='Checking', priceCents=1500, registered=True, metrics={'followers': 200, 'subscribers': 40}, expect='ok'),
        M('outlet.add', 'media.outlet', name='Clips', priceCents=900, expect='ok'),
        M('audience.config', 'media.audience', outlet='Fansite', discovery=400, halfLife=24, subReach=0.6, subPriceCents=999, churnPerPost=0.02, churnFloor=0.05, churnIdle=0.3, ppvFatigue=0.5, expect='ok', observe=OU),
        M('audience.config', 'media.audience', src='model', outlet='Fansite', discovery=10, expect='refused'),
        M('audience.config', 'media.audience', outlet='Nowhere', discovery=10, expect='refused'),
        M('audience.config', 'media.audience', outlet='Fansite', reach=-1, expect='refused'),
        M('audience.config', 'media.audience', outlet='Fansite', halfLife=0, expect='refused'),
        M('audience.config', 'media.audience', outlet='Clips', expect='ok'),
        M('audience.config', 'media.audience', outlet='Clips', off=True, expect='ok', observe=OU),
        M('kit.set', 'media.kit', item='Camera', role='camera', grade=8, expect='ok', observe=['kit']),
        M('kit.set', 'media.kit', item='Mic', role='audio', grade=6, expect='ok'),
        M('kit.set', 'media.kit', item='Mic', role='voice', grade=6, expect='refused'),
        M('kit.set', 'media.kit', item='Mic', role='audio', grade=11, expect='refused'),
        M('kit.set', 'media.kit', item='Tripod', role='light', grade=5, expect='refused'),
        M('kit.set', 'media.kit', src='model', item='Mic', role='audio', grade=9, expect='refused'),
        M('project.add', 'media.project', src='model', title='Beach Day', expect='ok'),
        M('project.add', 'media.project', src='model', title='Night Swim', access='subscribers', expect='ok') if False else M('project.add', 'media.project', src='model', title='Night Swim', expect='ok'),
        M('project.add', 'media.project', src='model', title='Kitchen', expect='ok'),
        M('project.quality', 'media.quality', src='model', project='Beach Day', quality=7, expect='ok', observe=PR2, note='the gear adds its points'),
        M('project.quality', 'media.quality', src='model', project='Beach Day', quality=9, expect='refused'),
        M('project.quality', 'media.quality', project='Night Swim', quality=9.5, gear=2, expect='ok', observe=PR2),
        M('project.quality', 'media.quality', project='Night Swim', quality=11, expect='refused'),
        M('project.quality', 'media.quality', project='Nope', quality=5, expect='refused'),
        M('project.release', 'media.release', src='model', project='Beach Day', outlet='Fansite', expect='ok', observe=PR2),
        M('project.quality', 'media.quality', project='Beach Day', quality=5, expect='refused'),
        adv(60 * 6, expect='ok', observe=AU),
        M('project.release', 'media.release', project='Night Swim', outlet='Fansite', access='subscribers', expect='ok', observe=PR2),
        adv(60 * 30, expect='ok', observe=AU + ['accounts']),
        M('project.release', 'media.release', src='model', project='Kitchen', outlet='Fansite', priceCents=1200, expect='ok', observe=PR2, note='a third release in a week: fewer strangers, subscribers buy less'),
        adv(60 * 24 * 4, expect='ok', observe=AU + ['accounts']),
        adv(60 * 24 * 31, expect='ok', observe=AU + ['accounts'], note='renewals, with churn'),
        adv(60 * 24 * 62, expect='ok', observe=AU + ['accounts'], note='two more renewals with nothing new for subscribers'),
        M('kit.set', 'media.kit', item='Camera', off=True, expect='ok', observe=['kit']),
    ]},
]
family('audience', ['audience.config', 'project.quality', 'kit.set'], audience_)

def cpass(**kw): return S({'op': '@cameras'}, [V('media.cameras', {})], src='campaign', **kw)
def wear_(item_, **kw):
    ex = split(kw)
    return S({'op': 'wear.set', 'item': item_, **kw}, [V('clothing.wear', {'item': item_, **kw})], src='user', **ex)
def light_(lt, **kw): return S(L('light.set', light=lt, place='Bedroom'), [V('environment.light', {'light': lt, 'place': 'Bedroom'})], src='user', **kw)
def fact_(text, **kw):
    ex = split(kw)
    return S(L('fact.add', text=text, **kw), [V('knowledge.add', {'text': text, **kw})], src='user', **ex)
def contact_(a, b, kind, **kw):
    ex = split(kw)
    return S(L('contact.set', a=a, b=b, kind=kind, **kw), [V('touch.set', {'a': a, 'b': b, 'kind': kind, **kw})], src='user', **ex)
CM = ['cameras']
cameras_ = [
    {'name': 'framing, takes, stills and clips', 'steps': [
        place('Flat', kind='apartment'), place('Bedroom', 'Flat'), place('Hall', 'Flat'),
        cadd('Sam', location='Bedroom', player=True), cadd('Robin', location='Bedroom'), cadd('Ola', location='Bedroom'),
        item('Phone', carriedBy='Sam', owner='Sam'), item('Jeans', wornBy='Robin'), item('Sweater', wornBy='Ola'),
        fact_("Robin's tattoos: a rose on the left forearm, a swallow on the ribs", expect='ok'),
        M('outlet.add', 'media.outlet', name='Fansite', expect='ok'),
        M('project.add', 'media.project', src='model', title='Bedroom tape', participants=['Robin'], expect='ok'),
        M('camera.set', 'media.camera', src='model', camera='Tripod', place='Bedroom', target='Robin', shot='medium', project='Bedroom tape', expect='ok', observe=CM),
        M('camera.set', 'media.camera', src='model', camera='Tripod', on=True, expect='ok', observe=CM + PR2, note='starts the take'),
        cpass(expect='ok', observe=PR2, note='Robin in frame, chest bare'),
        pos('Ola', to='Robin', distance='close', facing='away', expect='ok'),
        cpass(expect='ok', observe=PR2, note='Ola close to Robin: in a medium shot, face away'),
        light_('dim', expect='ok'),
        cpass(expect='ok', observe=PR2),
        adv(20, expect='ok'),
        M('camera.set', 'media.camera', src='model', camera='Tripod', on=False, expect='ok', observe=CM + PR2 + GA, note='the take, on the tripod'),
        M('camera.set', 'media.camera', src='model', camera='Tripod', shot='aerial', expect='refused'),
        M('camera.set', 'media.camera', src='model', camera='Tripod', project='Nope', expect='refused'),
        M('camera.set', 'media.camera', src='model', camera='Ghost', remove=True, expect='refused'),
        M('camera.set', 'media.camera', src='model', camera=' ', expect='refused'),
        M('camera.set', 'media.camera', src='model', camera='Tripod', holder='Nobody', expect='refused'),
        light_('lit', expect='ok'),
        M('camera.set', 'media.camera', src='model', camera="Sam's phone", holder='Sam', target='Robin', shot='close', photo=True, expect='ok', observe=CM + GA, note='a still of Robin'),
        M('camera.set', 'media.camera', src='model', camera="Sam's phone", shot='wide', photo=True, title='Everyone', expect='ok', observe=GA),
        M('camera.set', 'media.camera', src='model', camera='Handycam', holder='Robin', target='Ola', expect='ok', observe=CM, note='readied, never said to start'),
        contact_('Ola', 'Sam', 'hug', expect='ok'),
        M('camera.set', 'media.camera', src='model', camera='Handycam', target='Sam', shot='medium', expect='ok', observe=CM),
        adv(15, expect='ok'),
        M('camera.set', 'media.camera', src='model', camera='Handycam', on=False, expect='ok', observe=CM + GA, note='the clip ran from when it was readied'),
        M('camera.set', 'media.camera', src='model', camera="Sam's phone", shot='selfie', on=True, expect='ok', observe=CM),
        cpass(expect='ok', observe=CM),
        move('Sam', 'Hall', expect='ok'),
        cpass(expect='ok', observe=CM + GA, note='a handheld clip stops when its holder leaves the room'),
        M('project.release', 'media.release', project='Bedroom tape', outlet='Fansite', expect='ok'),
        M('camera.set', 'media.camera', src='model', camera='Tripod', on=True, expect='refused', note='a released project'),
        M('camera.set', 'media.camera', camera='Tripod', project='', place='Hall', on=True, expect='ok', observe=CM),
        adv(5, expect='ok'),
        M('camera.set', 'media.camera', camera='Tripod', on=False, title='Empty hall', expect='ok', observe=CM + GA, note='a clip with no project'),
        M('camera.set', 'media.camera', camera='Tripod', remove=True, expect='ok', observe=CM),
    ]},
]
family('cameras', ['camera.set'], cameras_)

SO = ['socials']
SITES = [{'name': 'Forum A', 'reach': 2, 'buy': 0.5, 'limitPerWeek': 2, 'aliases': ['the A board'], 'account': {'reach': 0.5, 'grow': 0.05}},
         {'name': 'Board B', 'reach': 0.5, 'sub': 3, 'note': 'small, loyal'}, {'name': 'Anon C', 'accounts': False}]
ADS = [{'id': 'boost', 'name': 'Feed boost', 'costCents': 2500, 'views': 300, 'buy': 2}, {'id': 'big', 'name': 'Front page', 'costCents': 90000, 'views': 5000},
       {'id': 'liveboost', 'name': 'Live boost', 'costCents': 1000, 'views': 50, 'live': True, 'minutes': 20}]
marketing_ = [
    {'name': 'posts, accounts, bans and paid ads', 'steps': [
        place('Home'), cadd('Sam', location='Home', player=True),
        gx('account.add', 'money.account', name='Checking', owner='Sam', cents=10000, expect='ok'),
        M('outlet.add', 'media.outlet', name='Fansite', feePct=20, holdHours=24, payoutAccount='Checking', priceCents=1500, registered=True, metrics={'followers': 100}, expect='ok'),
        M('outlet.add', 'media.outlet', name='Other', expect='ok'),
        M('audience.config', 'media.audience', outlet='Fansite', discovery=100, promoViews=200, promoFatigue=0.5, expect='ok'),
        M('marketing.config', 'media.marketing', outlet='Fansite', sites=SITES, ads=ADS, default={'follow': 2}, phrases={'post': ['{title} on {handle} via {site}']}, expect='ok', observe=OU),
        M('marketing.config', 'media.marketing', src='model', outlet='Fansite', sites=[], expect='refused'),
        M('marketing.config', 'media.marketing', outlet='Other', sites='Forum A', expect='refused'),
        M('marketing.config', 'media.marketing', outlet='Other', sites=[{'note': 'x'}], expect='refused'),
        M('marketing.config', 'media.marketing', outlet='Other', sites=[{'name': 'X', 'reach': -1}], expect='refused'),
        M('marketing.config', 'media.marketing', outlet='Other', sites=[{'name': 'X', 'account': {'grow': 2}}], expect='refused'),
        M('marketing.config', 'media.marketing', outlet='Other', ads=[{'name': 'X'}], expect='refused'),
        M('marketing.config', 'media.marketing', outlet='Other', ads=[{'id': 'x', 'name': 'X', 'costCents': 0, 'views': 5}], expect='refused'),
        M('marketing.config', 'media.marketing', outlet='Other', phrases={'post': [1]}, expect='refused'),
        M('marketing.config', 'media.marketing', outlet='Other', sites=[{'name': 'X'}], expect='ok'),
        M('marketing.config', 'media.marketing', outlet='Other', off=True, expect='ok', observe=OU),
        M('outlet.set', 'media.outletUpdate', src='model', outlet='Fansite', autoPromote=['the sites on our list'], expect='refused'),
        M('outlet.set', 'media.outletUpdate', src='model', outlet='Fansite', autoPromote=['Forum A', 'Board B'], expect='ok'),
        M('social.join', 'media.social', src='model', site='Nowhere', expect='refused'),
        M('social.join', 'media.social', src='model', site='Anon C', expect='refused'),
        M('social.join', 'media.social', src='model', site='forum a', handle='@sam', expect='ok', observe=SO),
        M('social.join', 'media.social', src='model', site='Forum A', handle='Sam', expect='ok', observe=SO, note='the same account again: nothing new'),
        M('social.join', 'media.social', src='model', site='Forum A', handle='@other', expect='refused'),
        M('social.join', 'media.social', src='model', site='Board B', followers=50, expect='refused'),
        M('social.join', 'media.social', site='Board B', handle='@samb', followers=80, expect='ok'),
        M('social.set', 'media.socialUpdate', src='model', site='Board B', followers=500, expect='refused'),
        M('social.set', 'media.socialUpdate', src='model', site='Board B', handle='@sam_b', expect='ok'),
        M('social.set', 'media.socialUpdate', site='Nowhere', handle='x', expect='refused'),
        M('ads.set', 'media.ads', outlet='Other', on=True, expect='refused'),
        M('ads.set', 'media.ads', src='model', outlet='Fansite', auto=['nope'], expect='refused'),
        M('ads.set', 'media.ads', src='model', outlet='Fansite', auto=['liveboost'], expect='refused'),
        M('ads.set', 'media.ads', outlet='Fansite', account='Nowhere', expect='refused'),
        M('ads.set', 'media.ads', src='model', outlet='Fansite', on=True, auto=['boost', 'big'], account='Checking', expect='ok', observe=OU),
        M('project.add', 'media.project', src='model', title='Beach Day', expect='ok'),
        M('project.add', 'media.project', src='model', title='Night Swim', expect='ok'),
        M('project.release', 'media.release', src='model', project='Beach Day', outlet='Fansite', expect='ok', observe=OU + SO + ['accounts'], note='the agent posts; one auto ad runs, the other cannot be paid'),
        M('promo.run', 'media.promo', src='model', outlet='Fansite', sites=[], expect='refused'),
        M('promo.run', 'media.promo', src='model', outlet='Fansite', sites=["Sam's usual forums"], expect='refused'),
        M('promo.run', 'media.promo', src='model', outlet='Fansite', sites=['Forum A'], expect='ok', observe=OU, note='already posted there within 2 hours: nothing new'),
        M('promo.run', 'media.promo', outlet='Other', sites=['Forum A'], expect='refused'),
        adv(60 * 3, expect='ok', observe=OU + SO + ['accounts']),
        M('promo.run', 'media.promo', outlet='Fansite', sites=['the A board', 'Board B'], expect='ok', observe=OU + SO, note='a second post on Forum A this week'),
        M('promo.run', 'media.promo', outlet='Fansite', sites=['Forum A'], expect='ok', observe=OU + SO, note='over the weekly limit by hand: banned'),
        M('promo.run', 'media.promo', outlet='Fansite', sites=['Forum A'], by='agent', expect='ok', observe=OU),
        M('ad.run', 'media.ad', src='model', outlet='Fansite', ad='big', expect='refused', note='not enough money'),
        M('ad.run', 'media.ad', src='model', outlet='Fansite', ad='liveboost', expect='refused', note='not live'),
        M('ad.run', 'media.ad', src='model', outlet='Fansite', ad='nope', expect='refused'),
        M('ad.run', 'media.ad', src='model', outlet='Fansite', ad='Feed boost', expect='ok', observe=OU + ['accounts']),
        M('ads.set', 'media.ads', outlet='Fansite', on=False, expect='ok'),
        M('ad.run', 'media.ad', outlet='Fansite', ad='boost', expect='refused'),
        adv(60 * 24 * 2, expect='ok', observe=OU + SO + ['accounts']),
        M('project.release', 'media.release', src='model', project='Night Swim', outlet='Fansite', expect='ok', observe=OU + SO, note='the agent keeps to the limit and the ban'),
        adv(60 * 24 * 20, expect='ok', observe=OU + SO + ['accounts'], note='idle accounts fade after a week'),
        M('social.leave', 'media.socialLeave', src='model', site='Board B', expect='ok', observe=SO),
        M('social.leave', 'media.socialLeave', src='model', site='Board B', expect='refused'),
    ]},
]
family('marketing', ['marketing.config', 'promo.run', 'social.join', 'social.set', 'social.leave', 'ads.set', 'ad.run'], marketing_)

FF = ['outlets']
FAN_STEPS = [
        M('fans.read', 'media.fansRead', src='model', what='everything', expect='refused'),
        M('fans.read', 'media.fansRead', src='model', what='comments', expect='ok', observe=FF),
        M('comment.set', 'media.commentUpdate', src='model', comment='c4', reply='Since last summer! Any questions?', by='Sam', expect='ok', observe=FF),
        M('comment.set', 'media.commentUpdate', src='model', comment='c4', reply='Something else', expect='refused'),
        M('comment.set', 'media.commentUpdate', comment='c2', pinned=True, expect='ok'),
        M('comment.set', 'media.commentUpdate', comment='c5', removed=True, expect='ok'),
        M('comment.set', 'media.commentUpdate', comment='c99', pinned=True, expect='refused'),
        M('comment.add', 'media.comment', src='model', user='onlooker', text='Gorgeous light', reply='Thanks!', by='Robin', expect='ok', observe=FF),
        M('comment.add', 'media.comment', src='model', user='onlooker', text=' ', expect='refused'),
        M('message.add', 'media.message', src='model', user='pen_pal', text='Hello from far away', expect='ok', observe=FF),
        M('message.add', 'media.message', src='model', user='pen_pal', text=' ', expect='refused'),
        M('message.reply', 'media.reply', src='model', message='m14', text='Thank you so much!', by='Robin', expect='ok', observe=FF),
        M('message.reply', 'media.reply', src='model', message='m99', text='Hi', expect='refused'),
        M('request.answer', 'media.answer', src='model', request='m13', answer='accept', expect='ok', observe=FF),
        M('request.answer', 'media.answer', src='model', request='m13', answer='accept', expect='refused'),
        M('request.answer', 'media.answer', src='model', request='m15', answer='counter', priceCents=8000, text='Could you do $80?', by='Sam', expect='ok', observe=FF),
        M('request.answer', 'media.answer', src='model', request='m17', answer='decline', expect='ok'),
        M('request.answer', 'media.answer', src='model', request='m18', answer='maybe', expect='refused'),
        M('request.answer', 'media.answer', src='model', request='m16', answer='accept', expect='ok'),
        M('request.answer', 'media.answer', src='model', request='m19', answer='accept', expect='ok'),
        M('request.answer', 'media.answer', src='model', request='m22', answer='accept', expect='ok'),
        M('request.move', 'media.move', src='model', request='m16', callAt='2026-01-04T20:30', expect='refused'),
        M('request.move', 'media.move', request='m16', callAt='2026-01-04T20:30', expect='ok', observe=FF),
        M('request.move', 'media.move', request='m20', cancel=True, expect='refused'),
        M('request.move', 'media.move', request='m16', callAt='2025-01-01T10:00', expect='refused'),
        M('fan.dm', 'media.dm', src='model', to='blue_hour', text='Want a custom of your own?', by='Sam', expect='ok', observe=FF),
        M('fan.dm', 'media.dm', src='model', to='nobody_here', text='Hi', expect='refused'),
        M('fan.block', 'media.block', src='model', user='satin_walrus70', expect='ok', observe=FF),
        M('fan.block', 'media.block', src='model', user='nobody_here', expect='refused'),
        M('fan.rename', 'media.fanRename', src='model', user='jt_moon', to='jt.moon', expect='refused'),
        M('fan.rename', 'media.fanRename', user='jt_moon', to='jt.moon', expect='ok', observe=FF),
        M('fan.rename', 'media.fanRename', user='nobody_here', to='x_y', expect='refused'),
        M('fan.person', 'media.fanPerson', src='model', user='harbor_light', who='Jo', expect='refused'),
        M('fan.person', 'media.fanPerson', user='harbor_light', who='Sam', expect='refused'),
        M('fan.person', 'media.fanPerson', user='harbor_light', who='Jo', expect='ok', observe=FF),
        M('fans.focus', 'media.focus', src='model', item='m22', solo=True, expect='ok', observe=FF),
        M('fans.draft', 'media.draft', src='model', item='m22', text="We'd love to!", by='Robin', expect='ok'),
        M('fans.draft', 'media.draft', src='model', item='m14', text='Again?', expect='refused', note='already answered'),
        M('fans.focus', 'media.focus', src='model', clear=True, expect='ok', observe=FF),
        M('fans.focus', 'media.focus', src='model', item='nothing_here', expect='refused'),
        M('request.offer', 'media.offer', src='model', user='northern_d', kind='photos', priceCents=4000, by='Sam', expect='ok', observe=FF),
        M('request.offer', 'media.offer', src='model', user='northern_d', kind='videoCall', priceCents=4000, expect='refused'),
        M('request.offer', 'media.offer', src='model', user='nobody_here', kind='photos', priceCents=4000, expect='refused'),
        M('request.offer', 'media.offer', src='model', user='satin_walrus70', kind='photos', priceCents=4000, expect='refused'),
        M('request.offer', 'media.offer', src='model', user='northern_d', kind='photos', priceCents=5000, expect='refused', note='already open'),
        pair('thread.add', 'story.thread', src='model', title="Film rainy_sunday's photos", expect='ok'),
        S(L('event.add', title="Shoot the photo set for rainy_sunday", at='2026-01-03T10:00:00'), [V('schedule.add', {'title': "Shoot the photo set for rainy_sunday", 'at': '2026-01-03T10:00:00'})], src='user', expect='ok'),
        M('project.add', 'media.project', src='model', title='rainy_sunday custom photos', kind='photos', expect='ok'),
        M('request.deliver', 'media.deliver', src='model', request='m13', expect='ok', observe=FF + PR2 + ['threads', 'plans'], note='paid; the to-dos close; the project is the fan\'s',
          differs='the thread is closed through story.update, which notes when it was touched; v1 set the status directly', v2expect='ok',
          v2seen={'threads': [{'title': "Film rainy_sunday's photos", 'detail': '', 'status': 'done', 'kind': 'thread', 'at': '2026-01-02T09:00:00', 'touched': '2026-01-02T09:00:00'}]}),
        M('request.deliver', 'media.deliver', src='model', request='m17', expect='refused'),
        M('media.add', 'media.add', src='model', kind='video', title='For samwise', by='Robin', expect='ok'),
        M('media.send', 'media.send', src='model', media='For samwise', to='samwise_k', via='message', **{'from': 'Robin'}, expect='ok', observe=FF + GA, note='sent to the fan who ordered it: delivered'),
        M('request.deliver', 'media.deliver', src='model', request='m16', expect='refused', note='the call is not until tomorrow'),
        cset('2026-01-04T20:30:00', expect='ok', observe=FF + ['accounts']),
        M('request.deliver', 'media.deliver', src='model', request='m16', minutes=20, expect='ok'),
        M('request.deliver', 'media.deliver', src='model', request='m19', minutes=500, expect='refused'),
        M('request.deliver', 'media.deliver', src='model', request='m19', expect='ok', observe=FF + ['accounts'], note='a meetup is paid in person'),
        adv(60 * 24 * 3, expect='ok', observe=FF + ['accounts'], note='answers, follow-ups, expiries'),
]
FAN_STEPS_SETUP = [
        place('Home'), cadd('Sam', location='Home', player=True), cadd('Robin', location='Home'), cadd('Jo', location='Home'),
        gx('account.add', 'money.account', name='Checking', owner='Sam', cents=0, expect='ok'),
        M('outlet.add', 'media.outlet', name='Fansite', feePct=20, holdHours=0, payoutAccount='Checking', priceCents=1500, registered=True, handle='@samrobin', metrics={'followers': 800, 'subscribers': 300}, expect='ok'),
        M('audience.config', 'media.audience', outlet='Fansite', discovery=300, subReach=0.5, subPriceCents=999, expect='ok'),
        M('fans.config', 'media.fans', outlet='Fansite', commentRate=0.05, meets=1, richShare=0.2, requestShare=0.35, callShare=0.15, variety=True, menu={'message': False}, expect='ok', observe=OU),
        M('fans.config', 'media.fans', src='model', outlet='Fansite', commentRate=1, expect='refused'),
        M('fans.config', 'media.fans', outlet='Fansite', tipShare=-1, expect='refused'),
        M('fans.config', 'media.fans', outlet='Fansite', menu={'dance': {}}, expect='refused'),
        M('fans.config', 'media.fans', outlet='Fansite', phrases={'praise': 'nice'}, expect='refused'),
        M('fans.config', 'media.fans', outlet='Nowhere', expect='refused'),
        M('project.add', 'media.project', src='model', title='Beach Day', participants=['Sam', 'Robin'], expect='ok'),
        M('project.release', 'media.release', src='model', project='Beach Day', outlet='Fansite', expect='ok'),
        adv(60 * 24, expect='ok', observe=OU + ['accounts']),
]
fans_ = [{'name': 'comments, messages, tips and customs', 'steps': FAN_STEPS_SETUP + FAN_STEPS}]
FAN_OPS_ALL = ['fans.config', 'fans.read', 'comment.add', 'fan.rename', 'message.add', 'fans.focus', 'fan.dm', 'fan.block', 'fan.person', 'fans.draft', 'comment.set', 'message.reply', 'request.offer', 'request.answer', 'request.move', 'request.deliver']
family('fans', FAN_OPS_ALL if FAN_STEPS else ['fans.config'], fans_)

PL, SC = ['platforms'], ['screen']
CAT = {'tags': ['baking', 'bread', 'quick', 'vegan', 'one pot', 'budget', 'spicy', 'breakfast'],
       'titles': ['{adj} {dish} in {time}', 'My {adj} {dish}', '{dish} for {who}', 'Our first {tag} video', '{adj} {tag} {dish}'],
       'words': {'adj': ['easy', 'lazy', 'crispy', 'cosy', 'smoky', 'fresh'], 'dish': ['soup', 'flatbread', 'noodles', 'pancakes', 'curry', 'stew'], 'time': ['ten minutes', 'one pan', 'an hour'], 'who': ['two', 'a crowd', 'one']},
       'creators': ['PanAndPlate', 'KitchenOwl', 'quietcook', 'StoveTop Sam'], 'describe': ['a {adj} kitchen, a cook making {dish} and talking through it', 'close-ups of {dish}, {adj} and steaming'], 'minMinutes': 8, 'maxMinutes': 30}
SUBDEF = dict(id='fanhub', name='FanHub', kind='subscription', feePct=20, holdHours=24, priceCents=999, about='subscriptions',
              audience={'discovery': 40, 'promoViews': 100, 'subPriceCents': 999}, marketing={'ads': [{'id': 'boost', 'name': 'Boost', 'costCents': 2000, 'views': 500, 'days': 2}]}, fans={'commentRate': 0.04, 'dmPerSubDay': 0.02})
platforms_ = [
    {'name': 'defined, set up and switched on', 'steps': [
        place('Home'), cadd('Sam', location='Home', player=True), cadd('Robin', location='Home'), cadd('Jo', location='Home'),
        gx('account.add', 'money.account', name='Business savings', owner='Sam', cents=0, expect='ok'),
        gx('account.add', 'money.account', name='Spending', owner='Sam', cents=5000, expect='ok'),
        M('platform.define', 'media.platform', src='model', id='fanhub', name='FanHub', kind='subscription', expect='refused'),
        M('platform.define', 'media.platform', id='Fan Hub', name='FanHub', kind='subscription', expect='refused'),
        M('platform.define', 'media.platform', id='fanhub', name='FanHub', kind='radio', expect='refused'),
        M('platform.define', 'media.platform', id='fanhub', name=' ', kind='subscription', expect='refused'),
        M('platform.define', 'media.platform', id='fanhub', name='FanHub', kind='subscription', audience=[1], expect='refused'),
        M('platform.define', 'media.platform', id='fanhub', name='FanHub', kind='subscription', feePct=140, expect='refused'),
        M('platform.define', 'media.platform', id='fanhub', name='FanHub', kind='subscription', fans={'menu': {'dance': {}}}, expect='refused', note='checked by making it once'),
        M('platform.define', 'media.platform', **SUBDEF, expect='ok', observe=PL + OU),
        M('platform.define', 'media.platform', id='cooktube', name='CookTube', kind='tube', feePct=45, on=False, audience={'discovery': 60}, tube={'adCentsPer1000': 80, 'funnel': 0.01, 'catalog': CAT}, expect='ok'),
        M('platform.define', 'media.platform', id='glowcam', name='GlowCam', kind='cam', feePct=40, cam={'discovery': 45, 'reach': 0.3, 'leave': 0.08, 'tipRate': 0.05, 'tipMinCents': 100, 'tipMaxCents': 2000, 'followRate': 0.05, 'names': ['nightowl', 'kestrel', 'tidewatcher', 'quiet_m'], 'requests': ['say hi', 'wave to the camera', 'one more song']}, expect='ok'),
        M('platform.define', 'media.platform', id='cliphut', name='ClipHut', kind='clips', priceCents=500, expect='ok', observe=PL),
        M('platform.channel', 'media.channel', src='model', platform='fanhub', handle='@sam', expect='refused'),
        M('platform.channel', 'media.channel', platform='nowhere', handle='@sam', expect='refused'),
        M('platform.channel', 'media.channel', platform='fanhub', payoutAccount='Nowhere', expect='refused'),
        M('platform.channel', 'media.channel', platform='fanhub', metrics=[1], expect='refused'),
        M('platform.channel', 'media.channel', platform='fanhub', phrases={'praise': 'nice'}, expect='refused'),
        M('platform.channel', 'media.channel', platform='fanhub', postPhrases='new video', expect='refused'),
        M('platform.channel', 'media.channel', platform='fanhub', registered=True, handle='@samcooks', metrics={'followers': 400, 'subscribers': 90}, payoutAccount='Spending', phrases={'praise': ['so good']}, postPhrases=['New one up!'], expect='ok', observe=PL),
        M('platform.config', 'media.platformOptions', src='model', speed=2, expect='refused'),
        M('platform.config', 'media.platformOptions', speed=0, expect='refused'),
        M('platform.config', 'media.platformOptions', fees=11, expect='refused'),
        M('platform.config', 'media.platformOptions', speed=2, fees=1.5, expect='ok', observe=PL),
        M('platform.enable', 'media.platformsOn', src='model', platforms=['fanhub'], expect='refused'),
        M('platform.enable', 'media.platformsOn', platforms=['nowhere'], expect='refused'),
        M('platform.enable', 'media.platformsOn', platforms=['fanhub', 'cooktube', 'glowcam', 'cliphut'], expect='ok', observe=OU + ['accounts'], note='scaled by the options; the clip site pays into the business account'),
        M('platform.config', 'media.platformOptions', fans=2, expect='ok'),
        M('platform.enable', 'media.platformsOn', platforms='fanhub', expect='ok', observe=OU, note='already on: the options still apply'),
        M('project.add', 'media.project', src='model', title='Flatbread Friday', participants=['Sam'], expect='ok'),
        M('project.release', 'media.release', src='model', project='Flatbread Friday', outlet='CookTube', expect='ok'),
        M('tube.browse', 'media.browse', src='model', outlet='FanHub', expect='refused'),
        M('tube.browse', 'media.browse', src='model', outlet='Nowhere', expect='refused'),
        M('tube.browse', 'media.browse', src='model', expect='ok', observe=SC, note='the only tube site'),
        M('tube.browse', 'media.browse', src='model', search='crispy noodles', page=1, who=['Sam', 'Robin'], expect='ok', observe=SC),
        M('tube.watch', 'media.watch', src='model', title='zzqx wvvy', expect='refused'),
        M('tube.watch', 'media.watch', src='model', video='2026-01-09:3', expect='refused', note='not on the site yet'),
        M('tube.watch', 'media.watch', src='model', video='2026-01-01:300', expect='refused'),
        M('tube.watch', 'media.watch', src='model', search='pancakes', expect='ok', observe=SC),
        M('tube.watch', 'media.watch', src='model', video='2026-01-01:17', who='Robin', expect='ok', observe=SC),
        adv(10, expect='ok', observe=SC),
        M('tube.browse', 'media.browse', src='model', search='soup', expect='ok'),
        M('tube.watch', 'media.watch', src='model', title='Flatbread Friday', expect='ok', observe=SC, note='their own video'),
        M('tube.stop', 'media.watchStop', src='model', expect='ok', observe=SC),
        M('tube.watch', 'media.watch', src='model', video='2026-01-01:5', expect='ok'),
        adv(60, expect='ok', observe=SC, note='the video ends on its own'),
        M('tube.browse', 'media.browse', src='model', expect='ok'),
        adv(50, expect='ok', observe=SC, note='a page left open is forgotten'),
        M('live.end', 'media.liveEnd', src='model', expect='refused'),
        M('live.start', 'media.live', src='model', outlet='FanHub', expect='refused'),
        M('live.start', 'media.live', src='model', outlet='Nowhere', expect='refused'),
        M('live.start', 'media.live', src='model', who='Nobody', expect='refused'),
        M('live.start', 'media.live', src='model', who=['Sam', 'Robin'], title='Cooking late', expect='ok', observe=['live'] + OU),
        M('live.start', 'media.live', src='model', expect='refused'),
        adv(30, expect='ok', observe=['live']),
        adv(45, expect='ok', observe=['live'] + OU + ['accounts']),
        M('live.end', 'media.liveEnd', src='model', expect='ok', observe=['live'] + OU),
        adv(60 * 24 * 2, expect='ok', observe=OU + ['accounts']),
    ]},
]
family('platforms', ['platform.define', 'platform.channel', 'platform.config', 'platform.enable', 'tube.browse', 'tube.watch', 'tube.stop', 'live.start', 'live.end'], platforms_)

PP = ['postplans']
postplan_ = [
    {'name': 'a schedule and a bank', 'steps': [
        place('Home'), cadd('Sam', location='Home', player=True), cadd('Robin', location='Home'),
        M('outlet.add', 'media.outlet', name='Fansite', registered=True, expect='ok'),
        M('post.plan', 'media.schedule', src='model', outlet='Fansite', perWeek=2, cast=['Sam'], expect='refused'),
        M('post.plan', 'media.schedule', outlet='Nowhere', perWeek=2, cast=['Sam'], expect='refused'),
        M('post.plan', 'media.schedule', outlet='Fansite', perWeek=9, cast=['Sam'], expect='refused'),
        M('post.plan', 'media.schedule', outlet='Fansite', perWeek=2, days=['mon', 'xyz'], cast=['Sam'], expect='refused'),
        M('post.plan', 'media.schedule', outlet='Fansite', perWeek=2, days=['mon'], cast=['Sam'], expect='refused'),
        M('post.plan', 'media.schedule', outlet='Fansite', perWeek=2, time='7pm', cast=['Sam'], expect='refused'),
        M('post.plan', 'media.schedule', outlet='Fansite', perWeek=2, expect='refused'),
        M('post.plan', 'media.schedule', outlet='Fansite', perWeek=2, cast=['Nobody'], expect='refused'),
        M('post.plan', 'media.schedule', outlet='Fansite', perWeek=3, cast=['Sam', 'Robin'], expect='ok', observe=PP),
        M('post.plan', 'media.schedule', outlet='Fansite', perWeek=2, days=['Thursday', 'sat', 'thu'], time='08:30', cast='Robin', access='subscribers', expect='ok', observe=PP),
        M('project.add', 'media.project', src='model', title='Morning Light', participants=['Sam'], expect='ok'),
        M('project.add', 'media.project', src='model', title='Rainy Day', participants=['Robin'], expect='ok'),
        M('project.add', 'media.project', src='model', title='Late Night', participants=['Robin'], expect='ok'),
        M('project.add', 'media.project', src='model', title='Posted Already', expect='ok'),
        M('project.release', 'media.release', src='model', project='Posted Already', outlet='Fansite', expect='ok'),
        M('post.bank', 'media.bank', src='model', outlet='Fansite', project='Morning Light', expect='refused'),
        M('post.bank', 'media.bank', outlet='Fansite', project='Nothing', expect='refused'),
        M('post.bank', 'media.bank', outlet='Fansite', project='Posted Already', expect='refused'),
        M('post.bank', 'media.bank', outlet='Fansite', project='Morning Light', expect='ok', observe=PP),
        M('post.bank', 'media.bank', outlet='Fansite', project='Morning Light', expect='refused'),
        M('post.bank', 'media.bank', outlet='Fansite', project='Rainy Day', expect='ok'),
        M('post.bank', 'media.bank', outlet='Fansite', project='Late Night', expect='ok'),
        M('post.bank', 'media.bank', outlet='Fansite', project='Rainy Day', remove=True, expect='ok', observe=PP),
        M('post.bank', 'media.bank', outlet='Fansite', project='Rainy Day', remove=True, expect='refused'),
        M('post.bank', 'media.bank', outlet='Fansite', project='Rainy Day', expect='ok'),
        adv(60 * 24, expect='ok', observe=PP + PR2, note='Thursday morning: the first banked video goes up'),
        adv(60 * 24 * 2, expect='ok', observe=PP + PR2, note='Saturday: the next'),
        adv(60 * 24 * 7, expect='ok', observe=PP + PR2, note='the next week: the last one, then the bank is empty'),
        M('post.plan', 'media.schedule', outlet='Fansite', perWeek=0, expect='ok', observe=PP),
    ]},
]
family('postplan', ['post.plan', 'post.bank'], postplan_)

AP = ['autopilot']
QOPS = [{'op': 'tube.stop'}]
autopilot_ = [
    {'name': 'settings and records', 'steps': [
        place('Home'), cadd('Sam', location='Home', player=True), cadd('Robin', location='Home'),
        M('autopilot.set', 'media.autopilot', src='model', on=True, expect='refused'),
        M('autopilot.set', 'media.autopilot', on=True, parts={'calls': 'ask', 'replies': False, 'promos': True, 'meetups': True}, maxCents=20000, voice='Robin', adId='boost', expect='ok', observe=AP),
        M('autopilot.set', 'media.autopilot', parts={'meetups': 'auto'}, expect='refused'),
        M('autopilot.set', 'media.autopilot', parts={'dancing': 'auto'}, expect='refused'),
        M('autopilot.set', 'media.autopilot', parts='all', expect='refused'),
        M('autopilot.set', 'media.autopilot', maxCents=-5, expect='refused'),
        M('autopilot.set', 'media.autopilot', voice='Nobody', expect='refused'),
        M('autopilot.set', 'media.autopilot', queue=[{'key': 'reply:c1', 'part': 'replies'}], expect='refused'),
        M('autopilot.set', 'media.autopilot', queue=[{'key': 'deal:d1', 'part': 'deals', 'ops': [], 'choices': [{'label': 'Yes'}]}], expect='refused'),
        M('autopilot.set', 'media.autopilot', queue=[{'key': 'reply:c1', 'part': 'replies', 'text': 'Answer two comments', 'ops': QOPS, 'tally': {'comments': 2}},
                                                    {'key': 'deal:d1', 'part': 'deals', 'text': 'A sponsor offer', 'ops': [], 'ask': True, 'choices': [{'label': 'Yes', 'ops': QOPS}, {'label': 'No', 'ops': [], 'did': 'said no'}]},
                                                    {'key': 'reply:c1', 'part': 'replies', 'ops': []}], expect='ok', observe=AP),
        adv(30, expect='ok'),
        M('autopilot.set', 'media.autopilot', drop='reply:c1', log='answered two comments', tally={'comments': 2, 'bogus': 4, 'earned': 'x'}, replied=True, expect='ok', observe=AP),
        M('autopilot.set', 'media.autopilot', paused=True, promoted='p1', mentioned=True, drop=['deal:d1', 'other'], voice='', expect='ok', observe=AP),
        M('autopilot.set', 'media.autopilot', on=False, paused=False, expect='ok', observe=AP),
        M('autopilot.set', 'media.autopilot', on=True, expect='ok', observe=AP, note='a new since'),
    ]},
]
family('autopilot', ['autopilot.set'], autopilot_)

SP = ['sponsors']
SPX = ['sponsors', 'texts', 'accounts']
def voffer(place, item, cents, kit=None, **kw):
    ex = split(kw)
    v = [V('prices.offer', {'place': place, 'item': item, 'cents': cents})]
    if kit: v.append(V('media.kitOffer', {'place': place, 'item': item, **kit}))
    return S(L('venue.offer', place=place, item=item, cents=cents, **({'kit': kit} if kit else {})), v, src='user', **ex)
def sponsor_texts_fixed():
    """v1's texts at the end of the sponsors scenario, with only the two reply-by dates corrected (see the step's differs)."""
    import json, pathlib
    fx = pathlib.Path(__file__).resolve().parents[3] / 'fixtures/parity/sponsors.json'
    if not fx.exists(): return []
    texts = json.loads(fx.read_text(encoding='utf-8'))['recorded'][0]['steps'][-1]['seen']['texts']
    fix = {'GlowGear': 'Tuesday, February 10, 2026, 11:00 AM', 'Ana (Leaf & Cup)': 'Friday, February 20, 2026, 11:00 AM'}
    out = []
    for x in texts:
        y = dict(x)
        if y['at'] in ('2026-02-05T11:00:00', '2026-02-15T11:00:00') and y['from'] in fix:
            y['text'] = y['text'].replace('Sunday, March 1, 2026, 11:00 AM', fix[y['from']])
        out.append(y)
    return out
sponsors_ = [
    {'name': 'sponsors, offers, credit and gear', 'steps': [
        place('Home'), place('Leaf & Cup'), place('Camera Shop'), cadd('Sam', location='Home', player=True), cadd('Robin', location='Home'),
        gx('account.add', 'money.account', name='Checking', owner='Sam', cents=20000, expect='ok'),
        gx('account.add', 'money.account', name='Business savings', owner='Sam', cents=0, expect='ok'),
        M('outlet.add', 'media.outlet', name='Fansite', registered=True, payoutAccount='Business savings', metrics={'followers': 2400}, expect='ok'),
        M('fans.config', 'media.fans', outlet='Fansite', commentRate=0, dmPerSubDay=0, dmPerFollowerDay=0, expect='ok'),
        voffer('Leaf & Cup', 'Tea tin', 1800, expect='ok'),
        voffer('Leaf & Cup', 'Teapot (glass)', 4500, expect='ok'),
        voffer('Camera Shop', 'Ring light', 9000, kit={'role': 'light', 'grade': 6}, expect='ok'),
        voffer('Camera Shop', 'Lapel mic', 6000, kit={'role': 'audio', 'grade': 5}, expect='ok'),
        M('sponsor.add', 'media.sponsor', src='model', name='Leaf & Cup', expect='refused'),
        M('sponsor.add', 'media.sponsor', name=' ', expect='refused'),
        M('sponsor.add', 'media.sponsor', name='Leaf & Cup', place='Nowhere', expect='refused'),
        M('sponsor.add', 'media.sponsor', name='BrandCo', pay='credit', expect='refused'),
        M('sponsor.add', 'media.sponsor', name='BrandCo', pay='barter', expect='refused'),
        M('sponsor.add', 'media.sponsor', name='BrandCo', rate=[50, 10], expect='refused'),
        M('sponsor.add', 'media.sponsor', name='BrandCo', deliver={'kind': 'song'}, expect='refused'),
        M('sponsor.add', 'media.sponsor', name='Leaf & Cup', place='Leaf & Cup', person='Ana', category='tea shop', about='loose-leaf tea', minFollowers=1000, days=10, expect='ok', observe=SP),
        M('sponsor.add', 'media.sponsor', name='GlowGear', rate=[20, 40], minCents=20000, maxCents=80000, deliver={'kind': 'video', 'text': 'a video using the GlowGear light'}, expect='ok', observe=SP),
        M('sponsor.add', 'media.sponsor', name='Tiny Brand', minFollowers=50000, days=1, expect='ok', observe=SP, note='days are at least 3'),
        M('sponsor.forgive', 'media.sponsorForgive', name=None, sponsor='GlowGear', expect='refused') if False else M('sponsor.forgive', 'media.sponsorForgive', sponsor='GlowGear', expect='refused'),
        M('sponsor.forgive', 'media.sponsorForgive', sponsor='Nobody', expect='refused'),
        M('sponsor.offer', 'media.sponsorOffer', src='model', sponsor='Leaf & Cup', pay={'cents': 10000}, expect='refused'),
        M('sponsor.offer', 'media.sponsorOffer', sponsor='Nobody', pay={'cents': 10000}, expect='refused'),
        M('sponsor.offer', 'media.sponsorOffer', sponsor='GlowGear', pay={'kind': 'credit', 'cents': 10000}, expect='refused'),
        M('sponsor.offer', 'media.sponsorOffer', sponsor='GlowGear', pay={'cents': 0}, expect='refused'),
        M('sponsor.offer', 'media.sponsorOffer', sponsor='GlowGear', pay={'cents': 100}, outlet='Nowhere', expect='refused'),
        M('sponsor.offer', 'media.sponsorOffer', sponsor='GlowGear', pay={'cents': 100}, to='Nobody', expect='refused'),
        M('sponsor.offer', 'media.sponsorOffer', sponsor='Leaf & Cup', pay={'cents': 12000}, to='Sam', who='Sam and Robin', expect='ok', observe=SPX),
        M('sponsor.offer', 'media.sponsorOffer', sponsor='GlowGear', pay={'kind': 'cash', 'cents': 40000}, days=7, respondDays=2, text='Hey! GlowGear here. Fancy a paid video?', expect='ok', observe=SPX),
        M('sponsor.offer', 'media.sponsorOffer', sponsor='Tiny Brand', pay={'cents': 5000}, at='2026-01-03T10:00:00', expect='ok', observe=SPX, note='arrives later'),
        M('sponsor.accept', 'media.sponsorAccept', src='model', deal='Nothing', expect='refused'),
        M('sponsor.counter', 'media.sponsorCounter', src='model', deal='GlowGear', cents=30000, expect='refused'),
        M('sponsor.counter', 'media.sponsorCounter', src='model', deal='GlowGear', cents=60000, expect='ok', observe=SPX),
        M('sponsor.counter', 'media.sponsorCounter', src='model', deal='GlowGear', cents=70000, expect='refused'),
        M('sponsor.accept', 'media.sponsorAccept', src='model', deal='GlowGear', expect='ok', observe=SPX),
        M('sponsor.accept', 'media.sponsorAccept', src='model', deal='GlowGear', expect='refused'),
        M('sponsor.accept', 'media.sponsorAccept', src='model', deal='Leaf', expect='ok', observe=SPX),
        M('sponsor.decline', 'media.sponsorDecline', src='model', deal='Leaf', expect='refused'),
        M('kit.buy', 'media.buy', src='model', item='Teapot', place='Leaf & Cup', expect='ok', observe=SP + ['items', 'accounts'], note='store credit pays first'),
        M('kit.buy', 'media.buy', src='model', item='Tea tin', place='Leaf & Cup', qty=3, owner='Robin', expect='ok', observe=SP + ['items', 'accounts'], note='the rest of the credit, then the account'),
        M('kit.buy', 'media.buy', src='model', item='Tea tin', place='Leaf & Cup', qty=50, expect='refused'),
        M('kit.buy', 'media.buy', src='model', item='Kettle', place='Leaf & Cup', expect='refused'),
        M('kit.buy', 'media.buy', src='model', item='Ring light', expect='refused', note='not where they are'),
        M('kit.buy', 'media.buy', src='model', item='Ring light', place='Camera Shop', account='Nowhere', expect='refused'),
        M('kit.buy', 'media.buy', src='model', item='Ring light', place='Camera Shop', expect='ok', observe=['kit', 'items', 'accounts'], note='gear joins the kit'),
        M('kit.buy', 'media.buy', src='model', item='Ring light', place='Camera Shop', account='Business savings', expect='refused', note='not enough there'),
        M('project.add', 'media.project', src='model', title='Glow Review', participants=['Sam'], expect='ok'),
        M('sponsor.deliver', 'media.sponsorDeliver', src='model', deal='GlowGear', project='Glow Review', expect='refused', note='not posted yet'),
        M('project.release', 'media.release', src='model', project='Glow Review', outlet='Fansite', expect='ok'),
        M('sponsor.deliver', 'media.sponsorDeliver', src='model', deal='GlowGear', project='Nothing', expect='refused'),
        M('sponsor.deliver', 'media.sponsorDeliver', src='model', deal='GlowGear', project='Glow Review', expect='ok', observe=SPX + PR2, note='cash paid through the income split'),
        M('sponsor.decline', 'media.sponsorDecline', src='model', deal='GlowGear', expect='refused'),
        adv(60 * 24 * 2 + 120, expect='ok', observe=SPX, note='the later offer arrives'),
        M('sponsor.decline', 'media.sponsorDecline', src='model', deal='Tiny', expect='ok', observe=SP),
        adv(60 * 24 * 12, expect='ok', observe=SPX, note='nudges, then the tea deal lapses: credit cancelled, burned'),
        M('sponsor.forgive', 'media.sponsorForgive', sponsor='Leaf & Cup', expect='ok', observe=SP),
        adv(60 * 24 * 40, expect='ok', observe=SPX, note='offers of their own as the channel clears their bar',
            differs='an offer a sponsor makes on its own says the real reply-by date (five days after it arrives at 11:00); v1 wrote the message before moving the offer to 11:00, so it named a later date than the real one',
            v2expect='ok', v2seen={'texts': sponsor_texts_fixed()}),
    ]},
]
family('sponsors', ['sponsor.add', 'sponsor.forgive', 'sponsor.offer', 'sponsor.accept', 'sponsor.decline', 'sponsor.counter', 'sponsor.deliver', 'kit.buy'], sponsors_)

SH = ['shoots']
def noted(lop, vop, text, src='model', **kw):
    """A step whose operation has its own note field (M's note= is the step's note)."""
    ex = split(kw)
    return S(L(lop, note=text, **kw), [V(vop, {'note': text, **kw})], src=src, **ex)
SHX = ['shoots', 'projects', 'cameras']
shoot_ = [
    {'name': 'planned, filmed beat by beat, wrapped and edited', 'steps': [
        place('Flat', kind='apartment'), place('Bedroom', 'Flat'), place('Kitchen', 'Flat'),
        cadd('Sam', location='Bedroom', player=True), cadd('Robin', location='Bedroom'), cadd('Ola', location='Bedroom'),
        item('Phone', carriedBy='Sam', owner='Sam'), scene(location='Bedroom', expect='ok'),
        sset('Ola', 'Camerawork', 70, expect='ok'),
        sset('Robin', 'editing', 45, expect='ok'),
        M('outlet.add', 'media.outlet', name='Fansite', expect='ok'),
        M('shoot.concept', 'media.shootConcept', src='model', id='cook-along', name='Cook-along', expect='refused'),
        M('shoot.concept', 'media.shootConcept', id=' ', name='Cook-along', expect='refused'),
        M('shoot.concept', 'media.shootConcept', id='cook-along', name=' ', expect='refused'),
        M('shoot.concept', 'media.shootConcept', id='cook-along', name='Cook-along', length='long', expect='refused'),
        M('shoot.concept', 'media.shootConcept', id='Morning Light!', name='Morning light', describe='{a} and {b} start the day slowly', beats=['{a} wakes {b}', {'text': 'coffee in bed', 'minutes': 4, 'angle': 'close'}, '{b} opens the curtains'],
          length=15, wardrobe='soft cotton', props='two mugs', cast=2, weights={'light': 3, 'beats': 2, 'editing': 1}, tags=['Cozy', 'morning'], group='Everyday', expect='ok', observe=SH),
        M('shoot.concept', 'media.shootConcept', id='gone', name='Gone soon', expect='ok'),
        M('shoot.concept', 'media.shootConcept', id='gone', off=True, expect='ok', observe=SH),
        M('shoot.scoring', 'media.shootScoring', src='model', weights={'light': 1}, expect='refused'),
        M('shoot.scoring', 'media.shootScoring', weights={'light': 0, 'nonsense': 3}, expect='refused'),
        M('shoot.scoring', 'media.shootScoring', weights={'light': 2, 'angles': 1, 'beats': 2, 'moments': 1, 'retakes': 1, 'editing': 2, 'thumb': 1}, expect='ok', observe=SH),
        M('shoot.scoring', 'media.shootScoring', expect='ok', observe=SH, note='back to the defaults'),
        M('shoot.plan', 'media.shootPlan', src='model', title=' ', expect='refused'),
        M('shoot.plan', 'media.shootPlan', src='model', title='Quick one', length='a while', expect='refused'),
        M('shoot.plan', 'media.shootPlan', src='model', title='Quick one', room='Attic', expect='refused'),
        M('shoot.plan', 'media.shootPlan', src='model', title='Quick one', concept='nope', expect='refused'),
        M('shoot.plan', 'media.shootPlan', src='model', title='Quick one', beats=[{'minutes': 3}], expect='refused'),
        M('shoot.plan', 'media.shootPlan', src='model', title='Quick one', cast=['Nobody'], expect='refused'),
        M('shoot.plan', 'media.shootPlan', src='model', title='Lazy Sunday', concept='morning-light-', cast=['Sam', 'Robin'], crew=['Ola', 'Robin'], room='Bedroom', expect='ok', observe=SHX, note='the concept fills the plan'),
        M('shoot.plan', 'media.shootPlan', src='model', title='Just us', private=True, idea='for us only', expect='ok', observe=SH),
        M('shoot.plan', 'media.shootPlan', src='model', title='Lazy Sunday', idea='a slow morning', length=12, expect='ok', observe=SHX, note='the same plan, changed'),
        M('shoot.plan', 'media.shootPlan', src='model', shoot='Just us', title='Lazy Sunday', expect='refused'),
        M('shoot.plan', 'media.shootPlan', src='model', shoot='Just us', title='Only us', expect='ok', observe=SH, note='renamed'),
        M('shoot.drop', 'media.shootDrop', src='model', shoot='Only us', expect='refused'),
        M('shoot.drop', 'media.shootDrop', shoot='Nothing', expect='refused'),
        M('shoot.drop', 'media.shootDrop', shoot='Only us', expect='ok', observe=SH),
        M('shoot.beat', 'media.shootBeat', src='model', expect='refused', note='nothing on set'),
        M('shoot.start', 'media.shootStart', src='model', shoot='Nothing', expect='refused'),
        M('shoot.start', 'media.shootStart', src='model', expect='ok', observe=SH, note='the latest plan'),
        M('shoot.plan', 'media.shootPlan', src='model', title='Next week', expect='ok'),
        M('shoot.start', 'media.shootStart', src='model', shoot='Next week', expect='refused', note='one on set at a time'),
        M('camera.set', 'media.camera', src='model', camera='Tripod', place='Bedroom', target='Robin', shot='wide', expect='ok'),
        M('camera.set', 'media.camera', src='model', camera='Tripod', on=True, expect='ok'),
        cpass(expect='ok', observe=SHX, note='a camera rolling in the room joins the shoot; a take opens'),
        adv(4, expect='ok'),
        noted('shoot.mark', 'media.shootMark', 'the yawn', expect='refused'),
        noted('shoot.mark', 'media.shootMark', 'the yawn', src='user', thumb=True, expect='ok', observe=SH),
        M('shoot.beat', 'media.shootBeat', src='model', expect='ok'),
        M('camera.set', 'media.camera', src='model', camera='Phone', holder='Ola', target='Sam', shot='close', on=True, expect='ok'),
        cpass(expect='ok', observe=SH, note='a second angle on the open take'),
        adv(5, expect='ok'),
        M('shoot.retake', 'media.shootRetake', src='model', expect='ok', observe=SH, note='that take is a retake; a new one starts'),
        adv(6, expect='ok'),
        M('shoot.offscript', 'media.shootOffscript', src='model', expect='refused'),
        noted('shoot.offscript', 'media.shootOffscript', 'a pillow fight', expect='ok', observe=SH),
        M('shoot.offscript', 'media.shootOffscript', src='model', resolve='keep', expect='ok', observe=SH, note='kept into the plan'),
        noted('shoot.offscript', 'media.shootOffscript', 'the cat walks in', expect='ok'),
        M('shoot.offscript', 'media.shootOffscript', src='model', resolve='back', expect='ok', observe=SH),
        M('shoot.ooc', 'media.shootOoc', src='model', on=True, expect='refused'),
        M('shoot.ooc', 'media.shootOoc', expect='ok', observe=SH),
        M('shoot.ooc', 'media.shootOoc', on=False, expect='ok'),
        M('shoot.beat', 'media.shootBeat', src='model', to=9, expect='refused'),
        M('shoot.beat', 'media.shootBeat', src='model', to='back', expect='ok'),
        M('shoot.beat', 'media.shootBeat', src='model', to=4, expect='ok', observe=SH),
        M('shoot.beat', 'media.shootBeat', src='model', expect='refused', note='the last beat'),
        adv(3, expect='ok'),
        M('shoot.edit', 'media.shootEdit', src='model', shoot='Lazy Sunday', expect='refused', note='not wrapped'),
        M('shoot.wrap', 'media.shootWrap', src='model', expect='ok', observe=SHX, note='cameras stop; the take closes'),
        M('shoot.wrap', 'media.shootWrap', src='model', expect='refused'),
        M('shoot.edit', 'media.shootEdit', src='model', by='Robin', thumb=5, expect='refused'),
        M('shoot.edit', 'media.shootEdit', src='model', by='Robin', expect='ok', observe=SH + PR2, note='scored and ready'),
        M('shoot.edit', 'media.shootEdit', src='model', by='Sam', thumb=1, expect='ok', observe=SH + PR2, note='a new cut'),
        M('project.release', 'media.release', src='model', project='Lazy Sunday', outlet='Fansite', expect='ok'),
        M('shoot.edit', 'media.shootEdit', src='model', shoot='Lazy Sunday', expect='refused', note='posted: the cut is final'),
        M('shoot.start', 'media.shootStart', src='model', shoot='Next week', expect='ok'),
        M('shoot.retake', 'media.shootRetake', src='model', expect='refused', note='nothing filmed'),
        M('shoot.wrap', 'media.shootWrap', src='model', expect='ok'),
        M('shoot.edit', 'media.shootEdit', src='model', shoot='Next week', expect='refused', note='nothing usable'),
        M('shoot.plan', 'media.shootPlan', src='model', title='Next week', expect='ok', observe=SH, note='wrapped: a new plan with the same title'),
        M('shoot.plan', 'media.shootPlan', src='model', shoot='Next week', title='Next week', idea='x', expect='ok'),
        M('project.add', 'media.project', src='model', title='Side clip', expect='ok'),
        M('shoot.plan', 'media.shootPlan', src='model', title='Side shoot', project='Side clip', expect='ok'),
        M('project.release', 'media.release', src='model', project='Side clip', outlet='Fansite', expect='ok'),
        cpass(expect='ok', observe=SH, note='a plan whose video went up another way is done'),
    ]},
]
family('shoot', ['shoot.plan', 'shoot.start', 'shoot.beat', 'shoot.mark', 'shoot.retake', 'shoot.ooc', 'shoot.offscript', 'shoot.wrap', 'shoot.edit', 'shoot.concept', 'shoot.scoring', 'shoot.drop'], shoot_)

def biz_(name, src='user', **kw):
    ex = split(kw)
    return S(L('business.add', name=name, **kw), [V('business.add', {'name': name, **kw})], src=src, **ex)
def localfans_(**kw):
    """What v1 does when a chat begins (localFansFrom: residents may find its sites from then on); v2: media.localFans."""
    return S({'op': '@localFans'}, [V('media.localFans', {})], src='user', **kw)
SV = ['services', 'outlets', 'texts', 'accounts']
RF = ['referrals', 'businesses', 'texts']
services_ = [
    {'name': 'services across stories, and businesses named to fans', 'steps': [
        place('Harbor', kind='district'), place('Flat', 'Harbor', kind='apartment'), place('Inkwell Studio', 'Harbor'), place('Bakery', 'Harbor'),
        cadd('Sam', location='Flat', player=True), cadd('Robin', location='Flat'), cadd('Mara', location='Inkwell Studio'),
        gx('account.add', 'money.account', name='Checking', owner='Sam', cents=10000, expect='ok'),
        gx('account.add', 'money.account', name='Mara checking', owner='Mara', cents=0, expect='ok'),
        pair('resident.add', 'resident.add', name='Nina Hale', age=34, job='baker', home='Flat', work='Bakery', expect='ok'),
        pair('resident.add', 'resident.add', name='Theo Marsh', age=41, job='ferry pilot', home='Flat', expect='ok'),
        pair('resident.add', 'resident.add', name='Pip Young', age=19, job='student', expect='ok'),
        M('outlet.add', 'media.outlet', name='Fansite', handle='@samrobin', registered=True, metrics={'followers': 900, 'subscribers': 200}, expect='ok'),
        M('audience.config', 'media.audience', outlet='Fansite', discovery=200, subPriceCents=999, expect='ok'),
        M('fans.config', 'media.fans', outlet='Fansite', commentRate=0.05, expect='ok'),
        biz_('Inkwell', kind='tattoo studio', handle='inkwell.ink', person='Mara', owner='Mara', client='Sam', place='Inkwell Studio', askConvert=0.9, viewerRate=0.05,
             tiers=[{'at': 1, 'text': 'a free touch-up', 'pct': 100}, {'at': 4, 'text': '20% off the next piece', 'pct': 20}], expect='ok'),
        biz_('Corner Bakery', kind='bakery', expect='ok'),
        M('service.list', 'media.serviceList', src='model', name='@rosebud on FanHub', expect='refused'),
        M('service.list', 'media.serviceList', name=' ', expect='refused'),
        M('service.list', 'media.serviceList', name='@rosebud on FanHub', kind='subscription site', owners=['Ana', 'Lee'], about='slow mornings', subCents=1299,
          ppv=[{'title': 'Rain', 'cents': 800}, {'title': 'Sunday', 'cents': 1200}], menu={'video': {'min': 3000, 'max': 9000}}, stamp=5, expect='ok', observe=['services']),
        M('service.list', 'media.serviceList', name='@rosebud on FanHub', kind='old listing', stamp=2, expect='ok', observe=['services'], note='an older listing does not replace a newer one'),
        M('service.list', 'media.serviceList', name='Fansite', kind='ours', expect='ok', observe=['services'], note='run here: never listed'),
        M('service.list', 'media.serviceList', name='Harbor Massage', kind='business', owners=['Kim'], ownersKnown=True, place='Harbor', expect='ok'),
        M('service.use', 'media.use', src='model', action='stare', by='Sam', service='@rosebud', expect='refused'),
        M('service.use', 'media.use', src='model', action='subscribe', service='@rosebud', expect='refused'),
        M('service.use', 'media.use', src='model', action='subscribe', by='Sam', service='Nowhere', expect='refused'),
        M('service.use', 'media.use', src='model', action='subscribe', by='Sam', service='@rosebud', expect='ok', observe=SV, note='another story\'s site: paid now'),
        M('service.use', 'media.use', src='model', action='buy', by='Sam', service='@rosebud on fanhub', item='rain', expect='ok', observe=SV),
        M('service.use', 'media.use', src='model', action='request', by='Robin', service='@rosebud', kind='video', cents=5000, text='a hello video', expect='ok', observe=SV, note='paid when delivered'),
        M('service.use', 'media.use', src='model', action='tip', by='Sam', service='@rosebud', cents='lots', expect='refused'),
        M('service.use', 'media.use', src='model', action='book', by='Sam', service='Harbor Massage', cents=6000, text='Friday at 5?', expect='ok', observe=SV),
        M('project.add', 'media.project', src='model', title='Harbor Walk', participants=['Sam', 'Robin'], expect='ok'),
        M('project.release', 'media.release', src='model', project='Harbor Walk', outlet='Fansite', access='ppv', priceCents=900, expect='ok'),
        M('service.use', 'media.use', src='model', action='subscribe', by='Mara', service='@samrobin on Fansite', text='hi neighbours', expect='ok', observe=SV, note='run here: a subscriber and a message'),
        M('service.use', 'media.use', src='model', action='buy', by='Mara', service='Fansite', item='harbor', expect='ok', observe=SV),
        M('service.use', 'media.use', src='model', action='tip', by='Mara', service='fansite', cents=1500, expect='ok', observe=SV),
        M('service.use', 'media.use', src='model', action='tip', by='Mara', service='fansite', expect='refused'),
        M('service.use', 'media.use', src='model', action='request', by='Mara', service='Fansite', kind='videoCall', cents=400, minutes=200, expect='ok', observe=SV),
        M('service.use', 'media.use', src='model', action='request', by='Mara', service='Fansite', expect='refused'),
        M('service.use', 'media.use', src='model', action='message', by='Mara', service='Fansite', expect='refused'),
        M('service.use', 'media.use', src='model', action='unsubscribe', by='Mara', service='Fansite', expect='ok', observe=['outlets']),
        M('service.use', 'media.use', src='model', action='book', by='Sam', service='Inkwell', cents=12000, text='a small swallow', expect='ok', observe=SV, note='a business owned here: its owner hears of it and is paid'),
        M('service.use', 'media.use', src='model', action='message', by='Robin', service='inkwell.ink', text='do you do colour?', expect='refused', note='a business is found by its name'),
        M('service.use', 'media.use', src='model', action='message', by='Robin', service='inkwell', text='do you do colour?', expect='ok', observe=SV),
        M('service.use', 'media.use', src='model', action='tip', by='Sam', service='Corner Bakery', cents=500, expect='refused', note='nobody here owns it'),
        M('service.reply', 'media.serviceReply', src='model', to='Sam', text='Thanks!', service='@rosebud', expect='refused'),
        M('service.reply', 'media.serviceReply', to=' ', text='Thanks!', service='@rosebud', expect='refused'),
        M('service.reply', 'media.serviceReply', to='Sam', text=' ', service='@rosebud', expect='refused'),
        M('service.reply', 'media.serviceReply', to='Sam', text='Welcome aboard!', service='@rosebud', expect='ok', observe=['texts', 'accounts']),
        M('service.reply', 'media.serviceReply', to='Robin', text='Your video is ready', service='@rosebud on FanHub', cents=5000, kind='custom video', expect='ok', observe=['texts', 'accounts']),
        M('service.reply', 'media.serviceReply', to='Quinn from upstairs', text='See you Friday', service='Harbor Massage', cents=6000, expect='ok', observe=['texts', 'accounts'], note='a name from the other story is kept as written'),
        M('business.tag', 'media.tag', src='model', business='Nowhere', project='Harbor Walk', expect='refused'),
        M('business.tag', 'media.tag', src='model', business='Inkwell', expect='refused'),
        M('business.tag', 'media.tag', src='model', business='Inkwell', item='zz9', expect='refused'),
        M('project.add', 'media.project', src='model', title='Unposted', expect='ok'),
        M('business.tag', 'media.tag', src='model', business='Inkwell', project='Unposted', expect='refused'),
        adv(60 * 24, expect='ok', observe=['outlets', 'projects'], note='comments come in; the release has been watched'),
        M('business.tag', 'media.tag', src='model', business='Inkwell', project='Harbor Walk', expect='ok', observe=RF + ['projects'], note='named on the release: only views from now on count'),
        M('business.tag', 'media.tag', src='model', business='@inkwell.ink', project='Harbor Walk', expect='refused'),
        localfans_(expect='ok', observe=['services']),
        M('business.tag', 'media.tag', src='model', business='Inkwell', item='c1', expect='ok', observe=RF + ['outlets'], note='a fan asked: told, and decides now'),
        M('business.tag', 'media.tag', src='model', business='Inkwell', item='c2', expect='ok'),
        M('business.tag', 'media.tag', src='model', business='Inkwell', item='c3', expect='ok'),
        M('business.tag', 'media.tag', src='model', business='Inkwell', item='c4', expect='ok'),
        M('business.tag', 'media.tag', src='model', business='Inkwell', item='m16', expect='ok', observe=RF),
        M('business.tag', 'media.tag', src='model', business='Inkwell', item='c1', expect='refused'),
        M('business.tag', 'media.tag', src='model', business='Corner Bakery', item='c5', expect='ok', observe=RF),
        adv(60 * 24 * 20, expect='ok', observe=RF + ['outlets', 'accounts'], note='weeks pass: people go, perks unlock, locals write in'),
        adv(60 * 24 * 40, expect='ok', observe=RF + ['outlets'], note='a second perk'),
    ]},
]
family('services', ['service.list', 'service.use', 'service.reply', 'business.tag'], services_)

# ---------------------------------------------------------------- what time does to things held, clothes and threads (P06.5)
def pocket_fixed():
    """v1's things after the lighter scenario's last step, with the lighter still in Sam's pocket (see the step's differs)."""
    import json, pathlib
    fx = pathlib.Path(__file__).resolve().parents[3] / 'fixtures/parity/timepass.json'
    if not fx.exists(): return {}
    rec = json.loads(fx.read_text(encoding='utf-8'))['recorded']
    if len(rec) < 2: return {}
    steps = rec[1]['steps']
    before = {i['name']: i for i in steps[-2]['seen']['items']}
    return {'items': [dict(i, holder=before[i['name']]['holder']) if i['name'] == 'lighter' else i for i in steps[-1]['seen']['items']]}
def upkeep_(src='user', **kw):
    ex = split(kw)
    return S(L('upkeep.config', **kw), [V('meter.upkeep', kw)], src=src, **ex)
IT = ['items']
timepass_ = [
    {'name': 'set down, changed out of, dropped', 'steps': [
        place("Robin's bedroom", kind='room'), place('Kitchen', kind='room'),
        cadd('Robin', location='Kitchen', player=True), cadd('Sam', location='Kitchen'),
        item('mug', carriedBy='Robin'), item('phone', carriedBy='Robin'), item('umbrella', carriedBy='Sam'), item('pocket notebook', carriedBy='Sam'),
        imove('pocket notebook', carriedBy='Sam', hands=0, expect='ok', note='put away'),
        item('jeans', wornBy='Robin'), item('reading glasses', wornBy='Robin'), item('shirt', wornBy='Sam'),
        pair('thread.add', 'story.thread', src='model', title='Who sent the letter', kind='mystery', expect='ok'),
        pair('thread.add', 'story.thread', src='model', title='The long con', kind='mission', expect='ok'),
        adv(20, expect='ok', observe=IT, note='a mug held 20 minutes stays in hand'),
        adv(15, expect='ok', observe=IT, note='after 30 minutes the mug is put down; the phone stays'),
        adv(12 * 60, expect='ok', observe=IT, note='carried 12 hours: set down where they are (put away: stays)'),
        adv(20 * 60, expect='ok', observe=IT + ['offscreen'], note='no upkeep set: nobody changes'),
        upkeep_(rules=[], sleep={'after': 300, 'text': 'slept'}, expect='ok'),
        imove('mug', carriedBy='Robin', hands=1, expect='ok'),
        adv(20 * 60, expect='ok', observe=IT + ['offscreen'], note="a night: yesterday's clothes to the bedroom (glasses stay on)"),
        item('scarf', wornBy='Sam'),
        adv(60, expect='ok', observe=IT + ['offscreen'], note='an hour: nobody changes'),
        pair('thread.set', 'story.update', src='model', thread='Who sent the letter', detail='a postmark from the coast', expect='ok', note='touched today'),
        adv(29 * 24 * 60, expect='ok', observe=TH),
        adv(2 * 24 * 60, expect='ok', observe=TH, note='30 days untouched: dropped (a mission stays)'),
    ]},
    {'name': 'a lighter put away stays put', 'steps': [
        place('Kitchen', kind='room'), cadd('Sam', location='Kitchen', player=True),
        item('lighter', carriedBy='Sam'), imove('lighter', carriedBy='Sam', hands=0, expect='ok', observe=IT),
        adv(40, expect='ok', observe=IT, differs='v1 sets down a cup, lighter or book even once it is put away, and leaves it marked put away; v2 keeps what is put away, as v1 does for 12 hours', v2expect='ok', v2seen=pocket_fixed()),
    ]},
    {'name': 'facing someone who left', 'steps': [
        place('Kitchen', kind='room'), place('Hall', kind='room'),
        cadd('Robin', location='Kitchen', player=True), cadd('Sam', location='Kitchen'), cadd('Jo', location='Kitchen'),
        pos('Robin', to='Sam', facing='toward', distance='close', expect='ok'),
        pos('Jo', to='Sam', facing='side-on', expect='ok'),
        pos('Sam', to='Robin', facing='toward', expect='ok'),
        cmove('Sam', 'Hall', expect='ok'),
        cmove('Jo', 'Hall', expect='ok'),
        S({'op': '@turn'}, [V('touch.settle', {}), V('bed.pass', {})], src='campaign', expect='ok', observe=['people'], note='after the turn: nobody faces someone who is not there (Jo followed Sam)'),
    ]},
]
# Rule conditions on threads, projects, outlets and shoots (rules, with story and media): added at P06.5.
CONDS = [{'id': 'letter', 'when': {'thread': 'Who sent the letter', 'status': 'open'}, 'note': 'The letter is a mystery.'},
         {'id': 'seller', 'when': {'project': 'Harbor Walk', 'stage': 'released', 'salesAtLeast': 2}, 'note': 'It sells.'},
         {'id': 'popular', 'when': {'outlet': 'Fansite', 'registered': True, 'metric': 'followers', 'atLeast': 500}, 'note': 'Popular.'},
         {'id': 'small', 'when': {'outlet': 'fansite', 'metric': 'followers', 'below': 500}, 'note': 'Small.'},
         {'id': 'planned', 'when': {'shoot': 'planned'}, 'note': 'A shoot waits.'},
         {'id': 'rolling', 'when': {'shoot': 'on'}, 'note': 'Rolling.'},
         {'id': 'any', 'when': {'shoot': 'any'}, 'note': 'Shooting.'}]
CIDS = [c['id'] for c in CONDS]
CONDS1 = [{**c, 'then': [{'op': 'meter.add', 'meter': 'Hits', 'owner': 'Robin', 'delta': 1}]} for c in CONDS]
CONDS2 = [{**c, 'then': [V('meter.add', {'meter': 'Hits', 'owner': 'Robin', 'delta': 1})]} for c in CONDS]
rules_ += [
    {'name': 'conditions on threads, projects, outlets and shoots', 'steps': [
        place('Studio'), cadd('Robin', location='Studio', player=True), cadd('Sam', location='Studio'),
        mdef('Hits', expect='ok'),
        campaign(CONDS1, v2rules=CONDS2, expect='ok'),
        rpass(CIDS, expect='ok', observe=['ruleLog'], note='none of them exists yet'),
        pair('thread.add', 'story.thread', src='model', title='Who sent the letter', kind='mystery', expect='ok'),
        M('outlet.add', 'media.outlet', name='Fansite', metrics={'followers': 120}, expect='ok'),
        M('project.add', 'media.project', src='model', title='Harbor Walk', participants=['Robin', 'Sam'], expect='ok'),
        rpass(CIDS, expect='ok', observe=['ruleLog'], note='an open thread; a small site'),
        M('project.release', 'media.release', src='model', project='Harbor Walk', outlet='Fansite', handle='@rs', access='ppv', priceCents=900, expect='ok'),
        M('sale.record', 'media.sale', src='model', project='Harbor Walk', count=3, expect='ok'),
        M('outlet.metric', 'media.metric', outlet='Fansite', key='followers', value=900, expect='ok'),
        M('shoot.plan', 'media.shootPlan', src='model', title='Quick one', expect='ok'),
        rpass(CIDS, expect='ok', observe=['ruleLog'], note='released and selling; registered by posting, now popular; a plan waits'),
        M('shoot.start', 'media.shootStart', src='model', expect='ok'),
        pair('thread.set', 'story.update', src='model', thread='Who sent the letter', status='done', expect='ok'),
        rpass(CIDS, expect='ok', observe=['ruleLog'], note='rolling'),
    ]},
]
family('rules', ['rule.set', 'capacity.set', 'macro'], rules_)
family('timepass', ['item.add', 'item.move', 'upkeep.config', 'clock.advance'], timepass_)
print('ok people')
