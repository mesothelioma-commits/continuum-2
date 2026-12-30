"""Anonymous manual observations only. Never connects to a provider or a server."""
import argparse
import json
import random
from math import sqrt
from pathlib import Path

GOALS = dict(identity=99,time=98,objects=98,clothing=97,location=99,facts=95,recall=98,precision=98,
             filler=-5,contradictions=-2)
TRAITS = 'verbosity repetition recap drift pacing initiative unresolved'.split()
STAGES = 'none storage retrieval context prose extraction rendering'.split()


def require(ok):
    if not ok:
        raise ValueError('missing or inconsistent qualification observations')


def natural(n):
    return type(n) is int and n >= 0


def selection(start, flagged):
    require(natural(start) and start%100 == 1 and all(natural(i) for i in flagged))
    turns = set(range(start,start+100))
    require(len(set(flagged)) == len(flagged) and set(flagged) <= turns)
    remaining = sorted(turns-set(flagged))
    return sorted(flagged + random.Random(16000+start).sample(remaining,min(20,len(remaining))))


def rate(metric, yes, n):
    require(natural(yes) and natural(n) and yes <= n)
    if not n:
        return dict(hits=0,n=0,status='unmeasured')
    p, z, goal = yes/n, 1.96, GOALS[metric]
    mid = (p+z*z/(2*n))/(1+z*z/n)
    half = z*sqrt(p*(1-p)/n+z*z/(4*n*n))/(1+z*z/n)
    ok = 100*yes >= goal*n if goal>0 else 100*yes < -goal*n
    return dict(hits=yes,n=n,wilson95=[mid-half,mid+half],provisional=n<100,status='pass' if ok else 'fail')


def score(windows):
    require(isinstance(windows,list) and windows)
    reports = []
    for i,w in enumerate(windows):
        start = 100*i+1
        ids = selection(start,w['flagged'])
        require(w['start']==start and w['human'] is True and w['independent'] is True)
        require(w['reviewed']==ids and w['stage'] in STAGES)
        require(all(natural(w[k]) and w[k]<=100 for k in TRAITS+['agency','privacy']))
        require(w['filler'][1]==100 and w['contradictions'][1]==len(ids))
        require(w['precision'][0]==w['recall'][0])
        rates = {key:rate(key,*w[key]) for key in GOALS}
        failed = bool(w['agency'] or w['privacy'] or any(r['status']=='fail' for r in rates.values()))
        require(not failed or w['stage']!='none')
        status = 'fail' if failed else 'unmeasured' if any(not r['n'] for r in rates.values()) else 'pass'
        reports.append(dict(start=start,rates=rates,status=status,stage=w['stage'],
                            observations={k:w[k] for k in TRAITS+['agency','privacy']}))
    return reports


def party(data):
    require(data['approvedCopy'] is True and data['human'] is True)
    seats = data['seats']
    require(len(seats)==5 and sorted(s['seat'] for s in seats)==list(range(1,6)))
    require(len({s['tester'] for s in seats})==5 and all(natural(s['tester']) for s in seats))
    require(all(s['device'] in ['desktop','ios','android','tablet'] and s['onboarded'] is True for s in seats))
    rounds = data['rounds']
    require(len(rounds)==20)
    for i,row in enumerate(rounds,1):
        require(row['round']==i and sorted(row['checkedSeats'])==[1,2,3,4,5])
        require(all(row[k] is True for k in ['private','acknowledged','exactlyOnce','accounted']))
    for k in ['pause','reconnect','gmRecovery']:
        require(any(row.get(k) is True for row in rounds))
    return dict(rounds=20,projections=100,devices=[s['device'] for s in seats])


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('mode',choices=['select','score','party'])
    parser.add_argument('file',type=Path)
    args = parser.parse_args()
    data = json.loads(args.file.read_text(encoding='utf8'))
    result = {'select':lambda d:selection(d['start'],d['flagged']),'score':score,'party':party}[args.mode](data)
    print(json.dumps(result,indent=2))
    if args.mode=='score' and any(row['status']!='pass' for row in result):
        raise SystemExit(1)
