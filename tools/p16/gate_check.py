"""Validate offline evidence independently of whether the release gate can close."""
from pathlib import Path
import json
import re
import runpy
import subprocess

here = Path(__file__).resolve().parent
root = here.parents[1]
spec = runpy.run_path(str(here/'qualify.py'))
devices = ['360x800','390x844','768x1024','1280x800']
faults = ['P04.4 a crash at any write of a turn commit','P04.4 a writer killed',
          'P04.4 a worker killed','P04.4 work that may have been billed',
          'P14.3 story export and each restored table','P14.2 pictures and isolated world links',
          'P15.2 ST-602 99, 100, 101 and 105','P15.2 ST-601 overlapping workers',
          'P15.2 LLM-402','P15.2 LLM-403','P15.2 APP-301','P15.2 APP-308','P11.5 Early-T23']


def check(b,reason):
    if not b:
        raise ValueError(reason)


def campaign(rows,count,seed):
    final = rows[-1]
    check([x['at'] for x in rows[:-1]]==list(range(25,count+1,25)),'missing replay')
    check(all(x['seed']==seed and x['count']==count and x['hash']==final['hash'] for x in rows),'mixed trace')
    check(re.fullmatch('[a-f0-9]{64}',final['hash']),'missing fixture digest')
    check(final['completed']==final['extract']==count and final['checks']==final['retries']==count//25,'turns')
    check(final['forks']==(2 if count>=500 else 0) and final['restores']==count//500,'recovery')
    check(final['transfers']==count//100 and (count!=100 or final['pauseMs']>=300000),'transfer or pause')
    check([x['through'] for x in final['windows']]==list(range(100,count+1,100)),'window gap')
    check(all(x['turns']==100 and x['recalledInPrompt'] is True for x in final['windows']),'missing clue')


def load(row,size):
    check(row['size']==size and row['peakKiB']>0 and row['waits']>0,'load process')
    p95 = {}
    for key in ['cold','warm','scene','appendWithDouble','independent']:
        samples = sorted(row['samples'][key])
        check(len(samples)==30 and all(0<=x<float('inf') for x in samples),'incomplete samples')
        p95[key] = samples[28]
        check(row['stats'][key]['p95']==samples[28],'tail mismatch')
    targets = {'independent':250}
    if size>=5000:
        targets['warm'] = {5000:250,10000:600,25000:1000}[size]
    if size==25000:
        targets.update(cold=3500,scene=30,appendWithDouble=250)
    misses = [k for k,v in targets.items() if p95[k]>v]
    if size==25000 and row['peakKiB']>600*1024:
        misses.append('RSS')
    print(size,'p95 ms', {k:round(v,2) for k,v in p95.items()},'peak MiB',round(row['peakKiB']/1024),'investigate',misses)


def main():
    d = root/'evidence/P16'
    report = json.loads((d/'runs.json').read_text(encoding='utf8'))
    sha = report['build']
    check(re.fullmatch('[a-f0-9]{40}',sha),'build')
    # Evidence readers and independent P17 acceptance checks postdate the P16 workload.
    subprocess.run(['git','diff','--quiet',sha,'--','apps','packages','tools','package*.json','tsconfig*.json',':(exclude)tools/p16/gate_check.py',
                    ':(exclude)tools/p17',':(exclude)tools/test/acceptance.test.ts'],cwd=root,check=True)
    ci = (d/'P16.5-ci.txt').read_text(encoding='utf8')
    check(ci.startswith('ci: '+sha+' on node v24.') and ci.rstrip().endswith('ci: PASS '+sha),'clean CI')
    plants = (d/'P16.5-mutants.txt').read_text(encoding='utf8')
    check(plants.startswith('commit '+sha+',') and '4/4 caught' in plants,'fault build')
    check(sorted(re.findall(r'^CAUGHT  p16([abcd]) .*\n    by: P16\.5 reject partial play',plants,re.M))==list('abcd'),'fault detectors')
    for label in faults:
        check(any(l.startswith('\u2714 '+label) for l in ci.splitlines()),label)
    for device in devices:
        check(re.search(r'^ +ok +\d+ .*P16\.3 offline draft and delayed reconnect '+device,ci,re.M),device)
    pilot = json.loads(next(l.removeprefix('P11 pilot ') for l in ci.splitlines() if l.startswith('P11 pilot ')))
    check(pilot==dict(worlds=2,seats=5,rounds=100,awards=100,prompts=100,playerDeliveries=500,gmDeliveries=100,retries=300),'five seats')
    runs = report['runs']
    check(len(runs)==10 and all(r['exit']==0 for r in runs),'failed or missing runs')
    for pair in spec['PROFILES']:
        campaign(next(r['rows'] for r in runs if r['tool']=='campaign' and r['args']==list(pair)),*pair)
    print('PASS',sha,'3600 scripted turns, 144 comparisons, 36 transfers, 8 forks, 7 restores, 100 party rounds')
    print('PASS',len(faults),'fault and recovery controls, Chromium',*devices)
    for size in spec['SIZES']:
        load(next(r['rows'][0] for r in runs if r['tool']=='load' and r['args']==[size]),size)
    ledger = json.loads((root/'registers/backlog.json').read_text(encoding='utf8'))
    tasks = {t['id']:t for phase in ledger['phases'] for t in phase['tasks']}
    blocked = []
    for ticket in ['P15.5','P16.1','P16.2','P16.3','P16.4']:
        row = tasks[ticket]
        allowed = ['verified-live'] if ticket in ['P16.2','P16.3','P16.4'] else ['verified-offline','verified-live']
        if row['status'] not in allowed or not row['evidence'] or not all((root/f).is_file() for f in row['evidence']) or (ticket.startswith('P16') and row['commit']!=sha):
            blocked.append(ticket)
    if blocked:
        print('BLOCKED',*blocked)
        raise SystemExit(1)
    print('Prerequisites recorded. Independent acceptance remains separate.')


if __name__=='__main__':
    main()
