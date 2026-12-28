# P06.3 parity scenarios. Run: python -I tools/p06/scenarios/p06_3.py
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

# v1 clears a field with null; v2 takes no nulls, so "" clears it (and 0 a minimum payment).
def v2of(kw): return {k: (0 if k == 'min' else '') if v is None else v for k, v in kw.items()}

# ---- money ----
def acct(name, src='user', **kw):
    ex = split(kw)
    return S(L('account.add', name=name, **kw), [V('money.account', {'name': name, **kw})], src=src, **ex)
def aset(account, src='user', **kw):
    ex = split(kw)
    return S(L('account.set', account=account, **kw), [V('money.update', {'account': account, **v2of(kw)})], src=src, **ex)
def tx(account, cents, src='user', **kw):
    ex = split(kw)
    return S(L('money.tx', account=account, cents=cents, **kw), [V('money.pay', {'account': account, 'cents': cents, **kw})], src=src, **ex)
def debt(ref, src='user', **kw):
    ex = split(kw)
    return S(L('debt.set', debt=ref, **kw), [V('money.debt', {'debt': ref, **v2of(kw)})], src=src, **ex)
def undebt(name, src='user', **kw): return S(L('debt.remove', debt=name), [V('money.removeDebt', {'debt': name})], src=src, **kw)
def msplit(account, src='user', **kw):
    ex = split(kw)
    return S(L('money.split', account=account, **kw), [V('money.split', {'account': account, **kw})], src=src, **ex)
def grow(account, kind, src='user', **kw):
    ex = split(kw)
    return S(L('account.grow', account=account, kind=kind, **kw), [V('money.grow', {'account': account, 'kind': kind, **kw})], src=src, **ex)
def bill(src='user', **kw):
    ex = split(kw)
    return S(L('bill.set', **kw), [V('money.bill', v2of(kw))], src=src, **ex)

AC, LG, DB, BL, SP = ['accounts'], ['ledger'], ['debts'], ['bills'], ['splits']
ALL = AC + LG + DB + BL
money = [
    {'name': 'accounts and the ledger', 'steps': [
        char('Sam', player=True), char('Robin'),
        acct('Checking', owner='Sam', cents=125000, expect='ok'),
        acct('Savings', owner='Sam', expect='ok'),
        acct('Offshore', src='model', expect='refused'),
        acct('Petty cash', owner='Nobody', expect='refused'),
        acct('', expect='refused'),
        acct('Checking', owner='Robin', cents=5000, expect='ok', note='a second account with the name'),
        aset('Checking', cents=1, expect='refused', note='two are called that'),
        acct('Joint', cents=-2500, expect='ok', observe=AC),
        aset('Joint', name='Everyday', expect='ok'),
        aset('Everyday', cents=100000, owner='Robin', expect='ok'),
        aset('Savings', owner=None, expect='ok'),
        aset('Nope', cents=1, expect='refused'),
        aset('Savings', src='model', cents=1, expect='refused'),
        aset('Savings', owner='Nobody', expect='refused', observe=AC),
        tx('Everyday', -450, src='model', memo='coffee', expect='ok'),
        tx('Everyday', 0, expect='refused'),
        tx('Everyday', 0.4, expect='refused', note='rounds to nothing'),
        tx('Savings', 2500.4, expect='ok', note='whole cents'),
        tx('Nowhere', 100, expect='refused'),
        adv(90, expect='ok'),
        tx('Savings', -12000, src='campaign', memo='rent share', income=True, expect='ok', observe=AC + LG),
    ]},
    {'name': 'debts: a balance, a minimum payment and a due date', 'steps': [
        char('Sam', player=True),
        debt('Visa', cents=84000, min=3500, due='2026-01-20T09:00', expect='ok', observe=DB),
        debt('Visa', cents=82000, expect='ok', observe=DB, note='paying down pays the minimum first'),
        debt('Visa', cents=80000, expect='ok', observe=DB, note='the minimum is met: nothing due'),
        debt('Visa', cents=81000, min=None, expect='ok', observe=DB),
        debt('Loan from Jo', cents=2000, owner='Sam', expect='ok'),
        debt('Loan from Mo', cents=500, owner='Nobody', expect='refused'),
        debt('Visa', due='soon', expect='refused'),
        debt('Visa', due='2026-02-20 09:00', expect='ok'),
        debt('Visa', due=None, name='Credit card', expect='ok'),
        debt('Credit card', src='model', cents=79000, expect='ok', observe=DB),
        undebt('Loan from Jo', expect='ok'),
        undebt('Loan from Jo', expect='refused'),
        undebt('Credit card', src='model', expect='refused', observe=DB),
    ]},
    {'name': 'bills: they come in on their day, paid from an account or added to a debt', 'steps': [
        char('Sam', player=True),
        acct('Checking', owner='Sam', cents=300000, expect='ok'),
        bill(name='Rent', cents=145000, day=1, account='Checking', autopay=True, expect='ok', note='due today at 9: it comes in as the clock next moves'),
        bill(name='Phone', cents=6500, day=15, hour=12, owner='Sam', expect='ok'),
        bill(name='Gym', cents=4000, every='week', day='monday', account='Checking', autopay=True, noticeDays=2, expect='ok'),
        bill(name='Gym two', cents=4000, expect='refused', note='no day'),
        bill(name='Water', cents=-5, day=3, expect='refused'),
        bill(name='Water', cents=3000, day=40, expect='refused'),
        bill(name='Water', cents=3000, every='week', day='funday', expect='refused'),
        bill(name='Water', cents=3000, day=3, src='model', expect='refused'),
        bill(name='Water', cents=3000, day=3, account='Nope', expect='refused'),
        bill(name='Water', cents=3000, day=3, min=True, expect='refused', note='a minimum needs its debt'),
        bill(name='Water', day=3, expect='refused', note='no amount'),
        debt('Visa', cents=50000, expect='ok'),
        bill(name='Visa minimum', cents=3500, day=20, debt='Visa', min=True, graceDays=5, expect='ok', observe=BL),
        adv(60, expect='ok', observe=ALL),
        cset('2026-02-01T09:00', expect='ok', observe=ALL, note='a month of bills in one move'),
        bill(bill='Phone', cents=7000, expect='ok', observe=BL),
        bill(bill='Gym', remove=True, expect='ok'),
        bill(bill='Nope', cents=100, expect='refused'),
        bill(name='Insurance', cents=9000, day=31, hour=8.5, account='Checking', autopay=True, expect='ok', observe=BL, note='the last day in a short month'),
        adv(60 * 24 * 60, expect='ok', observe=ALL),
    ]},
    {'name': 'income split: bills kept back, shares moved, the rest kept', 'steps': [
        char('Sam', player=True),
        acct('Channel', cents=0, expect='ok'), acct('Savings', expect='ok'), acct('Taxes', expect='ok'), acct('Checking', expect='ok'),
        msplit('Channel', shares=[{'to': 'Savings', 'pct': 30}, {'to': 'Taxes', 'pct': 25}], expect='ok', observe=SP),
        msplit('Channel', shares=[{'to': 'Channel', 'pct': 10}], expect='refused'),
        msplit('Channel', shares=[{'to': 'Savings', 'pct': 0}], expect='refused'),
        msplit('Channel', shares=[{'to': 'Savings', 'pct': 60}, {'to': 'Taxes', 'pct': 50}], expect='refused'),
        msplit('Channel', shares=[{'to': 'Savings', 'pct': 10}, {'to': 'Savings', 'pct': 10}], expect='refused'),
        msplit('Channel', shares=[{'to': 'Savings', 'pct': 10}], reserveDays=100, expect='refused'),
        msplit('Channel', shares=[{'to': 'Nope', 'pct': 10}], expect='refused'),
        msplit('Channel', shares=[], expect='refused'),
        msplit('Channel', src='model', shares=[{'to': 'Savings', 'pct': 10}], expect='refused'),
        tx('Channel', 100000, income=True, expect='ok', observe=AC + SP, note='money landing is not shared until the split runs'),
        bill(name='Internet', cents=6000, day=10, account='Channel', autopay=True, expect='ok'),
        msplit('Channel', shares=[{'to': 'Savings', 'pct': 30}, {'to': 'Taxes', 'pct': 25}], reserveDays=14, expect='ok', observe=AC + LG + SP),
        tx('Channel', 20000, memo='a gift', expect='ok', observe=SP, note='the account\'s own'),
        tx('Channel', 50000, income=True, expect='ok'),
        msplit('Channel', shares=[{'to': 'Savings', 'pct': 50}], expect='ok', observe=AC + SP),
        msplit('Channel', off=True, expect='ok', observe=SP),
        msplit('Checking', off=True, expect='ok', note='nothing to stop'),
    ]},
    {'name': 'savings and investments grow on the 1st', 'steps': [
        char('Sam', player=True),
        acct('Savings', cents=1000000, expect='ok'), acct('Brokerage', cents=500000, expect='ok'), acct('Empty', expect='ok'), acct('Wallet', cents=4000, expect='ok'),
        grow('Savings', 'savings', apy=4.5, expect='ok'),
        grow('Brokerage', 'invest', expect='ok'),
        grow('Empty', 'savings', expect='ok', note='nothing to earn on'),
        grow('Wallet', 'savings', apy=40, expect='refused'),
        grow('Wallet', 'invest', mean=-30, expect='refused'),
        grow('Wallet', 'invest', vol=90, expect='refused'),
        grow('Wallet', 'bonds', expect='refused'),
        grow('Wallet', 'savings', src='model', expect='refused'),
        grow('Nope', 'savings', expect='refused', observe=AC),
        cset('2026-04-01T09:00', expect='ok', observe=AC + LG, note='three months: Feb, Mar and Apr'),
        grow('Brokerage', 'invest', mean=12, vol=40, expect='ok', note='keeps what it earned'),
        grow('Savings', 'off', expect='ok'),
        adv(60 * 24 * 92, expect='ok', observe=AC + LG),
    ]},
]
family('money', ['account.add', 'account.set', 'money.tx', 'debt.set', 'debt.remove', 'money.split', 'account.grow', 'bill.set'], money)
print('ok 1')

# ---- work ----
def job(title, src='user', **kw):
    ex = split(kw)
    return S(L('job.add', title=title, **kw), [V('work.add', {'title': title, **kw})], src=src, **ex)
def jset(ref, src='user', **kw):
    ex = split(kw)
    return S(L('job.set', job=ref, **kw), [V('work.update', {'job': ref, **kw})], src=src, **ex)
def take(ref, who, src='user', **kw):
    ex = split(kw)
    return S(L('job.take', job=ref, who=who, **kw), [V('work.take', {'job': ref, 'who': who, **kw})], src=src, **ex)
def leave(ref, who, src='user', **kw): return S(L('job.leave', job=ref, who=who), [V('work.leave', {'job': ref, 'who': who})], src=src, **kw)
def shift(ref, who, src='user', **kw):
    ex = split(kw)
    return S(L('job.shift', job=ref, who=who, **kw), [V('work.shift', {'job': ref, 'who': who, **kw})], src=src, **ex)

JB, WK, WO = ['jobs'], ['work'], ['wagesOwed']
work = [
    {'name': 'jobs, hiring, shifts and Friday payday', 'steps': [
        place('Cafe'), char('Sam', 'Cafe', player=True), char('Robin'),
        acct('Checking', owner='Sam', expect='ok'), acct('Robin savings', owner='Robin', expect='ok'),
        job('Barista', place='Cafe', payCents=1600, shiftHours=6, schedule='weekday mornings', about='Espresso bar on the corner', expect='ok'),
        job('barista', place='Cafe', expect='refused', note='that job exists'),
        job('Dog walker', src='model', payCents=2000, payday='weekly', expect='ok'),
        job('Mover', place='Nowhere', expect='refused'),
        job('', expect='refused'),
        jset('Dog walker', payCents=2200, shiftHours=30, expect='ok', note='at most 24 hours'),
        jset('Nope', open=False, expect='refused', observe=JB),
        take('Barista', 'Sam', expect='ok'),
        take('Barista', 'Sam', expect='refused'),
        take('Barista', 'Nobody', expect='refused'),
        take('Dog walker', 'Sam', account='Nope', expect='refused'),
        take('Dog walker', 'Robin', account='Robin savings', src='model', expect='ok', observe=WK),
        shift('Barista', 'Sam', expect='ok', observe=AC + LG + WK, note='six hours, paid at once into checking'),
        shift('Barista', 'Sam', src='model', hours=4.5, expect='ok'),
        shift('Barista', 'Sam', hours=0, expect='ok', note='a quarter of an hour at least'),
        shift('Dog walker', 'Sam', expect='refused'),
        shift('Dog walker', 'Robin', hours=3, expect='ok'),
        shift('Dog walker', 'Robin', expect='ok', observe=AC + WK, note='weekly: owed until Friday'),
        cset('2026-01-02T18:00', expect='ok', observe=AC + LG + WK, note='Friday 5 PM pays'),
        job('Barista', expect='ok', note='the same title somewhere else'),
        jset('Barista', open=False, expect='refused', note='two are called that'),
        leave('Barista', 'Sam', expect='refused', note='two are called that'),
        leave('Dog walker', 'Robin', expect='ok'),
        leave('Dog walker', 'Robin', expect='refused', observe=JB + WK),
    ]},
    {'name': 'pay with nowhere to go is kept, then paid', 'steps': [
        char('Jo', player=True),
        job('Courier', payCents=1500, expect='ok'),
        take('Courier', 'Jo', expect='ok'),
        shift('Courier', 'Jo', hours=2, expect='ok', observe=WK, note='no account: owed'),
        leave('Courier', 'Jo', expect='ok', observe=WK + WO, note='kept for later'),
        adv(60, expect='ok', observe=WO),
        acct('Jo checking', owner='Jo', expect='ok'),
        adv(60, expect='ok', observe=AC + LG + WO),
        job('Night porter', payCents=1800, payday='weekly', expect='ok'),
        take('Night porter', 'Jo', expect='ok'),
        shift('Night porter', 'Jo', expect='ok'),
        cset('2026-01-20T09:00', expect='ok', observe=AC + LG + WK, note='three Fridays: paid on the first'),
    ]},
]
family('work', ['job.add', 'job.set', 'job.take', 'job.leave', 'job.shift'], work)

# ---- prices ----
def price(item, src='user', **kw):
    ex = split(kw)
    return S(L('price.set', item=item, **kw), [V('prices.set', {'item': item, **kw})], src=src, **ex)
def offer(place_, item, src='user', **kw):
    ex = split(kw)
    return S(L('venue.offer', place=place_, item=item, **kw), [V('prices.offer', {'place': place_, 'item': item, **kw})], src=src, **ex)
def level(place_, src='user', **kw):
    ex = split(kw)
    return S(L('venue.set', place=place_, **kw), [V('prices.level', {'place': place_, **kw})], src=src, **ex)

PR, VN = ['prices'], ['venues']
prices = [
    {'name': 'prices around town and at venues', 'steps': [
        place('Old town', kind='district'), place('Bar'), place('Cafe'),
        price('Coffee', cents=450, expect='ok'),
        price('Rent, one bedroom', cents=180000, per='month', note='a walk-up', where='Old town', expect='ok'),
        price('Ferry', cents=325, per='sip', expect='refused'),
        price('Ferry', cents=325, where='Nowhere', expect='refused'),
        price('Ferry', cents=-5, expect='refused'),
        price('', cents=100, expect='refused'),
        price('coffee', src='model', cents=500, per='each', expect='ok', observe=PR, note='the same price, by another spelling'),
        price('Rent, one bedroom', expect='ok', observe=PR, note='no amount: forgotten'),
        offer('Bar', 'Pint', cents=800, note='$6 in happy hour', expect='ok'),
        offer('Bar', 'pint', cents=850, expect='ok'),
        offer('Bar', 'Nachos', src='model', cents=1200, expect='ok'),
        offer('Nowhere', 'Pint', cents=800, expect='refused'),
        offer('Bar', 'Pint', cents=-1, expect='refused'),
        offer('Bar', 'Ring light', src='model', cents=9000, kit={'role': 'light', 'grade': 3}, expect='refused', note='gear grades are the world\'s (and the media modules\')'),
        offer('Bar', 'Nachos', remove=True, expect='ok', observe=VN),
        level('Bar', priceLevel='$$', expect='ok'),
        level('Cafe', priceLevel='cheap', expect='refused'),
        level('Nowhere', priceLevel='$', expect='refused'),
        level('Cafe', src='model', priceLevel='$', expect='ok', observe=VN),
        level('Cafe', priceLevel='', expect='ok', observe=VN),
        level('Bar', expect='ok', note='nothing to change'),
    ]},
]
family('prices', ['price.set', 'venue.offer', 'venue.set'], prices)

# ---- orders ----
def order(src='user', **kw):
    ex = split(kw)
    return S(L('order.add', **kw), [V('order.add', kw)], src=src, **ex)
def oset(ref, src='user', **kw):
    ex = split(kw)
    return S(L('order.set', order=ref, **kw), [V('order.update', {'order': ref, **kw})], src=src, **ex)

OR, IT = ['orders'], ['items']
orders = [
    {'name': 'orders arrive at their time, once', 'steps': [
        place('Kitchen'), place('Hall'), char('Sam', 'Kitchen', player=True), scene(location='Kitchen', expect='ok'),
        acct('Checking', owner='Sam', cents=10000, expect='ok'),
        order(item='Pizza', arrives=1, **{'from': "Luigi's"}, cents=1800, account='Checking', expect='ok', observe=OR + AC + LG),
        order(items=['Lamp', 'Bulbs'], arrives='2026-01-03T10:00', to='Hall', **{'from': 'Shop'}, expect='ok'),
        order(items=[], expect='refused'),
        order(item='Rug', arrives='2025-01-01T09:00', expect='refused', note='in the past'),
        order(item='Rug', arrives='soon', expect='refused'),
        order(item='Rug', to='Nowhere', expect='refused'),
        order(item='Rug', cents=500, account='Nope', expect='refused'),
        order(src='model', item='Socks', expect='ok', note='in 48 hours, here'),
        oset('pizza', status='arrived', expect='refused', note='it arrives on its own'),
        oset('lamp', arrives='2026-01-02T12:00', expect='ok'),
        oset('nope', status='received', expect='refused'),
        adv(60, expect='ok', observe=OR + IT),
        oset('pizza', status='received', expect='ok'),
        oset('pizza', arrives='2026-01-05T09:00', expect='refused', note='already here'),
        cset('2026-01-03T09:00', expect='ok', observe=OR + IT, note='the lamp a day early, the socks on the hour'),
        oset('socks', src='model', status='cancelled', expect='ok', observe=OR),
    ]},
]
family('orders', ['order.add', 'order.set'], orders)
print('ok 2')

# ---- businesses ----
def biz(name, src='user', **kw):
    ex = split(kw)
    return S(L('business.add', name=name, **kw), [V('business.add', {'name': name, **kw})], src=src, **ex)
def bset(ref, src='user', **kw):
    ex = split(kw)
    return S(L('business.set', business=ref, **kw), [V('business.update', {'business': ref, **v2of(kw)})], src=src, **ex)
def buy(ref, what, src='user', **kw):
    ex = split(kw)
    return S(L('business.buy', business=ref, what=what, **kw), [V('business.buy', {'business': ref, 'what': what, **kw})], src=src, **ex)

BZ = ['businesses']
TIERS = [{'at': 10, 'text': '20% off', 'pct': 20}, {'at': 3, 'text': 'a free touch-up', 'pct': 100, 'uses': 2}]
businesses = [
    {'name': 'businesses, their people, and paying there', 'steps': [
        place('Main street', kind='street'), char('Sam', 'Main street', player=True), char('Robin'), char('Ari'),
        acct('Checking', owner='Sam', cents=50000, expect='ok'),
        biz('Inkwell', kind='tattoo studio', handle='@inkwell.ink', about='Fine-line work', place='Main street', tiers=TIERS, askConvert=0.4, expect='ok', observe=BZ),
        biz('inkwell', expect='refused'),
        biz('Corner cafe', src='model', kind='cafe', person='Dee', knownBy=['Robin', 'Ari'], client='Robin', owner='Ari', expect='ok', observe=BZ),
        biz('Bakery', src='model', tiers=TIERS, expect='refused', note='perks are the campaign\'s'),
        biz('Bakery', src='model', viewerRate=0.01, expect='refused'),
        biz('Bakery', knownBy=['Nobody'], expect='refused'),
        biz('Bakery', client='Nobody', expect='refused'),
        biz('Bakery', tiers=[{'at': 0, 'text': 'free bread'}], expect='refused'),
        biz('Bakery', tiers=[{'at': 2, 'text': 'free bread', 'pct': 150}], expect='refused'),
        biz('', expect='refused'),
        biz('Bakery', askConvert=3, viewerRate=-1, expect='ok', observe=BZ, note='rates are kept between 0 and 1'),
        bset('Inkwell', src='model', person='Mara', expect='ok'),
        bset('Inkwell', src='model', about='Walk-ins welcome', expect='refused'),
        bset('mara', handle='inkwell_studio', knownBy=['all'], referrals=4.6, expect='ok', observe=BZ, note='found by its person'),
        bset('@inkwell_studio', client=None, owner='Robin', expect='ok', note='and by its handle'),
        bset('Corner cafe', owner=None, handle=None, knownBy=['Sam'], expect='ok', observe=BZ),
        bset('Nope', about='x', expect='refused'),
        bset('Inkwell', tiers=[{'at': -1, 'text': 'x'}], expect='refused'),
        bset('Bakery', owner='Nobody', expect='refused'),
        buy('Inkwell', 'a small rose', priceCents=18000, account='Checking', expect='ok', observe=BZ + AC + LG),
        buy('Inkwell', 'a sketch', priceCents=0, expect='ok', note='nothing to pay, no account needed'),
        buy('Inkwell', 'a second rose', priceCents=18000, expect='refused'),
        buy('Inkwell', 'a second rose', priceCents=-5, account='Checking', expect='refused'),
        buy('Inkwell', 'a second rose', priceCents=18000, account='Nope', expect='refused'),
        buy('Nope', 'tea', priceCents=300, account='Checking', expect='refused'),
        buy('Corner cafe', 'a flat white', src='model', priceCents=450.4, account='Checking', perk=False, expect='ok', observe=BZ + AC),
        bset('Bakery', remove=True, expect='ok', observe=BZ),
    ]},
]
family('businesses', ['business.add', 'business.set', 'business.buy'], businesses)
print('ok 3')
