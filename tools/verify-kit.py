"""Offline structural checks. These do not execute the application."""
import argparse, csv, hashlib, json, re
from pathlib import Path

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--legacy', type=Path)
parser.add_argument('--release', action='store_true')
args = parser.parse_args()

def require(condition, message):
    if not condition:
        raise SystemExit('FAIL ' + message)

def local(path):
    p = (root / path).resolve()
    return not Path(path).is_absolute() and p.is_relative_to(root) and p.is_file()

ledger = json.loads((root/'registers/backlog.json').read_text(encoding='utf8'))
require(ledger['schemaVersion']==1 and ledger['baseline']=='67383a69bcd762fcce3e435f8f2b3c081781d5ff','schema or baseline')
phases = ledger['phases']
require(len(phases)==19,'phase count')
closed = set()
verified = 0
roadmap = (root/'docs/DEVELOPMENT-ROADMAP.md').read_text(encoding='utf8')
for i, phase in enumerate(phases):
    pid = f'P{i:02d}'
    require(phase['id']==pid and len(phase['tasks'])==5,pid)
    deps = phase['dependsOn']
    row = next(r for r in roadmap.splitlines() if r.startswith('| '+pid+' |'))
    require(row.split('|')[3].strip()==(' '.join(deps) or 'Start'),pid+' roadmap dependency mismatch')
    require(all(d in [p['id'] for p in phases[:i]] for d in deps),pid+' dependency order')
    for spec in phase['spec']:
        require(local('docs/'+spec+'.md'),pid+' missing '+spec)
    for n, task in enumerate(phase['tasks'],1):
        tid = f'{pid}.{n}'
        require(task['id']==tid and task['action'] and task['accept'] and '**'+tid+'**' in roadmap,tid)
        status = task['status']
        require(status in ['planned','active','blocked','verified-offline','verified-live'],tid+' status')
        if status=='blocked':
            require(any(s.strip() for s in task['blockers']),tid+' missing blocker')
        if status.startswith('verified'):
            require(not task['blockers'] and re.fullmatch(r'[a-f0-9]{40}|[a-f0-9]{64}',task['commit'] or ''),tid+' commit or blockers')
            require(task['evidence'] and all(local(p) and (root/p).stat().st_size for p in task['evidence']),tid+' evidence')
            if n==5:
                require(set(deps)<=closed and all(t['status'].startswith('verified') for t in phase['tasks']),tid+' gate premature')
                closed.add(pid)
            verified+=1

for name,count in {'source-index':480,'features':57,'operations':263,'packs':25,'tests':196,'historical-scenarios':95}.items():
    with (root/'registers'/(name+'.csv')).open(encoding='utf8',newline='') as f:
        reader=csv.DictReader(f)
        rows=list(reader)
        ids=[r[reader.fieldnames[0]] for r in rows]
    require(len(ids)==len(set(ids))==count and all(ids),name+' count or IDs')
    require(all(None not in r and None not in r.values() for r in rows),name+' columns')
    if args.legacy and name=='source-index':
        for r in rows:
            p=(args.legacy/r['path']).resolve()
            require(p.is_relative_to(args.legacy.resolve()) and p.is_file(),str(p))
            b=p.read_bytes()
            digest=hashlib.sha1(b'blob '+str(len(b)).encode()+bytes([0])+b).hexdigest()
            require(digest==r['gitBlob'] and len(b)==int(r['size']),str(p)+' content differs')
        print('Matched 480 reference blobs')
for folder in ['.','docs','templates','acceptance']:
    for p in (root/folder).glob('*.md'):
        for link in re.findall(r'\]\(([^)]+)\)',p.read_text(encoding='utf8')):
            if not link.startswith(('https://','http://','#')):
                require(local(p.parent.relative_to(root)/link.split('#')[0]),p.name+' link '+link)
print(f'Structure OK. Verified tickets {verified}/95, gates {len(closed)}/19.')
if args.release:
    require(len(closed)==19,'open gates')
