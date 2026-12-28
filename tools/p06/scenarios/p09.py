# P09 parity scenarios: the living world against Continuum Next 0.99.160 (citylife.js runCityLife; goals.js planOptions, goalConflicts).
# Run: python -I tools/p06/scenarios/p09.py
# then node tools/p06/legacy-record.mjs <reference checkout> --write citylife goalplans, and review both diffs.
# Made-up people and places only. People and places are added in the order of their names, the order v2 takes them in.
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from lib import *  # noqa: E402,F403


def L(op, **kw): return {'op': op, **kw}
def resident(name, **kw): return S(L('resident.add', name=name, **kw), [V('resident.add', {'name': name, **kw})], src='campaign', expect='ok')
def open_(name, hours): return S(L('place.set', place=name, hours=hours), [V('hours.set', {'place': name, 'hours': hours})], expect='ok')
def life(src='campaign', **kw):
    ex = split(kw)
    return S(L('citylife.start', **kw), [V('city.life', kw)], src=src, **ex)
SEEN = ['cityLife', 'cityPeople', 'closures']
DISTRICTS = ['Alder Row', 'Birch Hill', 'Canal Side']
VENUES = [('Amber Bar', 'bar'), ('Bolt Gym', 'gym'), ('Clay Studio', 'studio'), ('Dot Books', 'books'), ('Ember Bakery', 'bakery'), ('Fern Cafe', 'café'), ('Glass Gallery', 'gallery'), ('Hush Club', 'club')]
def town(): return [x for d in DISTRICTS for x in [place(d, kind='district')]] + [x for n, k in VENUES for x in (place(n, kind=k), open_(n, '09:00–17:00'))]
PEOPLE = [('Ada Finch', 31), ('Ben Marsh', 34), ('Cleo Voss', 29), ('Dov Hart', 38), ('Eli Brook', 27), ('Fay Lund', 33), ('Gus Orr', 61), ('Hal Quint', 45), ('Ida Rowe', 41), ('Jon Sable', 36)]
def folk(**kw): return [resident(n, age=a, home=DISTRICTS[i % 3], **kw) for i, (n, a) in enumerate(PEOPLE)]
DAY = 1440

citylife = [
    {'name': 'a year and a half of weeks: people, partners, trips, moves, venues', 'steps': [
        *town(), *folk(inWorld=True), life(since='2026-01-07', rate=0.3, trips=['Port Ellery', 'visiting a cousin'], expect='ok'),
        *[clock(7 * DAY) for _ in range(3)],
        S(L('clock.advance', minutes=60 * DAY), [V('clock.advance', {'minutes': 60 * DAY})], expect='ok', observe=SEEN, note='several weeks at once'),
        S(L('clock.advance', minutes=300 * DAY), [V('clock.advance', {'minutes': 300 * DAY})], expect='ok', observe=SEEN),
        S(L('clock.advance', minutes=200 * DAY), [V('clock.advance', {'minutes': 200 * DAY})], expect='ok', observe=SEEN, note='the oldest happenings give way'),
    ]},
    {'name': 'canon is left alone: the cast, people tied to it, people already spoken for', 'steps': [
        *town(), char('Ada Finch', player=True), char('Robin'),
        resident('Ada Finch', age=31, inWorld=True), resident('Ben Marsh', age=34, inWorld=True, home='Alder Row', ties=[{'to': 'Robin', 'text': 'brother'}]),
        resident('Cleo Voss', age=29, inWorld=True, home='Alder Row', about='Married, two children.'), resident('Dov Hart', age=30, inWorld=True, home='Birch Hill'),
        resident('Eli Brook', age=28, home='Birch Hill'), resident('Fay Lund', age=17, inWorld=True, home='Birch Hill'),
        life(since='2026-01-07', rate=0.3, expect='ok'),
        S(L('clock.advance', minutes=360 * DAY), [V('clock.advance', {'minutes': 360 * DAY})], expect='ok', observe=SEEN),
    ]},
    {'name': 'when nobody set it: six weeks before, at the usual pace; off: nothing', 'steps': [
        *town(), *folk(),
        S(L('clock.advance', minutes=30), [V('clock.advance', {'minutes': 30})], expect='ok', observe=SEEN, note='six weeks lived at once'),
        S(L('clock.advance', minutes=90 * DAY), [V('clock.advance', {'minutes': 90 * DAY})], expect='ok', observe=SEEN),
        life(since='2026-01-07', off=True, expect='ok'),
        S(L('clock.advance', minutes=90 * DAY), [V('clock.advance', {'minutes': 90 * DAY})], expect='ok', observe=SEEN, note='the city stands still'),
        life(src='model', since='2026-01-07', expect='refused'),
    ]},
]
family('citylife', ['citylife.start', 'clock.advance'], citylife, bundle='P09')


def pair(o, **kw):
    ex = split(kw)
    return S(L(o, **kw), [V(o, kw)], **ex)
def goal(who, title, **kw): return pair('goal.set', who=who, title=title, expect='ok', **kw)
def plan(title, a, b, note=None): return S(L('clock.advance', minutes=1), [V('clock.advance', {'minutes': 1})], expect='ok', note=note, ask=[{'q': 'plan', 'goal': title, 'from': f'2026-01-{a}', 'to': f'2026-01-{b}'}])
def account(who, name, cents): return S(L('account.add', name=name, owner=who, cents=cents), [V('money.account', {'name': name, 'owner': who, 'cents': cents})], expect='ok')
def off(who, a, b, what): return S({'op': 'offscreen.add', 'who': who, 'from': a, 'to': b, 'what': what}, [V('goal.offscreen', {'who': who, 'from': a, 'to': b, 'what': what})], expect='ok')

goalplans = [
    {'name': 'what someone could do in a stretch of time, and what stops them', 'steps': [
        place('Town'), place('House', parent='Town', kind='house'), place('Attic', parent='House'), place('Kitchen', parent='House'), place('Market', parent='Town'), place('Far Harbour'),
        char('Sam', at='Attic', player=True), char('Robin', at='Kitchen'), char('Ari', at='Market'), open_('Market', 'mon-sat 09:00–17:00'),
        account('Robin', 'Robin checking', 3000), item('red kite', carriedBy='Robin'), item('ladder', at='Attic'),
        goal('Robin', 'tidy the attic', needs={'place': 'Attic', 'minutes': 30}), plan('tidy the attic', '02T10:00:00', '02T16:00:00', 'the same house: no travel'),
        goal('Robin', 'buy plums', needs={'place': 'Market', 'cents': 1200, 'buys': ['basket of plums'], 'visible': ['purple fingers'], 'private': True}), plan('buy plums', '02T10:00:00', '02T16:00:00', 'across town'),
        plan('buy plums', '02T17:00:00', '02T23:00:00', 'the market is shut'), plan('buy plums', '02T10:00:00', '02T10:45:00', 'no time'),
        goal('Robin', 'see the harbour', needs={'place': 'Far Harbour'}), plan('see the harbour', '02T10:00:00', '02T16:00:00', 'nothing joins them: two hours'),
        goal('Robin', 'buy a boat', needs={'cents': 900000}, alternatives=[{'title': 'hire a boat', 'needs': {'cents': 2500, 'minutes': 180}}, {'title': 'borrow one', 'needs': {'with': ['Ari']}}]), plan('buy a boat', '02T10:00:00', '02T16:00:00', 'and the alternatives'),
        goal('Robin', 'fly the kite', needs={'items': ['red kite', 'ladder']}), plan('fly the kite', '02T10:00:00', '02T16:00:00', 'one thing is theirs, one is not'),
        goal('Robin', 'dine', needs={'with': ['Ari', 'Sam'], 'minutes': 90}), plan('dine', '02T10:00:00', '02T16:00:00', 'one can be asked, the player decides for themselves'),
        goal('Sam', 'nap'), plan('nap', '02T10:00:00', '02T16:00:00', 'never for the player'),
        goal('Robin', 'the dentist', kind='appointment', at='2026-01-02T11:00', needs={'minutes': 45}), off('Robin', '2026-01-02T10:15', '2026-01-02T10:45', 'swept the yard'),
        plan('tidy the attic', '02T10:00:00', '02T16:00:00', 'fitted in between'), plan('the dentist', '02T10:00:00', '02T16:00:00', 'at its own time'), plan('the dentist', '02T10:00:00', '02T11:20:00', 'it does not fit'),
        goal('Robin', 'the bank', kind='appointment', at='2026-01-02T11:30'), plan('the bank', '02T10:00:00', '02T16:00:00', 'two at once'),
    ]},
    {'name': 'where goals get in each other\'s way', 'steps': [
        char('Sam', player=True), char('Robin'), char('Ari'), char('Jo'), item('van'), item('red kite'),
        goal('Robin', 'move house', needs={'items': ['van']}), goal('Jo', 'fetch the piano', needs={'items': ['van', 'red kite']}), goal('Sam', 'drive about', needs={'items': ['van']}),
        goal('Ari', 'the choir', kind='appointment', at='2026-01-02T18:00', needs={'minutes': 120}),
        goal('Robin', 'supper', kind='appointment', at='2026-01-02T19:00', needs={'with': ['Ari']}),
        goal('Jo', 'cards', kind='appointment', at='2026-01-03T19:00', needs={'with': ['Ari', 'Sam']}),
        S(L('clock.advance', minutes=1), [V('clock.advance', {'minutes': 1})], expect='ok', ask=[{'q': 'clashes'}]),
    ]},
]
family('goalplans', ['goal.set', 'offscreen.add', 'clock.advance'], goalplans, bundle='P09')
print('ok citylife goalplans')
