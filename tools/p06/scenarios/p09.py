# P09 parity scenarios: the living world against Continuum Next 0.99.160 (citylife.js runCityLife).
# Run: python -I tools/p06/scenarios/p09.py
# then node tools/p06/legacy-record.mjs <reference checkout> --write citylife, and review both diffs.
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
print('ok citylife')
