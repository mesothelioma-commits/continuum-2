"""Offline acceptance of a source + browser build. Never contacts a reviewer or a service."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT/'evidence/P17'
P16 = ROOT/'evidence/P16'
RUNTIME = ['apps','packages','package.json','package-lock.json','tsconfig.json','tsconfig.base.json']
CONTROLS = {
    'migration': ['P16 migration 22 reads schema 21','migrations apply once, in order','a failing migration rolls back entirely'],
    'restore': ['P14.3 backup interruptions','P14.4 staged restore','P14.3 story export'],
    'operations': ['P04.4 a crash at any write of a turn commit','P04.4 a worker killed',
                   'P04.4 work that may have been billed'],
    'access': ['two accounts cannot read','sessions end: sign-out','P11.3: revoke during generation',
               'P13.4 public and seat destinations','telemetry: every response'],
    'long-history': ['P16 long reads preserve edits','P16 schema 22 preserves old traces']
}
REQUIRED = {'migration','restore','operations','access','terms','parity','quality','capacity','party','review','holdout'}


def require(ok, detail):
    if not ok:
        raise ValueError(detail)


def git(*args, cwd=ROOT):
    return subprocess.check_output(['git',*args],cwd=cwd)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def digest(path):
    return sha(path.read_bytes())


def json_file(path):
    return json.loads(path.read_text(encoding='utf8'))


def write_new(path, data):
    with path.open('x',encoding='utf8',newline='\n') as stream:
        stream.write(json.dumps(data,sort_keys=True,indent=2)+'\n')


def source(commit):
    return sha(git('ls-tree','-r','-z',commit,'--',*RUNTIME))


def dist(tree, commit):
    require(git('rev-parse','HEAD',cwd=tree).decode().strip()==commit,'wrong checkout')
    require(not git('status','--porcelain','--',*RUNTIME,cwd=tree),'dirty build inputs')
    folder = tree/'apps/web/dist'
    files = {}
    for path in sorted(folder.rglob('*')):
        require(not path.is_symlink() and path.resolve().is_relative_to(folder.resolve()),'linked output')
        if path.is_file():
            files[path.relative_to(folder).as_posix()] = digest(path)
    require(not folder.is_symlink() and 'index.html' in files and any(k.endswith('.js') for k in files),'missing browser build')
    return files


def compare(a,b):
    require(a and a==b,'browser artifact mismatch')
    return sha(json.dumps(a,sort_keys=True).encode())


def evidence():
    files = [*P16.glob('P16.5*'), P16/'runs.json', ROOT/'evidence/P15/manifest.json',
             ROOT/'registers/risks.csv', ROOT/'LICENSE', ROOT/'docs/DATABASE-SCHEMA.md',
             ROOT/'docs/RECOVERY.md', ROOT/'docs/DEPLOYMENT.md', ROOT/'docs/SECURITY-AND-PRIVACY.md',
             ROOT/'packages/persistence/src/migrations.ts', ROOT/'package-lock.json',
             OUT/'repeat.txt', OUT/'findings.json', OUT/'review.md', OUT/'adjacent.json']
    return {p.relative_to(ROOT).as_posix():digest(p) for p in sorted(files)}


def controls(log):
    lines = log.splitlines()
    results = {}
    for area,cases in CONTROLS.items():
        results[area] = []
        for label in cases:
            hits = [i for i,line in enumerate(lines,1) if line.startswith('\u2714 '+label)]
            require(len(hits)==1,'missing or ambiguous control '+label)
            results[area].append(hits[0])
    return results


def check_runs(runs):
    misses = []
    for size in [100,1000,5000,10000,25000]:
        rows = [r for r in runs if r['tool']=='load' and r['args']==[size]]
        require(len(rows)==1 and rows[0]['exit']==0,'missing or failed load')
        data = rows[0]['rows'][0]
        limits = {'independent':250}
        if size>=5000:
            limits['warm'] = {5000:250,10000:600,25000:1000}[size]
        if size==25000:
            limits.update(cold=3500,scene=30,appendWithDouble=250)
            require(data['peakKiB']>0,'invalid RSS')
            if data['peakKiB']>600*1024:
                misses.append('25000 RSS')
        for key,limit in limits.items():
            samples = sorted(data['samples'][key])
            require(len(samples)==30 and all(0<=v<float('inf') for v in samples),'missing samples')
            if samples[28]>limit:
                misses.append(f'{size} {key}')
    return misses


def report():
    data = json_file(P16/'runs.json')
    commit = data['build']
    require(re.fullmatch('[a-f0-9]{40}',commit),'candidate id')
    require(source('HEAD')==source(commit) and not git('status','--porcelain','--',*RUNTIME),'runtime drift')
    log = (P16/'P16.5-ci.txt').read_text(encoding='utf8')
    require(log.startswith('ci: '+commit+' on node v24.') and log.rstrip().endswith('ci: PASS '+commit),'wrong CI')
    repeat = (OUT/'repeat.txt').read_text(encoding='utf8')
    require(repeat.startswith('candidate '+commit+'\n') and '\u2139 fail 0\n' in repeat and
            '\u2139 skipped 0\n' in repeat and '\u2139 cancelled 0\n' in repeat,'repeat failed')
    adjacent = json_file(OUT/'adjacent.json')
    require(adjacent['candidate']==commit and adjacent['sizes']==[249,250,251,12501]
            and adjacent['comparisons']==12,'adjacent histories incomplete')
    gate = subprocess.run([sys.executable,'-I','tools/p16/gate_check.py'],cwd=ROOT,capture_output=True,text=True)
    require(gate.returncode in (0,1) and gate.stdout.startswith('PASS '+commit) and
            gate.stdout==(P16/'P16.5-gate.txt').read_text(encoding='utf8'),'P16 evidence mismatch')
    return dict(candidate=commit,source=source(commit),evidence=evidence(),ciLines=controls(log),
                repeatLines=controls(repeat),budgetMisses=check_runs(data['runs']))


def findings(rows):
    require(len({r['id'] for r in rows})==len(rows),'duplicate finding')
    require(REQUIRED<={r['area'] for r in rows},'review area absent')
    blockers = []
    for r in rows:
        require(r['owner'].strip() and r['severity'] in ['critical','high','medium','low'] and
                r['status'] in ['open','resolved'] and r['finding'].strip() and r['next'].strip(),'incomplete triage')
        if r['status']=='open':
            blockers.append(r['id'])
        else:
            require(r.get('verification')==r['area'] and r['area'] in CONTROLS,'independent resolution needed')
    return blockers


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument('mode',choices=['freeze','verify','gate'])
    cli.add_argument('--tested',type=Path)
    cli.add_argument('--rebuilt',type=Path)
    args = cli.parse_args()
    path = OUT/'candidate.json'
    current = report()
    if args.mode=='freeze':
        require(args.tested and args.rebuilt and not args.tested.samefile(args.rebuilt),'two clean builds required')
        first = dist(args.tested,current['candidate'])
        second = dist(args.rebuilt,current['candidate'])
        write_new(path,{**current,'tested':first,'rebuilt':second,'web':compare(first,second)})
    frozen = json_file(path)
    require('index.html' in frozen['tested'] and any(k.endswith('.js') for k in frozen['tested']),'browser distribution missing')
    require(frozen=={**current,'tested':frozen['tested'],'rebuilt':frozen['rebuilt'],
                     'web':compare(frozen['tested'],frozen['rebuilt'])},'candidate or evidence drift')
    open_items = findings(json_file(OUT/'findings.json'))
    print('MATCH',current['candidate'],len(frozen['tested']),'web files',frozen['web'])
    print('Verified',len(current['evidence']),'evidence hashes and',sum(map(len,current['ciLines'].values())),'repeated controls')
    print('Budget exceptions',current['budgetMisses'])
    print('Unresolved findings',open_items)
    if args.mode=='gate':
        rows = [t for p in json_file(ROOT/'registers/backlog.json')['phases'][:18] for t in p['tasks'] if t['id']!='P17.5']
        missing = [t['id'] for t in rows if t['status'] not in ['verified-live','verified-offline'] or
                   not t['evidence'] or not all((ROOT/p).is_file() for p in t['evidence'])]
        print('Unverified mandatory tickets',missing)
        if missing or open_items or current['budgetMisses']:
            print('BLOCKED - withhold acceptance')
            raise SystemExit(1)
        print('Local checks complete. Independent signatures and owner release decision required.')


if __name__=='__main__':
    main()
