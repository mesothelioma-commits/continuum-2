# P06.2 parity scenarios. Run: python -I tools/p06/scenarios/p06_2.py
# then node tools/p06/legacy-record.mjs <reference checkout> --write, and review both diffs.
# Stories in both engines begin on Thursday 1 January 2026 at 9 AM.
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
def pause(p, src='user', **kw): return same('clock.pause', 'clock.pause', {'paused': p}, src, **kw)
def ev_add(title, at, src='user', **kw):
    ex = split(kw)
    return S(L('event.add', title=title, at=at, **kw), [V('schedule.add', {'title': title, 'at': at, **kw})], src=src, **ex)
def ev_set(event, src='user', **kw):
    ex = split(kw)
    return S(L('event.set', event=event, **kw), [V('schedule.update', {'event': event, **kw})], src=src, **ex)
def t_start(what, minutes, src='user', **kw):
    ex = split(kw)
    return S(L('timer.start', what=what, minutes=minutes, **kw), [V('timer.start', {'what': what, 'minutes': minutes, **kw})], src=src, **ex)
def t_stop(what, src='user', **kw): return same('timer.stop', 'timer.stop', {'what': what}, src, **kw)
def wait(who, frm, about, src='user', **kw):
    ex = split(kw)
    return S(L('await.add', who=who, **{'from': frm}, about=about, **kw), [V('await.add', {'who': who, 'from': frm, 'about': about, **kw})], src=src, **ex)
def wait_done(frm, src='user', **kw):
    ex = split(kw)
    return S(L('await.done', **{'from': frm}, **kw), [V('await.done', {'from': frm, **kw})], src=src, **ex)
def cal_add(title, when, src='user', **kw):
    ex = split(kw)
    return S(L('calendar.add', title=title, when=when, **kw), [V('calendar.add', {'title': title, 'when': when, **kw})], src=src, **ex)
def cal_set(event, src='user', **kw):
    ex = split(kw)
    return S(L('calendar.set', event=event, **kw), [V('calendar.update', {'event': event, **kw})], src=src, **ex)
def climate(months, src='user', **kw):
    ex = split(kw)
    return S(L('climate.set', months=months, **kw), [V('environment.climate', {'months': months, **kw})], src=src, **ex)
def weather(text, src='user', **kw): return S(L('weather.set', text=text), [V('environment.weather', {'text': text})], src=src, **kw)
def light(lt, src='user', place=None, **kw):
    p = {'place': place} if place else {}
    return S(L('light.set', light=lt, **p), [V('environment.light', {'light': lt, **p})], src=src, **kw)


C, PL, TI, W, WC, CA, CL, LI = ['clock'], ['plans'], ['timers'], ['waits'], ['waitsChosen'], ['calendar'], ['climate'], ['light']

time_ = [
    {'name': 'the clock moves forward; a model moves it at most a day at once, and not while it is paused', 'steps': [
        adv(30, expect='ok', observe=C),
        adv(1500, src='model', expect='refused', note='more than a day'),
        adv(60, src='model', expect='ok'),
        pause(True, expect='ok', observe=C),
        adv(10, src='model', expect='refused', note='paused'),
        adv(10, expect='ok', note='by hand, a paused clock still moves'),
        pause(False, src='model', expect='refused', note='pausing is by hand'),
        pause(False, expect='ok'),
        cset('15:00', src='model', expect='ok', observe=C, note='a time of day: later today'),
        cset('9:00 am', src='model', expect='ok', observe=C, note='tomorrow morning'),
        cset('2026-01-02T08:00', src='model', expect='refused', note='a model cannot turn the clock back'),
        cset('2026-01-02T08:00', expect='ok', observe=C, note='by hand it can'),
        cset('2026-01-02 21:45', expect='ok', observe=C),
        cset('tomorrow', expect='refused'),
        cset('2026-02-30T09:00', expect='refused'),
        cset('2026-01-04T09:00', src='model', expect='refused', note='a jump of two days'),
        adv(0, expect='ok', differs='v1 accepted a zero-minute advance that changed nothing; v2 refuses it (time cannot stand still)', v2expect='refused'),
        cset('2025-12-31T09:00', expect='ok', differs='v1 let a person set the clock before the story began; v2 refuses it (the clock never goes before the beginning)', v2expect='refused'),
    ]},
    {'name': 'plans become due once, when the clock reaches them, whether it is advanced or set', 'steps': [
        ev_add('Call the landlord', '2026-01-01T10:00', expect='ok', observe=PL),
        ev_add('Coffee', '2026-01-01T08:00', expect='ok', observe=PL, note='its time has come already'),
        ev_add('Dinner', '2026-01-01 20:00', expect='ok'),
        ev_add('Gym', 'tonight', expect='refused'),
        adv(30, expect='ok', observe=PL),
        cset('10:00', expect='ok', observe=PL),
        ev_set('Call the landlord', status='done', expect='ok'),
        adv(60, expect='ok', observe=PL, note='done stays done; nothing is due twice'),
        ev_set('Dinner', at='2026-01-01T10:30', expect='ok', observe=PL, note='moved to a time already reached: due'),
        ev_set('Dinner', status='pending', expect='ok', observe=PL, note='waiting is read from its time'),
        ev_set('Dinner', status='later', expect='refused'),
        ev_set('Lunch', status='done', expect='refused'),
        ev_add('Gym', '2026-01-01T12:00', src='model', expect='ok'),
        ev_set('Gym', src='model', status='done', expect='refused', note='an hour early'),
        ev_add('Taxi', '2026-01-01T11:05', src='model', expect='ok'),
        ev_set('Taxi', src='model', status='done', expect='ok', observe=C + PL, note='five minutes early: the clock catches up'),
        ev_set('Gym', at='2026-01-01T11:00', status='done', title='Gym session', expect='ok', observe=PL),
        ev_set('Coffee', status='cancelled', detail='Rained off', expect='ok'),
        ev_add('Coffee', '2026-01-01T16:00', expect='ok'),
        ev_set('Coffee', status='done', expect='refused', note='two plans answer to it'),
        pause(True, expect='ok'),
        ev_add('Bus', '2026-01-01T11:10', src='model', expect='ok'),
        ev_set('Bus', src='model', status='done', expect='ok', observe=C + PL, note='paused: the clock stays'),
        pause(False, expect='ok'),
        adv(600, expect='ok', observe=PL),
    ]},
    {'name': 'kitchen timers run, are done, and are left too long', 'steps': [
        char('Robin'),
        t_start('lasagna', 40, overAfter=15, done='bubbling and golden', over='burnt at the edges', who='Robin', expect='ok', observe=TI),
        t_start('tea', 3, src='model', expect='ok'),
        t_start('bread', 20, who='Nobody', expect='refused'),
        adv(5, expect='ok', observe=TI),
        t_start('Lasagna', 50, overAfter=15, expect='ok', observe=TI, note='started again'),
        adv(70, expect='ok', observe=TI),
        t_stop('lasa', expect='ok', observe=TI, note='part of the name'),
        t_stop('te', expect='refused', note='two letters are too few'),
        t_stop('TEA', src='model', expect='ok'),
        t_stop('rice', expect='refused'),
    ] + [t_start(f'timer {n}', 10 + n, expect='ok') for n in range(1, 14)] + [
        adv(1, expect='ok', observe=TI, note='twelve at most: the oldest went'),
    ]},
    {'name': 'timers: differences on purpose', 'steps': [
        t_start('rice', 0, expect='ok', differs='v1 turned a timer of 0 minutes into one of 1; v2 refuses it (a value is never silently replaced)', v2expect='refused'),
    ]},
]
family('time', ['clock.advance', 'clock.set', 'clock.pause', 'event.add', 'event.set', 'timer.start', 'timer.stop'], time_)

waiting = [
    {'name': 'waiting for replies: chosen hours, answers, and meeting in person', 'steps': [
        place('Harbor View', kind='apartment'), place('Lounge', 'Harbor View'), place('Kitchen', 'Harbor View'), place('Office', kind='office'),
        char('Sam', 'Lounge', player=True), char('Robin', 'Office'),
        wait('Sam', 'Robin', 'dinner plans', at='2026-01-01T10:00', expect='ok', observe=W),
        wait('sam', 'robin', 'the weekend', expect='refused', note='already waiting on Robin'),
        wait('Sam', 'Sam', 'anything', expect='refused'),
        wait('Sam', 'the building manager', 'the broken heater', kind='business', at='2026-01-01T11:00', src='model', expect='ok', observe=W),
        wait('Sam', 'Office', 'the lease', at='2026-01-02T09:30', expect='ok', observe=W, note='a place in the story is a business'),
        wait('Sam', 'Jo', '', expect='refused'),
        wait('Sam', 'Lee', 'the party', kind='robot', expect='refused'),
        wait('Sam', 'Lee', 'the party', at='2026-01-01T08:00', expect='refused', note='before now'),
        wait('Sam', 'Jo', 'the concert tickets', at='2026-01-01T09:45', src='model', expect='ok', observe=W),
        adv(90, expect='ok', observe=W),
        wait_done('Jo', how='dropped', expect='ok'),
        wait_done('Jo', expect='refused', note='nobody waits on Jo now'),
        wait_done('the building manager', who='Sam', src='model', expect='ok'),
        wait_done('Office', how='maybe', expect='refused'),
        move('Robin', 'Kitchen', expect='ok', observe=W, note='rooms of the same home: they talk in person'),
        char('Jo Park'),
        wait('Sam', 'Jo', 'the rent', at='2026-01-01T12:00', expect='ok', observe=W, note='Jo is Jo Park now'),
        wait('Sam', 'jo park', 'the rent again', expect='refused'),
        char('Jo Lane'),
        wait('Robin', 'Jo', 'the bike', expect='refused', note='two people are called Jo'),
    ]},
    {'name': 'the engine picks when replies come: a person in waking hours, a business in office hours', 'steps': [
        char('Sam'),
        wait('Sam', 'the bank', 'the loan', kind='business', expect='ok', observe=WC),
        wait('Sam', 'Lee', 'the photos', expect='ok', observe=WC),
        cset('2026-01-01T22:30', expect='ok'),
        # A late-night wait on a person is left out here: v1's minute could fall before 8 AM (see when.ts replyTime);
        # packages/modules/test/time.test.ts checks v2's choice for every hour of a week.
        wait('Sam', 'the plumber', 'the leak', kind='business', expect='ok', observe=WC),
        adv(24 * 60, expect='ok', observe=WC),
    ]},
]
family('waiting', ['await.add', 'await.done'], waiting)

calendar = [
    {'name': 'public events, recurring and one-off; the world sets festivals and hours', 'steps': [
        place('The Anchor', kind='bar'),
        cal_add('Trivia night', 'tue', **{'from': '19:00'}, to='21:00', place='The Anchor', about='Pub quiz', price='$5', expect='ok', observe=CA),
        cal_add('Harbor Days', '07-18..07-20', src='model', expect='refused'),
        cal_add('Harbor Days', '07-18..07-20', expect='ok'),
        cal_add('Thanksgiving parade', 'fourth thu of nov', expect='ok'),
        cal_add('Art walk', 'first fri', **{'from': '18:00'}, expect='ok'),
        cal_add('Halloween', '10-31', expect='ok'),
        cal_add('Concert', '2026-10-24', src='model', place='The Anchor', expect='ok'),
        cal_add('Market', 'sat,sun', src='model', expect='ok'),
        cal_add('Gym class', 'mon-fri', expect='ok'),
        cal_add('Book fair', '2026-11-05..2026-11-08', expect='ok', observe=CA),
        cal_add('Fair', 'someday', expect='refused'),
        cal_add('Late show', 'fri', **{'from': '25:00'}, expect='refused'),
        cal_add('Trivia night', 'wed', about='Pub quiz, now on Wednesdays', expect='ok', observe=CA, note='the same title replaces it'),
        cal_set('Trivia night', cancel='2026-01-07', expect='ok'),
        cal_set('Trivia night', cancel='next week', expect='refused'),
        cal_set('Trivia night', src='model', about='Theme: films', expect='ok'),
        cal_set('Trivia night', src='model', when='thu', expect='ok', differs='v1 ignored a model naming a new day without saying so; v2 refuses it (a field is never silently dropped)', v2expect='refused'),
        cal_set('Market', when='sat', **{'from': '08:00'}, to='13:00', place='The Anchor', expect='ok', observe=CA),
        cal_set('Market', **{'from': ''}, place='', expect='ok', observe=CA),
        cal_set('Market', when='nope', expect='refused'),
        cal_set('Bingo', off=True, expect='refused'),
        cal_set('Harbor Days', off=True, src='model', expect='ok', observe=CA),
    ]},
    {'name': 'the world\'s climate, by hand', 'steps': [
        climate({'10': {'high': 59, 'low': 47, 'rain': 0.55, 'note': 'Fog most mornings'}, '7': {'high': 72, 'low': 56, 'rain': 0.1}}, seed='bayside', expect='ok', observe=CL),
        climate({'1': {'high': 50, 'low': 40}}, src='model', expect='refused'),
        climate({'13': {'high': 50, 'low': 40}}, expect='refused'),
        climate({'1': {'high': 50, 'low': 40}}, expect='ok', observe=CL, note='replaces the climate, seed and all'),
    ]},
    {'name': 'differences on purpose', 'steps': [
        cal_add('Pop-up', 'sat', place='Nowhere', expect='ok', differs='v1 kept the event with no place when the place was unknown; v2 refuses the unknown place', v2expect='refused'),
        climate({'1': {'high': 50, 'low': 40, 'rain': 1.5}}, expect='ok', differs='v1 turned a chance of rain over 1 into 1; v2 refuses it', v2expect='refused'),
    ]},
]
family('calendar', ['calendar.add', 'calendar.set', 'climate.set'], calendar)

environment = [
    {'name': 'the weather now', 'steps': [
        weather('Rain coming in off the bay', expect='ok', observe=C),
        weather('Clearing by noon', src='model', expect='ok', observe=C),
        weather('', expect='ok', observe=C),
        weather(['rain', 'sun'], expect='refused', note='weather is text'),
    ]},
    {'name': 'light: a place\'s own, and lights switched for a visit until the scene moves on', 'steps': [
        place('Flat', kind='apartment'), place('Bedroom', 'Flat'), place('Bathroom', 'Flat'), place('Street'),
        char('Sam', 'Bedroom', player=True), char('Robin', 'Bedroom'),
        light('dim', place='Bedroom', expect='ok', observe=LI, ask=[{'q': 'light', 'place': 'Bedroom'}], note='no scene yet: name the place'),
        light('dim', expect='refused', note='no place to light'),
        light('dim', src='campaign', place='Flat', expect='ok', observe=LI, ask=[{'q': 'light', 'place': 'Bathroom'}, {'q': 'light', 'place': 'Street'}]),
        light('pitch', place='Flat', expect='refused'),
        light('dark', place='Attic', expect='refused'),
        scene(location='Bedroom', expect='ok', observe=LI),
        light('dark', src='model', expect='ok', observe=LI, ask=[{'q': 'light', 'place': 'Bedroom'}, {'q': 'see', 'who': 'Sam', 'target': 'Robin'}]),
        light('dark', place='Bathroom', expect='ok'),
        scene(summary='Lights out', expect='ok', observe=LI, note='the scene stays: the lights stay'),
        scene(location='Bathroom', expect='ok', observe=LI, ask=[{'q': 'light', 'place': 'Bedroom'}, {'q': 'light', 'place': 'Bathroom'}]),
        light('lit', src='campaign', place='Bathroom', expect='ok', observe=LI, ask=[{'q': 'light', 'place': 'Bathroom'}]),
        scene(location='Street', expect='ok', observe=LI, ask=[{'q': 'light', 'place': 'Bathroom'}, {'q': 'see', 'who': 'Sam', 'target': 'Robin'}]),
    ]},
]
family('environment', ['weather.set', 'light.set'], environment)
print('ok')
