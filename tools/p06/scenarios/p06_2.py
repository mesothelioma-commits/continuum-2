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

# ---------------------------------------------------------------- knowledge, beliefs, privacy, memories
import re  # noqa: E402
import unicodedata  # noqa: E402


def slug(text):
    """Continuum Next's ids (src/state/model.js slug): v1 finds facts and memories only by id."""
    s = re.sub(r'[^0-9a-z]+', '-', unicodedata.normalize('NFKD', text.lower())).strip('-')
    return s[:48] or 'x'
def fid(text): return slug(text[:40])
def fnv36(t):
    h = 2166136261
    for ch in t:
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    digits, out = '0123456789abcdefghijklmnopqrstuvwxyz', ''
    while True:
        h, r = divmod(h, 36)
        out = digits[r] + out
        if not h: return out
def mid(now, text): return f'm-{fnv36(f"{now}|{text}")}'

def fact(text, src='user', **kw):
    ex = split(kw)
    return S(L('fact.add', text=text, **kw), [V('knowledge.add', {'text': text, **kw})], src=src, **ex)
def reveal(text, src='user', ref=None, **kw):
    ex = split(kw)
    return S(L('fact.reveal', fact=fid(ref or text), **kw), [V('knowledge.reveal', {'fact': text, **kw})], src=src, **ex)
def fset(f, src='user', ref=None, **kw):
    ex = split(kw)
    return S(L('fact.set', fact=fid(ref or f), **kw), [V('knowledge.update', {'fact': f, **kw})], src=src, **ex)
def fremove(text, src='user', **kw): return S(L('fact.remove', fact=fid(text)), [V('knowledge.remove', {'fact': text})], src=src, **kw)
def fchange(text, new, src='user', ref=None, **kw):
    ex = split(kw)
    return S(L('fact.change', fact=fid(ref or text), text=new, **kw), [V('knowledge.change', {'fact': text, 'text': new, **kw})], src=src, **ex)
def believe(who, src='user', **kw):
    ex = split(kw)
    return S(L('belief.set', who=who, **kw), [V('knowledge.believe', {'who': who, **kw})], src=src, **ex)
def bdrop(belief, src='user', **kw):
    ex = split(kw)
    return S(L('belief.drop', belief=belief, **kw), [V('knowledge.drop', {'belief': belief, **kw})], src=src, **ex)
def bconfirm(belief, src='user', **kw):
    ex = split(kw)
    return S(L('belief.confirm', belief=belief, **kw), [V('knowledge.confirm', {'belief': belief, **kw})], src=src, **ex)
def priv(who, src='user', **kw):
    ex = split(kw)
    return S(L('privacy.set', who=who, **kw), [V('privacy.set', {'who': who, **kw})], src=src, **ex)

FA, BE, PR = ['facts'], ['beliefs'], ['privacy']
KEY, RENT, JO = 'The spare key is under the mat', 'Rent is due on Friday', 'Jo is allergic to cats'
SALE, MOVE = 'The landlord is selling the whole building next spring', 'Robin wants to move to Portland before winter starts'
knowledge = [
    {'name': 'who knows what: private facts, told, overheard through an open door, or not', 'steps': [
        place('Flat', kind='apartment'), place('Lounge', 'Flat'), place('Bedroom', 'Flat'), place('Street'),
        char('Sam', 'Lounge', player=True), char('Robin', 'Lounge'), char('Jo', 'Bedroom'), char('Lee', 'Street'),
        fact(KEY, knownBy=['Robin'], expect='ok', observe=FA),
        fact(KEY.lower(), expect='refused', note='already recorded'),
        fact(RENT, src='campaign', expect='ok', note='everyone knows; the campaign\'s, not played'),
        fact('Sam has a scar', zone='elbow', expect='refused'),
        fact('Sam has a scar', knownBy=['Nobody'], expect='refused'),
        fact(JO, about='Jo', knownBy=['Jo'], zone='any', expect='ok'),
        fact('The bar shuts early', until='whenever', expect='refused'),
        reveal(KEY, to=['Sam'], **{'from': 'Robin'}, expect='ok', observe=FA),
        reveal(KEY, to=['Lee'], how='telepathy', expect='refused'),
        reveal(KEY, aloud=True, expect='refused', note='aloud needs who said it'),
        door('Lounge', 'Bedroom', state='closed', sound='blocks', expect='ok'),
        reveal(JO, **{'from': 'Jo'}, aloud=True, expect='ok', observe=FA, note='a shut door keeps it in: nobody hears'),
        door('Lounge', 'Bedroom', state='open', expect='ok'),
        reveal(JO, **{'from': 'Jo'}, aloud=True, to=['Lee'], how='told', expect='ok', observe=FA, note='through the open door Sam and Robin overhear; Lee is told'),
        reveal(RENT, to=['Lee'], expect='ok', note='everyone knows it already'),
        reveal('Nothing at all', expect='refused'),
        fact(SALE, knownBy=['Lee'], expect='ok'),
        reveal(SALE, expect='ok', observe=FA, note='told to nobody in particular: everyone'),
        fact(MOVE, knownBy=['Robin'], expect='ok'),
        fact('Robin wants to move to Portland before the winter starts', src='model', knownBy=['Sam'], expect='ok', observe=FA, note='nearly the same words: the fact is updated'),
        fset(RENT, text='Rent is due on the first', tags=['core'], keys='rent, money, x', expect='ok', observe=FA),
        fset('Rent is due on the first', ref=RENT, src='model', text='Rent is late', expect='refused', note='by hand only'),
        fset('Nothing at all', text='x', expect='refused'),
        fset(KEY, knownBy=['Sam', 'Robin'], expect='ok', observe=FA),
        fremove(KEY, src='model', expect='refused'),
        fremove(KEY, expect='ok', observe=FA),
        fremove(KEY, expect='refused'),
        fact('Sam is the leader now', src='model', tags=['core'], expect='ok', differs='v1 dropped a model\'s core tag without saying so; v2 refuses it (the core tag is the campaign\'s or a person\'s)', v2expect='refused'),
    ]},
    {'name': 'a fact changes behind someone\'s back; beliefs, wrong and confirmed', 'steps': [
        place('Lounge'), place('Street'),
        char('Sam', 'Lounge', player=True), char('Robin', 'Lounge'), char('Jo', 'Street'),
        scene(location='Lounge', expect='ok'),
        fact('The party is at Jo\'s place', knownBy=['Sam', 'Robin', 'Jo'], expect='ok'),
        fact('Rent is due Friday', expect='ok'),
        fchange('The party is at Jo\'s place', 'The party is at Lee\'s place', src='model', expect='ok', observe=FA + BE, note='those present learn it; Jo keeps the old version'),
        fchange('The party is at Lee\'s place', 'The party is at Lee\'s place', ref='The party is at Jo\'s place', expect='refused', note='nothing changed'),
        fchange('No such fact', 'x', expect='refused'),
        fchange('Rent is due Friday', 'Rent is due Monday', expect='ok', observe=FA, note='by hand: everyone learns it'),
        fchange('The party is at Lee\'s place', 'The party is cancelled', ref='The party is at Jo\'s place', src='campaign', toldTo=['Jo'], expect='ok', observe=FA + BE),
        believe('Sam', text='Robin is planning a surprise', certainty='suspects', source='guess', expect='ok', observe=BE),
        believe('Sam', text='Robin is planning a surprise', certainty='sure', src='model', expect='ok', observe=BE, note='the same words: that belief'),
        believe('Sam', text='Robin is planning a surprise', certainty='certain', expect='refused'),
        believe('Sam', text='It will rain', source='dream', expect='refused'),
        believe('Nobody', text='It will rain', expect='refused'),
        believe('Sam', belief='The moon is cheese', certainty='sure', expect='refused'),
        believe('Sam', certainty='sure', expect='refused', note='a new belief needs words'),
        believe('Robin', text='Sam forgot the cake', wrong=True, truth='Sam bought it yesterday', **{'from': 'Jo'}, source='told', expect='ok', observe=BE),
        believe('Sam', belief='Robin is planning a surprise', fact='The party is cancelled', expect='ok', differs=None) | {'legacy': L('belief.set', who='Sam', belief='Robin is planning a surprise', fact=fid('The party is at Jo\'s place'))},
        bconfirm('Sam forgot the cake', expect='refused', note='marked wrong'),
        bconfirm('Robin is planning a surprise', who='Sam', src='model', expect='ok', observe=FA + BE, note='Sam knows the fact again'),
        believe('Jo', text='Lee is moving away', expect='ok'),
        bconfirm('Lee is moving away', expect='ok', observe=FA, note='a new fact only Jo knows'),
        believe('Sam', text='It will rain', expect='ok'),
        bdrop('It will rain', who='Robin', expect='refused', note='not Robin\'s belief'),
        bdrop('It will rain', who='Sam', src='model', expect='ok'),
        bdrop('It will rain', expect='refused'),
        bdrop('Sam forgot the cake', expect='ok', observe=BE),
    ]},
    {'name': 'facts for one scene end when the scene moves on, or six hours later', 'steps': [
        place('Bar', kind='bar'), place('Home'),
        char('Sam', 'Bar', player=True),
        scene(location='Bar', expect='ok'),
        fact('Drinks are on Robin tonight', src='model', until='scene', expect='ok', observe=FA),
        fact('The band starts at nine. It\'s for this scene.', src='model', expect='ok', observe=FA, note='the words mark it'),
        fact('The kitchen closes at 10', until='2026-01-01T10:00', expect='ok'),
        adv(90, expect='ok', observe=FA),
        fact('The kitchen closes at 10', until='2026-01-01T23:00', expect='ok', observe=FA, note='an ended fact can be stated again'),
        scene(location='Home', expect='ok', observe=FA),
        scene(location='Bar', expect='ok', observe=FA, note='ended for good'),
        fact('Last orders soon', until='scene', expect='ok'),
        adv(400, expect='ok', observe=FA),
    ]},
    {'name': 'who may be shown or recorded', 'steps': [
        char('Robin'),
        priv('Robin', face='no', voice='yes', expect='ok', observe=PR),
        priv('Robin', src='model', tattoos='no', expect='refused', note='a model says why'),
        priv('Robin', src='model', tattoos='undecided', because='Robin said so on the call', expect='ok', observe=PR),
        priv('Robin', face='maybe', expect='refused'),
        priv('Robin', face='', expect='ok', observe=PR),
        priv('Nobody', face='no', expect='refused'),
    ]},
]
family('knowledge', ['fact.add', 'fact.reveal', 'fact.set', 'fact.remove', 'fact.change', 'belief.set', 'belief.drop', 'belief.confirm', 'privacy.set'], knowledge)

def remember(text, src='user', **kw):
    ex = split(kw)
    return S(L('memory.add', text=text, **kw), [V('memory.add', {'text': text, **kw})], src=src, **ex)
def mset(at, m, src='user', **kw):
    ex = split(kw)
    return S(L('memory.set', memory=mid(at, m), **kw), [V('memory.update', {'memory': m, **kw})], src=src, **ex)
def mremove(at, text, src='user', **kw): return S(L('memory.remove', memory=mid(at, text)), [V('memory.remove', {'memory': text})], src=src, **kw)
def policy(src='user', **kw):
    ex = split(kw)
    return S(L('memory.policy', **kw), [V('memory.policy', kw)], src=src, **ex)

ME, MP = ['memories'], ['memoryPolicy']
T0 = '2026-01-01T09:00:00'
memories = [
    {'name': 'memories: weights, whom they are about, pinned and archived, by hand and by age', 'steps': [
        place('Pier'), char('Robin', 'Pier'), char('Sam', 'Pier', player=True),
        ev_add('Dinner at the pier', '2026-01-01T19:00', expect='ok'),
        remember('Robin kissed Sam on the pier', weight=5, src='model', expect='ok', observe=ME, note='about both, from the words'),
        remember('The pier smelled of salt', event='Dinner at the pier', expect='ok'),
        remember('The gulls were loud', weight=1, expect='ok'),
        remember('Lunch was cold', event='Lunch', expect='refused'),
        remember('A long walk', weight=6, expect='refused'),
        remember('A long walk', weight=2.5, expect='refused'),
        remember('the pier smelled of salt', expect='ok', observe=ME, note='remembered again: a star more'),
        remember('Robin kissed Sam on the pier', expect='refused', note='five stars already'),
        remember('A quiet morning', about=['Nobody'], expect='refused'),
        remember('A quiet morning', about=['Sam'], expect='ok', observe=ME),
        mset(T0, 'Robin kissed Sam on the pier', pinned=True, expect='ok'),
        mset(T0, 'Robin kissed Sam on the pier', archived=True, expect='refused', note='pinned'),
        mset(T0, 'A quiet morning', weight=4, text='A quiet, rainy morning', about=[], expect='ok', observe=ME),
        mset(T0, 'The gulls were loud', text='The pier smelled of salt', expect='refused', note='another memory says that'),
        mset(T0, 'The gulls were loud', pinned='yes', expect='refused'),
        S(L('memory.set', memory='m-nothing', weight=3), [V('memory.update', {'memory': 'Nothing at all', 'weight': 3})], expect='refused'),
        mset(T0, 'The gulls were loud', src='model', weight=2, expect='refused', note='by hand only'),
        remember('A cold beer', expect='ok'),
        mremove(T0, 'A cold beer', expect='ok'),
        mremove(T0, 'A cold beer', expect='refused'),
        policy(src='model', archiveAfterDays=2, expect='refused'),
        policy(archiveAfterDays=5000, expect='refused'),
        scene(location='Pier', expect='ok'),
        policy(archiveAfterDays=2, keepWeight=3, expect='ok', observe=ME + MP, note='nothing is old enough yet'),
        adv(2 * 1440, expect='ok', observe=ME, note='old light memories go to the archive; pinned ones and ones about those in the scene stay'),
        remember('The gulls were loud', expect='ok', observe=ME, note='remembered again: back from the archive'),
        mset(T0, 'The pier smelled of salt', archived=False, expect='ok'),
        policy(archiveAfterDays=0, expect='ok', observe=ME + MP),
    ]},
]
family('memory', ['memory.add', 'memory.set', 'memory.remove', 'memory.policy'], memories)
print('ok 2')

# ---------------------------------------------------------------- relationships, love, consent
def rel_set(frm, to, src='user', **kw):
    ex = split(kw)
    return S(L('rel.set', **{'from': frm}, to=to, **kw), [V('relation.set', {'from': frm, 'to': to, **kw})], src=src, **ex)
def rel_add(frm, to, key, delta, src='user', **kw):
    return S(L('rel.add', **{'from': frm}, to=to, key=key, delta=delta), [V('relation.add', {'from': frm, 'to': to, 'key': key, 'delta': delta})], src=src, **kw)
def status(a, b, st, src='user', **kw):
    ex = split(kw)
    return S(L('rel.status', between=[a, b], status=st, **kw), [V('relation.status', {'between': [a, b], 'status': st, **kw})], src=src, **ex)
def keep(a, b, st, src='user', **kw):
    ex = split(kw)
    return S(L('rel.keep', between=[a, b], status=st, **kw), [V('relation.keep', {'between': [a, b], 'status': st, **kw})], src=src, **ex)
def track(src='user', **kw):
    ex = split(kw)
    return S(L('milestone.config', **kw), [V('relation.track', kw)], src=src, **ex)
def first(a, b, what, src='user', **kw):
    ex = split(kw)
    return S(L('milestone.add', between=[a, b], what=what, **kw), [V('relation.first', {'between': [a, b], 'what': what, **kw})], src=src, **ex)
def unfirst(a, b, what, src='user', **kw): return S(L('milestone.remove', between=[a, b], what=what), [V('relation.unfirst', {'between': [a, b], 'what': what})], src=src, **kw)
def love_on(on, src='user', **kw): return same('love.config', 'love.config', {'on': on}, src, **kw)
def love_set(who, src='user', **kw):
    ex = split(kw)
    return S(L('love.set', who=who, **kw), [V('love.set', {'who': who, **kw})], src=src, **ex)

RE, BO, TR, LO = ['relationships'], ['bonds'], ['track'], ['love']
TRACK = ['friends', 'best friends', 'attraction recognized', 'dating', 'partners', 'broken up']
relationships = [
    {'name': 'how people stand towards each other; statuses on the campaign\'s track; kept statuses; firsts', 'steps': [
        char('Sam', player=True), char('Robin'), char('Jo'),
        rel_set('Sam', 'Robin', summary='Old friends from school', values={'trust': 70, 'attraction': 20}, expect='ok', observe=RE),
        rel_set('Sam', 'Sam', summary='x', expect='refused'),
        rel_set('Sam', 'Robin', values={'trust': 150}, expect='refused'),
        rel_set('Nobody', 'Robin', summary='x', expect='refused'),
        rel_add('Robin', 'Sam', 'trust', 10, src='model', expect='ok'),
        rel_add('Sam', 'Robin', 'trust', 50, src='model', expect='ok', observe=RE, note='stays within 100'),
        rel_add('Sam', 'Robin', 'trust', 300, expect='refused'),
        rel_add('Sam', 'Robin', '', 5, expect='refused'),
        rel_set('Sam', 'Robin', summary='', expect='ok', observe=RE),
        status('Sam', 'Robin', 'close friends', expect='ok', observe=BO, note='no track yet: any status'),
        track(track=TRACK, keep=['best friends'], watch=['first kiss'], aliases={'BFFs': 'best friends'}, expect='ok', observe=TR),
        track(src='model', track=['strangers'], expect='refused'),
        status('Sam', 'Robin', 'bffs', expect='ok', observe=BO, note='another name for best friends'),
        status('Sam', 'Robin', 'Best Friends', expect='refused', note='already'),
        status('Sam', 'Robin', 'enemies', expect='refused', note='not on the track'),
        status('Sam', 'Robin', 'dating', src='model', expect='refused', note='a model says why'),
        status('Sam', 'Robin', 'dating', src='model', because='a kiss', expect='refused', note='too big a step'),
        status('Sam', 'Robin', 'attraction recognized', src='model', because='a long look', expect='ok'),
        status('Sam', 'Robin', 'partners', src='model', because='both said I love you', declared=True, expect='ok', observe=BO, note='best friends still holds'),
        status('Sam', 'Robin', 'broken up', src='model', because='the fight', expect='ok', observe=BO),
        keep('Sam', 'Robin', 'best friends', keep=False, expect='ok', observe=BO),
        keep('Sam', 'Robin', 'best friends', keep=False, expect='refused', note='already dropped'),
        keep('Sam', 'Robin', 'dating', expect='refused', note='not a status that stays'),
        keep('Sam', 'Robin', 'best friends', src='model', expect='refused', note='a model says why'),
        keep('Robin', 'Sam', 'BFFs', src='model', because='they made up', expect='ok', observe=BO),
        S(L('rel.status', between=['Sam', 'Jo'], status='friends', since=None), [V('relation.status', {'between': ['Sam', 'Jo'], 'status': 'friends', 'since': ''})], expect='ok', note='long-standing, date unknown'),
        status('Jo', 'Robin', 'friends', since='2025-06-01T12:00:00', expect='ok', observe=BO),
        first('Sam', 'Robin', 'first kiss', src='model', expect='ok'),
        first('Robin', 'Sam', 'First kiss', expect='refused', note='already recorded'),
        first('Sam', 'Robin', 'first date', src='model', before=True, expect='refused'),
        first('Sam', 'Robin', 'met at school', before=True, when='years ago', expect='ok'),
        first('Sam', 'Robin', 'first trip', at='2026-01-02T09:00:00', expect='refused', note='in the future'),
        first('Sam', 'Robin', 'first fight', at='2026-01-01T08:00:00', expect='ok', observe=BO),
        first('Sam', 'Sam', 'first nap', expect='refused'),
        unfirst('Sam', 'Robin', 'first fight', src='model', expect='refused'),
        unfirst('Sam', 'Robin', 'First fight', expect='ok'),
        unfirst('Sam', 'Robin', 'first fight', expect='refused'),
        first('Sam', 'Jo', 'first coffee', expect='ok', observe=BO),
    ]},
    {'name': 'love languages', 'steps': [
        char('Robin'),
        love_on(True, expect='ok'),
        love_on(False, src='model', expect='refused'),
        love_set('Robin', receives='touch, quality time', gives=['acts of service', 'gifts'], expect='ok', observe=LO),
        love_set('Robin', src='model', gives='gifts', expect='refused'),
        love_set('Robin', receives='money', expect='refused'),
        love_set('Robin', expect='refused', note='nothing given'),
        love_set('Robin', gives='words then praise', expect='ok', observe=LO, note='the same language once'),
        love_set('Robin', clear=True, expect='ok', observe=LO),
    ]},
]
family('relationships', ['rel.set', 'rel.add', 'rel.status', 'rel.keep', 'milestone.config', 'milestone.add', 'milestone.remove', 'love.config', 'love.set'], relationships)

def propose(title, by, src='user', **kw):
    ex = split(kw)
    return S(L('deal.propose', title=title, by=by, **kw), [V('consent.propose', {'title': title, 'by': by, **kw})], src=src, **ex)
def respond(deal, who, answer, src='user', **kw):
    ex = split(kw)
    return S(L('deal.respond', deal=deal, who=who, answer=answer, **kw), [V('consent.respond', {'deal': deal, 'who': who, 'answer': answer, **kw})], src=src, **ex)
def withdraw(deal, who, src='user', **kw): return S(L('deal.withdraw', deal=deal, who=who), [V('consent.withdraw', {'deal': deal, 'who': who})], src=src, **kw)
def terms(deal, src='user', **kw):
    ex = split(kw)
    return S(L('deal.terms', deal=deal, **kw), [V('consent.terms', {'deal': deal, **kw})], src=src, **ex)
def close(deal, st, src='user', **kw): return S(L('deal.close', deal=deal, status=st), [V('consent.close', {'deal': deal, 'status': st})], src=src, **kw)
def reopen(deal, src='user', **kw): return S(L('deal.reopen', deal=deal), [V('consent.reopen', {'deal': deal})], src=src, **kw)
def limit(who, text_, src='user', **kw):
    ex = split(kw)
    return S(L('limit.set', who=who, text=text_, **kw), [V('consent.limit', {'who': who, 'text': text_, **kw})], src=src, **ex)
def unlimit(ref, src='user', **kw): return S(L('limit.remove', limit=ref), [V('consent.unlimit', {'limit': ref})], src=src, **kw)
def stance(who, src='user', **kw):
    ex = split(kw)
    return S(L('stance.set', who=who, **kw), [V('consent.stance', {'who': who, **kw})], src=src, **ex)
def shift(who, st, toward, why, src='user', legacy_deal=None, **kw):
    ex = split(kw)
    lg = L('stance.shift', who=who, stance=st, toward=toward, why=why, **kw)
    if legacy_deal: lg['deal'] = legacy_deal
    return S(lg, [V('consent.shift', {'who': who, 'stance': st, 'toward': toward, 'why': why, **kw})], src=src, **ex)
def push(who, by, what, src='user', **kw): return S(L('push.record', who=who, by=by, what=what), [V('consent.push', {'who': who, 'by': by, 'what': what})], src=src, **kw)
def permit(who, frm, what, src='user', **kw):
    ex = split(kw)
    return S(L('permit.add', who=who, **{'from': frm}, what=what, **kw), [V('consent.permit', {'who': who, 'from': frm, 'what': what, **kw})], src=src, **ex)
def puse(ref, src='user', **kw): return S(L('permit.use', permit=ref), [V('consent.use', {'permit': ref})], src=src, **kw)
def pend(ref, src='user', **kw): return S(L('permit.end', permit=ref), [V('consent.revoke', {'permit': ref})], src=src, **kw)
def willing(who, by, what, how='ask'): return {'q': 'willing', 'who': who, 'by': by, 'what': what, 'how': how}

DE, LI2, ST, PU, PE2 = ['deals'], ['limits'], ['stances'], ['pushes'], ['permits']
consent = [
    {'name': 'agreements: answers, terms, done, cancelled and proposed again', 'steps': [
        place('Lounge'), char('Sam', 'Lounge', player=True), char('Robin', 'Lounge'), char('Jo', 'Lounge'), char('Lee'),
        propose('Road trip', 'Robin', src='model', terms=['Sam drives'], expect='ok', observe=DE, note='with those present'),
        propose('road trip', 'Sam', expect='refused', note='already open'),
        propose('Solo hike', 'Lee', expect='refused', note='nobody is with Lee'),
        propose('Dinner', 'Robin', **{'with': ['Nobody']}, expect='refused'),
        respond('Road trip', 'Sam', 'yes', src='model', expect='ok'),
        respond('Road trip', 'Jo', 'maybe', note='if we are back by Sunday', expect='ok', observe=DE),
        respond('Road trip', 'Jo', 'perhaps', expect='refused'),
        respond('Road trip', 'Lee', 'yes', expect='ok', note='Lee joins in'),
        close('Road trip', 'done', src='model', expect='refused', note='Jo has not said yes'),
        terms('Road trip', by='Jo', add=['Back by Sunday'], src='model', expect='ok', observe=DE, note='everyone else answers again'),
        terms('Road trip', expect='refused', note='nothing to change'),
        respond('Road trip', 'Robin', 'yes', expect='ok'), respond('Road trip', 'Sam', 'yes', expect='ok'), respond('Road trip', 'Lee', 'yes', expect='ok', observe=DE),
        close('Road trip', 'finished', expect='refused'),
        close('Road trip', 'done', src='model', expect='ok', observe=DE),
        respond('Road trip', 'Sam', 'no', expect='refused', note='done: propose it again'),
        reopen('Road trip', src='model', expect='refused', note='by hand only'),
        reopen('Road trip', expect='ok', observe=DE),
        reopen('Road trip', expect='refused', note='not closed'),
        close('Road trip', 'cancelled', expect='ok'),
        propose('Road trip', 'Robin', **{'with': ['Sam']}, expect='ok', note='proposed again'),
        respond('Road trip', 'Sam', 'no', expect='ok', observe=DE, note='the new one takes the answer'),
        reopen('Road trip', expect='refused', note='the newest is not closed'),
        withdraw('Road trip', 'Jo', expect='refused', note='Jo is not part of it'),
        withdraw('Road trip', 'Robin', expect='ok', observe=DE),
        withdraw('Bake sale', 'Robin', expect='refused'),
        propose('Movie night', 'Sam', **{'with': ['Robin']}, expect='ok'),
        respond('Movie night', 'Robin', 'yes', expect='ok'),
        close('Movie night', 'cancelled', expect='ok'),
        close('Movie night', 'done', src='model', expect='ok', differs='v1 let a model mark a cancelled agreement done when the story was replayed from the start; v2 always refuses it (reopen it first)', v2expect='refused'),
    ]},
    {'name': 'limits, stances and how willing someone is; pushing after a no', 'steps': [
        place('Lounge'), char('Sam', 'Lounge', player=True), char('Robin', 'Lounge'),
        limit('Sam', 'No filming', src='model', expect='ok'),
        limit('Sam', 'no filming', firm=False, expect='ok', observe=LI2, note='the same words: now soft'),
        limit('Nobody', 'No filming', expect='refused'),
        unlimit('no filming', src='model', expect='refused'),
        unlimit('Nothing at all', expect='refused'),
        unlimit('No filming', expect='ok', observe=LI2),
        stance('Sam', what='dancing', stance='enjoys', words=['dance'], note='in the kitchen', expect='ok'),
        stance('Sam', what='being filmed', stance='limit', expect='ok', note='a hard limit'),
        stance('Sam', what='karaoke', stance='meh', expect='refused'),
        stance('Sam', what='', stance='enjoys', expect='refused'),
        stance('Sam', src='model', what='karaoke', stance='loves', expect='refused'),
        stance('Sam', what='Dancing', stance='loves', expect='ok', observe=ST, ask=[willing('Sam', 'Robin', 'dance'), willing('Sam', 'Robin', 'being filmed'), willing('Sam', 'Robin', 'karaoke', 'narrate')], note='the same thing: words and note stay'),
        shift('Sam', 'dance', 'no', 'sore feet', src='model', expect='ok'),
        shift('Sam', 'dance', 'no', 'still sore', src='model', expect='refused', note='once a day'),
        shift('Sam', 'being filmed', 'yes', 'curious', expect='refused', note='a hard limit needs an agreement'),
        shift('Sam', 'knitting', 'yes', 'x', expect='refused'),
        shift('Sam', 'dance', 'maybe', 'x', expect='refused'),
        stance('Sam', what='cooking', stance='strongly dislikes', expect='ok'),
        shift('Sam', 'cooking', 'no', 'burnt the pasta', src='model', expect='refused', note='only a person makes a hard limit'),
        propose('Film the dance', 'Robin', **{'with': ['Sam']}, expect='ok'),
        respond('Film the dance', 'Sam', 'yes', expect='ok'),
        shift('Sam', 'being filmed', 'yes', 'agreed to try it', src='model', deal='Film the dance', legacy_deal='film-the-dance', expect='ok', observe=ST),
        limit('Sam', 'No tickling', expect='ok'),
        rel_set('Sam', 'Robin', values={'trust': 90}, expect='ok', observe=[], ask=[willing('Sam', 'Robin', 'tickling'), willing('Sam', 'Robin', 'cooking'), willing('Sam', 'Robin', 'dancing')]),
        push('Sam', 'Robin', 'tickling', src='model', expect='ok', observe=RE + PU),
        push('Sam', 'Robin', 'tickling', src='model', expect='ok'),
        push('Sam', 'Robin', 'a dance', src='model', expect='ok', observe=RE + PU, ask=[willing('Sam', 'Robin', 'dancing')]),
        push('Sam', 'Sam', 'x', expect='refused'),
        push('Sam', 'Robin', '', expect='refused'),
        adv(13 * 60, expect='ok', observe=[], ask=[willing('Sam', 'Robin', 'dancing'), willing('Sam', 'Robin', 'film the dance')]),
        stance('Sam', remove='dance', expect='ok'),
        stance('Sam', remove=True, what='knitting', expect='refused'),
        stance('Sam', remove=True, what='cooking', expect='ok', observe=ST),
    ]},
    {'name': 'standing go-aheads', 'steps': [
        char('Sam', player=True), char('Robin'), char('Jo'),
        permit('Robin', 'Sam', 'photograph Sam whenever', every=12, src='model', expect='ok', observe=PE2),
        permit('Sam', 'Robin', 'film Sam at practice', src='model', expect='ok', observe=PE2, note='who and from swapped: it names its own holder'),
        permit('Robin', 'Sam', 'Photograph Sam whenever', expect='ok', note='the same words again: nothing new'),
        permit('Sam', 'Sam', 'nap', expect='refused'),
        permit('Robin', 'Sam', 'cook', every=1000, expect='refused'),
        permit('Robin', 'Sam', 'photograph Sam any time', permit='photograph Sam whenever', every=6, expect='ok'),
        permit('Jo', 'Sam', 'photograph Sam any time', permit='photograph Sam any time', expect='refused', note='between other people'),
        adv(60, expect='ok'),
        puse('photograph Sam any time', src='model', expect='ok', observe=PE2),
        puse('nothing at all', expect='refused'),
        pend('film Sam at practice', src='model', expect='ok'),
        pend('film Sam at practice', expect='refused', observe=None),
    ]},
]
family('consent', ['deal.propose', 'deal.respond', 'deal.withdraw', 'deal.terms', 'deal.close', 'deal.reopen', 'limit.set', 'limit.remove', 'stance.set', 'stance.shift', 'push.record', 'permit.add', 'permit.use', 'permit.end'], consent)
print('ok 3')

# ---------------------------------------------------------------- texts
def txt(frm, to, words, src='user', **kw):
    ex = split(kw)
    return S(L('text.add', **{'from': frm}, to=to, text=words, **kw), [V('text.add', {'from': frm, 'to': to, 'text': words, **kw})], src=src, **ex)
def txt_read(who, src='user', **kw):
    ex = split(kw)
    return S(L('text.read', who=who, **kw), [V('text.read', {'who': who, **kw})], src=src, **ex)
TX = ['texts']
texting = [
    {'name': 'texts sent, arriving later, read, and answering a wait', 'steps': [
        char('Sam', player=True), char('Robin'),
        wait('Sam', 'Robin', 'dinner plans', at='2026-01-01T15:00:00', expect='ok'),
        wait('Sam', 'the landlord', 'the heater', at='2026-01-01T16:00:00', kind='business', expect='ok'),
        wait('Robin', 'Sam', 'the keys', at='2026-01-01T12:00:00', expect='ok'),
        txt('Sam', 'Robin', 'Dinner at 8?', src='model', expect='ok', observe=TX + W, note='Sam was not waiting on Robin\'s text to Robin'),
        txt('Sam', 'Robin', 'Dinner at 8?', expect='refused', note='already recorded'),
        txt('Sam', 'Robin', '   ', expect='refused'),
        txt('Sam', '', 'hi', expect='refused'),
        txt('Robin', 'Sam', 'Yes! See you then', src='model', expect='ok', observe=TX + W, note='answers Sam\'s wait on Robin'),
        txt('the landlord', 'Sam', 'Heater fixed tomorrow', at='2026-01-01T11:00:00', src='model', expect='ok', observe=TX + W, note='arrives at 11, the wait is answered'),
        txt('Robin', 'Sam', 'Running late', at='2026-01-01T08:30:00', expect='ok', note='sent earlier'),
        txt('Sam', 'Robin', 'ok', at='yesterday-ish', expect='refused'),
        txt('Jo', 'Robin', 'Hey stranger', read=True, expect='ok'),
        txt_read('Sam', src='model', expect='ok', observe=TX, note='not the landlord\'s yet: it arrives at 11'),
        adv(150, expect='ok'),
        txt_read('Sam', **{'from': 'the landlord'}, expect='ok', observe=TX),
        txt_read('Robin', **{'from': 'Sam'}, expect='ok', observe=TX),
        txt_read('Nobody', expect='ok', note='nothing to read'),
    ]},
]
family('texting', ['text.add', 'text.read'], texting)
print('ok 4')

# ---------------------------------------------------------------- body: meters, upkeep, marks, cycles
def mdef(name, src='user', **kw):
    ex = split(kw)
    return S(L('meter.define', name=name, **kw), [V('meter.define', {'name': name, **kw})], src=src, **ex)
def madd(m, delta, owner=None, src='user', **kw):
    o = {'owner': owner} if owner else {}
    return S(L('meter.add', meter=m, delta=delta, **o), [V('meter.add', {'meter': m, 'delta': delta, **o})], src=src, **kw)
def mset(m, value, owner=None, src='user', **kw):
    o = {'owner': owner} if owner else {}
    return S(L('meter.set', meter=m, value=value, **o), [V('meter.set', {'meter': m, 'value': value, **o})], src=src, **kw)
def upkeep(src='user', **kw):
    ex = split(kw)
    return S(L('upkeep.config', **kw), [V('meter.upkeep', kw)], src=src, **ex)
def clock_to(at, src='user', **kw): return same('clock.set', 'clock.set', {'at': at}, src, **kw)
def mark_add(on, what, src='user', **kw):
    ex = split(kw)
    return S(L('mark.add', on=on, what=what, **kw), [V('mark.add', {'on': on, 'what': what, **kw})], src=src, **ex)
def mark_clear(src='user', **kw):
    ex = split(kw)
    return S(L('mark.clear', **kw), [V('mark.clear', kw)], src=src, **ex)
def cyc_set(src='user', **kw):
    ex = split(kw)
    return S(L('cycle.set', **kw), [V('cycle.set', kw)], src=src, **ex)
def cyc_start(src='user', **kw):
    ex = split(kw)
    return S(L('cycle.start', **kw), [V('cycle.start', kw)], src=src, **ex)

ME, MD, OF, MK, CY = ['meters'], ['meterDefs'], ['offscreen'], ['marks'], ['cycles']
body_ = [
    {'name': 'meters: defined, moved within range, drifting back over time', 'steps': [
        char('Sam', player=True), char('Robin'),
        mdef('Hunger', expect='ok'),
        mdef('Stress', decayPerHour=1, unit='pts', bands=[{'atLeast': 70, 'text': 'on edge'}, {'atLeast': 30, 'text': 'tense'}], expect='ok'),
        mdef('Energy', id='energy', rest=100, decayPerHour=12, expect='ok'),
        mdef('Tension', scope='world', min=-10, max=10, hidden=True, private=True, describe='How tense the town is', expect='ok', observe=MD),
        mdef('Luck', min=5, max=5, expect='refused'),
        mdef('Luck', rest=200, expect='refused'),
        mdef('Luck', src='model', expect='refused'),
        mdef('Hunger', describe='again', expect='ok', observe=MD, note='a new meter hunger-2'),
        madd('hunger', 30, 'Sam', src='model', expect='ok'),
        madd('Hunger', 100, 'Sam', expect='refused', note='two meters are called Hunger now'),
        madd('hunger', 100, 'Sam', expect='ok', observe=ME, note='stays within 100'),
        madd('hunger', 5, expect='refused', note='whose?'),
        madd('luck', 5, 'Sam', expect='refused'),
        madd('hunger', 5, 'Nobody', expect='refused'),
        mset('energy', 40, 'Sam', src='model', expect='ok'),
        mset('energy', -20, 'Robin', expect='ok', observe=ME, note='stays within 0'),
        mset('tension', 99, src='model', expect='ok', observe=ME, note='the world\'s, at most 10'),
        mset('stress', 10, 'Sam', expect='ok'),
        mset('luck', 3, 'Sam', expect='refused'),
        mset('stress', 3, 'Nobody', src='model', expect='refused'),
        adv(1, expect='ok'), adv(1, expect='ok'), adv(1, expect='ok', observe=ME, note='small steps add up as one'),
        adv(90, expect='ok', observe=ME),
        mset('stress', 50, 'Robin', expect='ok'),
        clock_to('2026-01-01T13:00:00', expect='ok', observe=ME, note='setting the clock forward passes time too'),
        clock_to('2026-01-01T12:00:00', expect='ok', observe=ME, note='back: nothing drifts'),
    ]},
    {'name': 'upkeep in skipped time: meals, washing, a night\'s sleep', 'steps': [
        char('Sam', player=True), char('Robin'),
        mdef('Hunger', expect='ok'), mdef('Hygiene', id='hygiene', rest=100, expect='ok'), mdef('Energy', id='energy', rest=100, expect='ok'), mdef('Stress', expect='ok'),
        upkeep(rules=[{'meter': 'hunger', 'after': 240, 'above': 60, 'set': 20, 'awake': True, 'text': 'ate'}, {'meter': 'hygiene', 'after': 600, 'below': 40, 'set': 90}], sleep={'after': 300, 'set': {'stress': 0}, 'add': {'energy': 80}, 'text': 'slept'}, expect='ok', observe=['upkeep']),
        upkeep(rules=[{'meter': 'hunger', 'after': 240, 'set': 20}], expect='refused', note='above or below'),
        upkeep(src='model', rules=[], expect='refused'),
        mset('hunger', 80, 'Sam', expect='ok'), mset('hunger', 50, 'Robin', expect='ok'), mset('hygiene', 30, 'Sam', expect='ok'), mset('energy', 10, 'Sam', expect='ok'), mset('stress', 60, 'Sam', expect='ok'),
        adv(120, expect='ok', observe=ME + OF, note='too short for anything'),
        adv(300, expect='ok', observe=ME + OF, note='a meal; Robin was not hungry enough'),
        mset('hunger', 90, 'Sam', expect='ok'),
        clock_to('2026-01-02T08:00:00', expect='ok', observe=ME + OF, note='overnight: asleep, so no meal; washed; slept'),
        adv(1500, expect='ok', observe=ME + OF, note='a day and more: a meal too'),
        upkeep(expect='ok', observe=['upkeep'], note='nothing: none'),
    ]},
    {'name': 'marks: on people, things and rooms; refreshed, fading, cleared', 'steps': [
        place('Lounge'), char('Sam', 'Lounge', player=True), char('Robin', 'Lounge'),
        item('Jacket', wornBy='Sam'), item('Rug', at='Lounge'),
        scene(location='Lounge', expect='ok'),
        mark_add('Sam', 'mud', where='boots', src='model', expect='ok'),
        mark_add('Sam', 'Mud', where='Boots', hours=2, expect='ok', observe=MK, note='the same mark: refreshed, now fading'),
        mark_add('Jacket', 'lipstick', where='collar', clearedBy=['wash', 'dry clean'], src='model', expect='ok'),
        mark_add('Rug', 'wine stain', clearedBy='scrub', expect='ok'),
        mark_add("Sam's bed sheets", 'sweat', src='model', expect='ok', observe=MK, note='not tracked: on the room'),
        mark_add('Sam', 'tan', hours=2000, expect='refused'),
        mark_add('Sam', '', expect='refused'),
        mark_add('x' * 70, 'dust', expect='refused', note='too long to be a thing'),
        adv(150, expect='ok', observe=MK, note='the mud faded'),
        mark_add('Sam', 'mud', where='boots', expect='ok'),
        mark_clear(on='Sam', by='scrub', expect='ok', observe=MK, note='mud is washed off, not scrubbed'),
        mark_clear(on='Jacket', what='lipstick (a smudge)', src='model', expect='ok', observe=MK),
        mark_clear(on='Rug', where='edge', expect='ok', observe=MK, note='nothing there: fine'),
        mark_clear(on='the moon', expect='refused'),
        mark_clear(mark='nothing-here', expect='refused'),
        mark_clear(on='Lounge', what='wine', expect='ok', observe=MK, note='the rug\'s stain is not on the lounge itself'),
        mark_clear(on='Sam', expect='ok', observe=MK),
    ]},
    {'name': 'cycles: day and phase follow the clock; day 1 begins again', 'steps': [
        char('Robin'), char('Sam', player=True),
        cyc_set(owner='Robin', name='Period', length=28, day1='2025-12-30T00:00:00', phases=[{'from': 1, 'to': 5, 'name': 'period', 'text': 'cramps'}, {'from': 12, 'to': 16, 'name': 'fertile'}], private=True, expect='ok', observe=CY),
        cyc_set(owner='Robin', name='Moon', length=1, expect='refused'),
        cyc_set(owner='Robin', name='Moon', length=10, phases=[{'from': 3, 'to': 12}], expect='refused'),
        cyc_set(owner='Nobody', name='Moon', expect='refused'),
        cyc_set(src='model', owner='Robin', name='Moon', expect='refused'),
        cyc_set(owner='Sam', name='Training block', length=7, expect='ok'),
        cyc_set(cycle='Period', length=14, expect='refused', note='a phase runs to day 16'),
        cyc_set(cycle='Training block', length=10, day1='2026-01-01T00:00:00', expect='ok', observe=CY),
        adv(10 * 1440, expect='ok', observe=CY),
        cyc_start(owner='Robin', src='model', expect='ok', observe=CY),
        cyc_start(cycle='Moon', expect='refused'),
        cyc_start(owner='Nobody', expect='refused'),
        cyc_set(cycle='Period', private=False, expect='ok', observe=CY),
    ]},
]
family('body', ['meter.define', 'meter.add', 'meter.set', 'upkeep.config', 'mark.add', 'mark.clear', 'cycle.set', 'cycle.start'], body_)
print('ok 5a')

# ---------------------------------------------------------------- fluids
def fset(who, kind, src='user', **kw):
    ex = split(kw)
    return S(L('fluid.set', who=who, kind=kind, **kw), [V('fluid.set', {'who': who, 'kind': kind, **kw})], src=src, **ex)
def frel(who, kind, on, src='user', **kw):
    ex = split(kw)
    return S(L('fluid.release', who=who, kind=kind, on=on, **kw), [V('fluid.release', {'who': who, 'kind': kind, 'on': on, **kw})], src=src, **ex)
def expected(who, kind): return {'q': 'expected', 'who': who, 'kind': kind}
FL, FG = ['fluids'], ['fluidLog']
fluids_ = [
    {'name': 'profiles, amounts from the profile, landing as marks that dry', 'steps': [
        place('Bedroom'), char('Sam', 'Bedroom', player=True), char('Robin', 'Bedroom'),
        item('Sheet', at='Bedroom'),
        scene(location='Bedroom', expect='ok'),
        fset('Robin', 'squirt', expect='ok', observe=FL, note='standard amounts'),
        fset('Sam', 'semen', typical=4, recoverHours=24, label='cum', dries='dried and flaky', verb='comes', often='most times', dryHours=2, expect='ok', observe=FL),
        fset('Robin', 'leak', typical=5, low=2, high=8, bladder=False, expect='ok', note='bladder stays: the standard leak is a bladder one'),
        fset('Robin', 'sweat', expect='refused', note='typical is needed'),
        fset('Robin', 'Squirt!', expect='refused'),
        fset('Robin', 'squirt', typical=50, low=60, expect='refused'),
        fset('Robin', 'squirt', typical=50, high=40, expect='refused'),
        fset('Nobody', 'squirt', expect='refused'),
        fset('Robin', 'squirt', src='model', expect='refused'),
        frel('Robin', 'squirt', 'Sheet', where='middle', ml=80, src='model', expect='ok', observe=MK + FG + FL, ask=[expected('Robin', 'squirt'), expected('Sam', 'semen')]),
        adv(60, expect='ok', observe=MK, ask=[expected('Sam', 'semen')]),
        frel('Robin', 'squirt', 'Sheet', where='Middle', src='model', expect='ok', observe=MK + FG, note='the same spot adds up; the amount comes from the profile'),
        frel('Sam', 'semen', 'Robin', where='inside her mouth', src='model', expect='ok', observe=MK + FG + FL),
        adv(20, expect='ok', ask=[expected('Sam', 'semen')], note='soon after: much less'),
        frel('Sam', 'semen', 'Robin', where='stomach', src='model', expect='ok', observe=MK + FG),
        frel('Sam', 'semen', 'the duvet', expect='ok', observe=MK, note='not tracked: on the room'),
        frel('Robin', 'semen', 'Sam', expect='refused', note='no such profile'),
        frel('Robin', 'squirt', 'Sam', ml=9000, expect='refused'),
        frel('Robin', 'squirt', 'x' * 70, expect='refused'),
        mdef('Bladder', id='bladder', expect='ok'), mset('bladder', 90, 'Robin', expect='ok', ask=[expected('Robin', 'squirt'), expected('Robin', 'leak')], observe=[], note='a full bladder means more'),
        adv(7 * 60, expect='ok', observe=MK, note='the inside one is gone; the rest dried'),
    ]},
]
family('fluids', ['fluid.set', 'fluid.release'], fluids_)
print('ok 5b')

# ---------------------------------------------------------------- intimacy: body, touch, acts, arousal
def body_set(who, src='user', **kw):
    ex = split(kw)
    return S(L('body.set', who=who, **kw), [V('physique.measure', {'who': who, **kw})], src=src, **ex)
def anatomy(who, has, src='user', **kw):
    return S(L('anatomy.set', who=who, has=has), [V('physique.anatomy', {'who': who, 'has': '' if has is None else has})], src=src, **kw)
def phys(src='user', **kw):
    ex = split(kw)
    return S(L('physical.config', **kw), [V('physique.config', kw)], src=src, **ex)
def contact(a, b, kind, src='user', **kw):
    ex = split(kw)
    return S(L('contact.set', a=a, b=b, kind=kind, **kw), [V('touch.set', {'a': a, 'b': b, 'kind': kind, **kw})], src=src, **ex)
def uncontact(a, src='user', **kw):
    ex = split(kw)
    return S(L('contact.end', a=a, **kw), [V('touch.end', {'a': a, **kw})], src=src, **ex)
def act(a, b, spec, src='user', **kw):
    ex = split(kw)
    return S(L('act.set', a=a, b=b, spec=spec, **kw), [V('touch.act', {'a': a, 'b': b, 'spec': spec, **kw})], src=src, **ex)
def unact(a, src='user', **kw):
    ex = split(kw)
    return S(L('act.end', a=a, **kw), [V('touch.stop', {'a': a, **kw})], src=src, **ex)
def turn(**kw): return S({'op': '@turn'}, [V('touch.settle', {}), V('bed.pass', {})], src='campaign', **kw)
def bcfg(src='user', **kw):
    ex = split(kw)
    return S(L('bed.config', **kw), [V('bed.config', kw)], src=src, **ex)
def bprof(who, src='user', **kw):
    ex = split(kw)
    return S(L('bed.profile', who=who, **kw), [V('bed.profile', {'who': who, **kw})], src=src, **ex)
def breveal(who, src='user', **kw):
    ex = split(kw)
    return S(L('bed.reveal', who=who, **kw), [V('bed.reveal', {'who': who, **kw})], src=src, **ex)
def stance_set(who, what, st, src='user', **kw): return S(L('stance.set', who=who, what=what, stance=st), [V('consent.stance', {'who': who, 'what': what, 'stance': st})], src=src, **kw)

BJ = {'act': {'id': 'blowjob', 'label': 'Blowjob', 'family': 'oral', 'contact': 'oral', 'needs': {'b': ['penis']}},
      'position': {'id': 'kneeling', 'label': 'Kneeling', 'fits': ['oral'], 'a': {'pose': 'kneeling', 'facing': 'toward'}, 'b': {'pose': 'standing'}}}
CUNNI = {'act': {'id': 'cunnilingus', 'label': 'Going down', 'family': 'oral', 'contact': 'oral', 'needs': {'b': ['vulva']}}}
TWO_PENIS = {'act': {'id': 'frot', 'label': 'Frot', 'family': 'rub', 'needs': {'a': ['penis'], 'b': ['penis']}}}
WATCH = {'act': {'id': 'show', 'label': 'Watching', 'family': 'watch'}}
FINGER = {'act': {'id': 'fingering', 'label': 'Fingering', 'family': 'hands', 'contact': 'hand-pussy', 'needs': {'b': ['vulva']}}}
BADPOS = {'act': CUNNI['act'], 'position': {'id': 'standing', 'label': 'Standing', 'fits': ['penetration']}}
BO2, PH, CO, AC, PE, IT, BD = ['bodies'], ['physical'], ['contacts'], ['acts'], ['people'], ['items'], ['bed']
intimacy = [
    {'name': 'bodies: measurements in any unit, anatomy, physical settings', 'steps': [
        char('Sam', player=True), char('Robin'),
        body_set('Robin', values={'height': 66, 'bust': 36, 'waist': 28}, unit='in', expect='ok'),
        body_set('Sam', field='erectLength', value=15, unit='cm', expect='ok'),
        body_set('Sam', field='weight', value=180, unit='lb', expect='ok', observe=BO2),
        body_set('Robin', field='wingspan', value=2, expect='refused'),
        body_set('Robin', field='height', value=-3, expect='refused'),
        body_set('Robin', field='height', value=5, unit='yd', expect='refused'),
        body_set('Robin', src='model', field='height', value=1700, expect='refused'),
        body_set('Robin', values={'waist': ''}, expect='ok', observe=BO2),
        anatomy('Sam', ['penis'], expect='ok'),
        anatomy('Robin', ['vulva', 'breasts', 'vulva'], expect='ok', observe=BO2),
        anatomy('Robin', ['tail'], expect='refused'),
        anatomy('Robin', ['vulva'], src='model', expect='refused'),
        anatomy('Robin', None, expect='ok', observe=BO2, note='read from the story again'),
        phys(erectMeter='arousal', erectAt=40, intimateNote='Write it plainly.', expect='ok', observe=PH),
        phys(src='model', erectAt=10, expect='refused'),
        phys(intimateNote='', expect='ok', observe=PH),
    ]},
    {'name': 'touch and acts: lengths, bodies that fit, limits, clothes, rooms', 'steps': [
        place('Bedroom'), place('Lounge'), place('Garden'), char('Sam', 'Bedroom', player=True), char('Robin', 'Bedroom'), char('Jo', 'Garden'),
        item('Jeans', wornBy='Sam'), item('Panties', wornBy='Robin'), item('Dress', wornBy='Robin'),
        anatomy('Sam', ['penis'], expect='ok'), anatomy('Robin', ['vulva', 'breasts'], expect='ok'),
        contact('Sam', 'Robin', 'hug', src='model', expect='ok'),
        contact('Sam', 'Robin', 'kiss', minutes=1, src='model', expect='ok', note='a model\'s at least the usual 3'),
        contact('Robin', 'Sam', 'hand-waist', minutes=2, expect='ok', observe=CO),
        contact('Sam', 'Jo', 'hug', expect='refused'),
        contact('Sam', 'Sam', 'hug', expect='refused'),
        contact('Sam', 'Robin', 'wrestle', expect='refused'),
        contact('Robin', 'Sam', 'oral', expect='ok', observe=CO + IT, note='Sam\'s jeans come off'),
        adv(4, expect='ok', observe=CO),
        uncontact('Sam', kind='hug', src='model', expect='ok', observe=CO),
        contact('Sam', 'Robin', 'hold-hands', expect='ok'),
        turn(expect='ok', observe=CO),
        move('Sam', 'Lounge', expect='ok'), move('Robin', 'Lounge', expect='ok'),
        turn(expect='ok', observe=CO, note='held hands go along; the rest ends'),
        uncontact('Sam', expect='ok'),
        act('Sam', 'Robin', BJ, src='model', expect='ok', observe=AC + CO + PE + IT, note='the bodies fit the other way: Robin goes down on Sam'),
        act('Sam', 'Robin', TWO_PENIS, expect='refused'),
        act('Sam', 'Robin', BADPOS, expect='refused'),
        act('Robin', 'Jo', FINGER, expect='refused', note='apart'),
        act('Sam', 'Sam', CUNNI, expect='refused'),
        act('Sam', 'Robin', CUNNI, minutes=20, src='model', expect='ok', observe=AC + CO + IT, note='replaces the blowjob; the dress opens, the panties come off'),
        unact('Sam', src='model', expect='ok', observe=AC + CO),
        unact('Nobody', expect='refused'),
        uncontact('Nobody', src='model', expect='refused'),
        stance_set('Robin', 'cunnilingus', 'hard limit', expect='ok'),
        act('Sam', 'Robin', CUNNI, src='model', expect='refused', note='over Robin\'s limit'),
        act('Sam', 'Robin', CUNNI, expect='ok', note='by hand it is recorded'),
        act('Robin', 'Sam', WATCH, expect='ok', observe=AC),
        act('Jo', 'Sam', WATCH, expect='refused', note='Jo is not there'),
        adv(30, expect='ok', observe=AC + CO),
    ]},
    {'name': 'arousal over a scene: pace, orgasms, recovery, discovery', 'steps': [
        place('Bedroom'), char('Sam', 'Bedroom', player=True), char('Robin', 'Bedroom'), char('Jo', 'Bedroom'),
        anatomy('Robin', ['vulva', 'breasts'], expect='ok'), anatomy('Jo', ['vulva'], expect='ok'),
        mdef('Arousal', id='arousal', expect='ok'),
        bcfg(on=True, discover=True, expect='ok'),
        bcfg(src='model', on=False, expect='refused'),
        bcfg(climax='random', expect='refused'),
        bprof('Robin', speed='quick', comesFrom='oral', moves='warm: kiss my neck; close: slower; edge: don\'t stop', tells=['close: breath catches'], likes='hair pulled gently', noes='no biting', talk='quiet', multiple=True, expect='ok'),
        bprof('Sam', recovery=20, expect='ok'),
        bprof('Jo', comesFrom=['penetration'], speed='slow', expect='ok', observe=BD),
        bprof('Robin', src='model', speed='slow', expect='refused'),
        bprof('Robin', speed='glacial', expect='refused'),
        bprof('Robin', recovery=500, expect='ok', differs='a recovery past 240 minutes is refused (v1 set it to 240)', v2expect='refused'),
        bprof('Robin', recovery=240, expect='ok'),
        mset('arousal', 25, 'Robin', expect='ok'), mset('arousal', 10, 'Sam', expect='ok'), mset('arousal', 85, 'Jo', expect='ok'),
        turn(expect='ok', observe=BD + ME),
        act('Sam', 'Robin', CUNNI, minutes=60, expect='ok'),
        act('Robin', 'Jo', FINGER, minutes=60, expect='ok'),
        adv(10, expect='ok'),
        turn(expect='ok', observe=BD + ME, note='Jo cannot come from fingers: 89 at most'),
        adv(10, expect='ok'),
        turn(expect='ok', observe=BD + ME),
        mset('arousal', 40, 'Robin', expect='ok'),
        turn(expect='ok', observe=BD + ME, note='Robin came, and with multiple stays worked up'),
        mset('arousal', 90, 'Sam', expect='ok'), turn(expect='ok'),
        mset('arousal', 20, 'Sam', expect='ok'), turn(expect='ok', observe=BD + ME, note='Sam came'),
        adv(10, expect='ok'), turn(expect='ok', observe=ME, note='Sam is recovering'),
        adv(15, expect='ok'), turn(expect='ok', observe=ME),
        breveal('Robin', text='likes it slow', expect='ok'),
        breveal('Robin', src='model', expect='refused'),
        breveal('Jo', expect='ok', observe=BD),
        bprof('Jo', clear=True, expect='ok', observe=BD),
        adv(60, expect='ok'), turn(expect='ok', observe=BD + ME, note='the acts ran out'),
    ]},
]
family('intimacy', ['body.set', 'anatomy.set', 'physical.config', 'contact.set', 'contact.end', 'act.set', 'act.end', 'bed.config', 'bed.profile', 'bed.reveal'], intimacy)
print('ok 5c')

# ---------------------------------------------------------------- substances
def sdef(src='user', **kw):
    ex = split(kw)
    return S(L('substance.define', **kw), [V('substance.define', kw)], src=src, **ex)
def suse(who, src='model', **kw):
    ex = split(kw)
    return S(L('substance.use', who=who, **kw), [V('substance.use', {'who': who, **kw})], src=src, **ex)
def sstock(stash, src='model', **kw):
    ex = split(kw)
    return S(L('substance.stock', stash=stash, **kw), [V('substance.stock', {'stash': stash, **kw})], src=src, **ex)
def sset(who, sub, src='user', **kw):
    ex = split(kw)
    return S(L('substance.set', who=who, substance=sub, **kw), [V('substance.set', {'who': who, 'substance': sub, **kw})], src=src, **ex)
def scfg(src='user', **kw):
    ex = split(kw)
    return S(L('substance.config', **kw), [V('substance.config', kw)], src=src, **ex)
def sprof(who, sub, text, src='user', **kw): return S(L('substance.profile', who=who, substance=sub, text=text), [V('substance.profile', {'who': who, 'substance': sub, 'text': text})], src=src, **kw)

ALCOHOL = dict(id='alcohol', name='Alcohol', unit='drinks', clearPerHour=1,
    bands=[{'atLeast': 3, 'text': 'drunk'}, {'atLeast': 1, 'text': 'tipsy'}, {'atLeast': 6, 'text': 'very drunk'}],
    forms=[{'id': 'beer', 'name': 'Beer', 'amount': 1}, {'id': 'shot', 'name': 'Shot', 'amount': 1}, {'id': 'wine', 'name': 'Glass of wine', 'amount': 1.5, 'effects': {'calm': 5}}],
    after=[{'peakAtLeast': 4, 'hours': 8, 'text': 'hungover'}, {'peakAtLeast': 2, 'hours': 2, 'text': 'a bit dry'}],
    tolerance={'perUse': 0.05, 'fadeDays': 14, 'text': 'holds it well'}, mixes=[{'with': 'cannabis', 'text': 'the room spins'}],
    stashes=[{'id': 'six-pack', 'name': 'Six-pack', 'holds': 6, 'forms': ['beer']}, {'id': 'vodka', 'name': 'Bottle of vodka', 'holds': 16, 'forms': ['shot'], 'cents': 2400}])
CANNABIS = dict(id='cannabis', name='Cannabis', halfLifeMin=120, bands=[{'atLeast': 0.5, 'text': 'high'}],
    forms=[{'id': 'joint', 'name': 'Joint', 'amount': 1, 'onsetMin': 10, 'effects': {'calm': 10, 'nothing': 3}}, {'id': 'edible', 'name': 'Edible', 'amount': 2, 'onsetMin': 90}],
    tolerance={'perUse': 0.1, 'max': 2}, cravings=[{'afterHours': 24, 'text': 'wants a smoke'}, {'afterHours': 4, 'text': 'thinks about a joint'}], dependentAt=0.3)
SU = ['substances']
substances = [
    {'name': 'a night of drinks and edibles: coming on, clearing, after-effects, tolerance', 'steps': [
        char('Sam', player=True), char('Robin'),
        mdef('Calm', id='calm', expect='ok'),
        sdef(**ALCOHOL, expect='ok'), sdef(**CANNABIS, expect='ok', observe=SU + MD),
        sdef(src='model', **{**ALCOHOL, 'id': 'beer'}, expect='refused'),
        sdef(**{**ALCOHOL, 'id': 'kratom', 'halfLifeMin': 60}, expect='refused', note='both ways of clearing'),
        sdef(**{**CANNABIS, 'id': 'Weed!'}, expect='refused'),
        sdef(**{**CANNABIS, 'id': 'weed', 'forms': []}, expect='refused'),
        sdef(**{**CANNABIS, 'id': 'weed', 'dependentAt': None} if False else {k: v for k, v in {**CANNABIS, 'id': 'weed'}.items() if k != 'dependentAt'}, expect='refused', note='cravings need dependentAt'),
        sdef(**{**ALCOHOL, 'id': 'cider', 'stashes': [{'id': 'jug', 'name': 'Jug', 'holds': 4, 'forms': ['pint']}]}, expect='refused'),
        suse('Sam', form='beer', count=3, expect='ok'),
        suse('Sam', form='Glass of wine', expect='ok', observe=SU + ME),
        suse('Robin', substance='Cannabis', expect='ok', note='the first form, a joint'),
        suse('Robin', form='edible', expect='ok', observe=SU + ME),
        suse('Robin', form='pint', expect='refused'), suse('Robin', substance='kratom', expect='refused'),
        suse('Robin', substance='alcohol', form='joint', expect='refused'),
        suse('Robin', form='beer', count=0, expect='refused'), suse('Nobody', form='beer', expect='refused'),
        adv(5, expect='ok', observe=SU), adv(30, expect='ok', observe=SU),
        adv(120, expect='ok', observe=SU), adv(200, expect='ok', observe=SU),
        adv(300, expect='ok', observe=SU + ME, note='Sam is hungover'),
        suse('Sam', form='shot', expect='ok', observe=SU, note='a drink ends the hangover'),
        adv(600, expect='ok', observe=SU),
        adv(60 * 24 * 3, expect='ok', observe=SU, note='tolerance fades'),
        sset('Sam', 'alcohol', level=2, expect='ok'),
        sset('Sam', 'alcohol', level=50, expect='refused'),
        sset('Sam', 'kratom', level=1, expect='refused'),
        sset('Sam', 'kratom', tolerance=0.5, lastUse='now', expect='ok', note='not defined yet, by id'),
        sset('Sam', 'alcohol', tolerance=1.5, expect='refused'),
        sset('Sam', 'alcohol', src='model', level=0, expect='refused'),
        sset('Sam', 'alcohol', lastUse='yesterday', expect='refused'),
        sset('Robin', 'cannabis', tolerance=0.8, lastUse='2026-01-01T09:00:00', expect='ok', observe=SU),
        sset('Robin', 'cannabis', clear=True, expect='ok', observe=SU),
        scfg(afterScale=2, cravings=True, expect='ok'), scfg(afterScale=5, expect='refused'), scfg(src='model', supply=True, expect='refused'),
        adv(240, expect='ok', observe=SU),
        sprof('Sam', 'alcohol', 'gets loud and affectionate', expect='ok'),
        sprof('Robin', 'kratom', 'quiet', expect='ok'),
        sprof('Robin', 'Bad Id!', 'quiet', expect='refused'),
        sprof('Robin', 'alcohol', 'quiet', src='model', expect='refused'),
        sprof('Sam', 'alcohol', '', expect='ok', observe=SU),
    ]},
    {'name': 'supply: stocking up, and drinks drawn from the nearest stash', 'steps': [
        place('Kitchen'), place('Lounge'), char('Sam', 'Kitchen', player=True), char('Robin', 'Kitchen'), char('Jo', 'Lounge'),
        sdef(**ALCOHOL, expect='ok'),
        sstock('six-pack', who='Robin', expect='refused', note='supply is off'),
        scfg(supply=True, expect='ok'),
        sstock('six-pack', who='Robin', expect='ok'),
        sstock('Bottle of vodka', at='Kitchen', expect='ok'),
        sstock('six-pack', who='Jo', count=2, expect='ok', observe=SU + IT),
        sstock('keg', who='Jo', expect='refused'), sstock('six-pack', expect='refused'), sstock('six-pack', who='Nobody', expect='refused'),
        suse('Sam', form='beer', count=2, expect='ok', observe=SU, note='from Robin\'s six-pack'),
        suse('Sam', form='shot', count=3, expect='ok', observe=SU, note='from the bottle on the side'),
        suse('Robin', form='beer', count=4, expect='ok', observe=SU + IT, note='the last of Robin\'s'),
        suse('Sam', form='beer', expect='ok', observe=SU, note='none near: nothing drawn'),
        move('Sam', 'Lounge', expect='ok'),
        suse('Sam', form='beer', count=1.5, expect='ok', observe=SU),
        suse('Jo', form='beer', count=8, expect='ok', observe=SU + IT),
    ]},
]
family('substances', ['substance.define', 'substance.use', 'substance.stock', 'substance.set', 'substance.config', 'substance.profile'], substances)
print('ok 5d')
