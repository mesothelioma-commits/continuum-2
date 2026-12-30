"""Local parity evidence. A passing test proves its observations, never a whole suite by association."""
import argparse
import csv
from collections import Counter, defaultdict
import hashlib
import html
import io
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
OUT = ROOT / 'evidence/P15'
SOURCE = '67383a69bcd762fcce3e435f8f2b3c081781d5ff'
TAP = 'evidence/P00/reference-tests.tap'
CI = 'P15.5-ci.txt'
COUNTS = {'tests':196,'historical-tests':151,'historical-scenarios':95,'operations':263,'packs':25,
          'features':57,'journeys':177,'settings':44,'authorization':18,'source-index':480,'host-dependencies':19}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read(path):
    return path.read_text(encoding='utf8')


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def load(name):
    return json.loads(read(HERE / (name+'.json')))


def complete(results):
    return bool(results) and all(r['status'] == 'pass' for r in results)


def proof(lines, tokens):
    refs = []
    for token in tokens:
        hits = lines.get(token,[])
        require(len(hits) == 1,'Missing or ambiguous passing test: '+token)
        refs.append(hits[0])
    return refs


def validate_trace(data, key, count):
    require(key in data, 'Missing comparison '+str(key))
    steps, expected, actual = data.pop(key)
    require(steps == count and expected == actual, 'Semantic drift '+str(key))
    return [steps,expected,actual]


def collect(ci):
    match = re.search(r'ci: PASS ([a-f0-9]{40})\s*\Z',ci)
    require(match and ci.startswith('ci: '+match[1]+' on node v24.'),'Missing matching Node 24 clean CI')
    sha = match[1]
    require(re.search(r'^. fail 0$',ci,re.M) and re.search(r'^  \d+ passed \(',ci,re.M),'Missing suites')
    inputs = ['apps','packages','package.json','package-lock.json','parity','fixtures/parity',TAP,
              'tools/p15','tools/p05/mutants.py','tools/test','tools/ci.sh'] + ['registers/'+k+'.csv' for k in COUNTS]
    require(subprocess.run(['git','diff','--quiet',sha,'--',*inputs],cwd=ROOT).returncode == 0,'Stale implementation or inputs')
    lines = defaultdict(list)
    traces = {}
    for i,l in enumerate(ci.splitlines(),1):
        node = re.fullmatch(r'\u2714 (.+) \([0-9.]+ms\)',l)
        if node:
            lines[node[1]].append(i)
        if re.match(r' +ok +\d+ ',l) and 'P13.1-2 G10 two native clients' in l:
            lines['G10'].append(i)
        m = re.fullmatch(r'. P15 (\w+) (\d+) (\d+) ([a-f0-9]{64}) ([a-f0-9]{64})',l)
        if m:
            key = (m[1],int(m[2]))
            require(key not in traces,'Duplicate comparison')
            traces[key] = (int(m[3]),m[4],m[5])
    files = {CI:digest(ci)}
    registers = {}
    for name,count in COUNTS.items():
        path = 'registers/'+name+'.csv'
        text = read(ROOT/path)
        files[path] = digest(text)
        table = list(csv.DictReader(io.StringIO(text)))
        require(len(table) == count and len({next(iter(r.values())) for r in table}) == count,name+' incomplete')
        registers[name] = table
    for path in HERE.glob('*.json'):
        files[path.relative_to(ROOT).as_posix()] = digest(read(path))
    checks = load('checks')
    results = []

    def row(group,key,tests,why='',source='',line=None):
        refs = proof(lines,tests)
        require(refs or why,'No proof for '+key)
        results.append(dict(group=group,id=key,status='blocked' if why else 'pass',
                            reason=why,tests=refs,source=source or 'registers/'+group+'.csv',line=line))

    row('clients','two signed-in clients, recovery and continued play',['G10'],'','apps/web/test/integrations.spec.ts')
    row('clients','standalone startup',[checks['authorization']['auth:extension'][0]],'','apps/server/test/boot.test.ts')
    comparisons = {}
    counts = defaultdict(Counter)
    differences = defaultdict(list)
    families = set()
    for path in sorted((ROOT/'parity').glob('*.json')):
        family = path.stem
        test = 'P06 parity: '+family+' matches the legacy engine step by step'
        files['parity/'+path.name] = digest(read(path))
        frozen = ROOT/'fixtures/parity'/path.name
        files['fixtures/parity/'+path.name] = digest(read(frozen))
        spec,rec = json.loads(read(path)),json.loads(read(frozen))
        require(spec['family'] == rec['family'] == family and rec['source'] == SOURCE,'Incorrect reference')
        families.add(family)
        data = []
        for n,(scenario,sample) in enumerate(zip(spec['scenarios'],rec['recorded'],strict=True)):
            require(scenario['name'] == sample['name'],'Scenario order')
            data.append(validate_trace(traces,(family,n),len(scenario['steps'])))
            for j,(step,ref) in enumerate(zip(scenario['steps'],sample['steps'],strict=True)):
                op = step['legacy']['op']
                counts[family,op][ref['ok']] += 1
                if 'differs' in step or 'v2seen' in step:
                    differences[op].append([family,n,j,step.get('differs','observation override')])
        comparisons[family] = dict(test=proof(lines,[test])[0],scenarios=data)
    require(not traces and len(families)==53,'Unexpected family or trace')
    commands = load('commands')
    require(commands == {r['legacyOp']:[r['targetOp'],r['legacyModelAllowed']=='true'] for r in registers['operations']},'Command projection')
    for r in registers['operations']:
        op = r['legacyOp']
        family = Path(r['positiveTest'].split()[0]).stem
        require(counts[family,op][True] and (counts[family,op][False] or op in ('text.read','tube.stop')), 'Missing control: '+op)
        changed = r['decision'] != 'preserved' or op in differences
        row('operations',op,['P06 parity: '+family+' matches the legacy engine step by step',*checks['authorization']['auth:model-ops']],
            'Owner decision and replacement scope required' if changed else '')
    editions = {p['id']:p for p in load('packs')}
    for r in registers['packs']:
        p = editions[r['id']]
        require(p['sha256']==r['sha256'] and p['version']==r['version'],'Wrong pack projection')
        row('packs',r['id'],['P15.3 pack lifecycle '+r['id'],'original pack '+r['id']],'Source digest, settings and replay exercised. Legacy behavior review remains open.')
    for r in registers['authorization']:
        key = r['id']
        row('authorization',key,checks['authorization'][key],
            'CLI setup or offline recovery replaces original workflow' if key in ('auth:setup','auth:backups') else
            'Legacy integration excluded. Check native equivalents against ADR-0002 and ADR-0007.' if key in ('auth:st-import','auth:extension') else '')
    for r in registers['historical-scenarios']:
        ref = r['reference']
        tests = checks['history'][ref]
        require(tests,'No control '+ref)
        row('historical-scenarios',ref,tests,'' if r['status'].startswith('passing') or ref in ('ENG-307','APP-502','PACK-301','PACK-302','PACK-304') else
            'Related controls executed. Full trigger and adjacent cases require review.')
    origins = load('origins')
    tap = read(ROOT/TAP)
    files[TAP] = digest(tap)
    require(files[TAP] == origins['tap'] and '# pass 1188' in tap,'Reference suite changed')
    by_file = defaultdict(list)
    suite = tap.splitlines()
    for number,(line,name) in enumerate(origins['cases'],1):
        require(suite[line-1].startswith('ok '+str(number)+' - '),'TAP numbering')
        by_file[name].append(line)
    require(len(origins['cases']) == 1188 and len(by_file)==196,'Incomplete reference')
    for r in registers['tests']:
        name = r['path']
        require(by_file[name],'No legacy cases '+name)
        row('tests',name,checks['suites'][name],'Individual intent review incomplete',TAP,by_file[name][0])
        for n in by_file[name]:
            title = re.sub(r'^ok [0-9]+ - ','',suite[n-1])
            related = [label for label in lines if any(code in label for code in re.findall(r'\b(?:LLM|APP|ST|ENG|PARTY|PACK)-\d{3}\b',title))]
            row('intents',name+' #'+str(n),related or checks['suites'][name][:1],'Review matching issue' if related else 'Suite-level control only',TAP,n)
    for r in registers['historical-tests']:
        tests = checks['earlier'][r['id']]
        if r['reference']=='legacy-restore-not-atomic':
            tests = ['P14.4 staged restore never replaces an occupied installation and rollback preserves subsequent play']
        row('historical-tests',r['id'],tests,'' if r['status'].startswith('passing') else 'Confirm original assertion against native replacement')
    for group in ['features','journeys','settings','host-dependencies','source-index']:
        for r in registers[group]:
            key = next(iter(r.values()))
            if group in ('source-index','host-dependencies'):
                # A crosswalk is inventory, not a behavioral pass.
                continue
            verified = r['status'].startswith('verified')
            tests = checks['verified'].get(key,[])
            row(group,key,tests,'' if verified and tests else 'No current matching proof' if verified else r['status'])
    approvals = load('reviews')
    by_id = {(r['group'],r['id']):r for r in results}
    for review in approvals:
        key = (review['group'],review['id'])
        row_data = by_id.pop(key)
        require(review['outcome'] in ('preserved','replaced','retired'),'Unknown disposition')
        require(review['reviewer'].strip() and review['scope'].strip() and review['tests'],'No review or control')
        require(review['sourceHash']==files[row_data['source']],'Stale review')
        if review['outcome']!='preserved' or (key[0]=='operations' and row_data['reason']):
            # Only a repository decision explicitly naming this scope can authorize a difference.
            name = review['decision']
            require(re.fullmatch(r'decisions/ADR-[0-9]{4}-[a-z0-9-]+[.]md',name),'Decision path')
            body = read(ROOT/name)
            require(digest(body)==review['decisionHash'] and '/'.join(key) in body.splitlines()
                    and 'Owner approval: accepted' in body.splitlines(),'Missing approval')
            signed = subprocess.run(['git','log','-1','--format=%G?','--',name],cwd=ROOT,capture_output=True,text=True)
            require(signed.stdout.strip()=='G' and subprocess.run(['git','diff','--quiet',sha,'--',name],cwd=ROOT).returncode==0,
                    'Decision needs a trusted signature')
            files[name] = digest(body)
        refs = proof(lines,review['tests'])
        if review['outcome']=='preserved' and key[0] in ('historical-scenarios','historical-tests'):
            require(set(row_data['tests']) <= set(refs),'Review omits required controls for '+key[1])
        row_data.update(status='pass',reason=review['scope'],tests=refs,review=review)
    counts_by_group = {g:dict(Counter(r['status'] for r in results if r['group']==g))
                       for g in sorted({x['group'] for x in results})}
    return dict(build=sha,legacy=SOURCE,release=complete(results),summary=counts_by_group,files=files,
                comparisons=comparisons,differences=differences,results=results)


def dashboard(data,ci):
    esc = html.escape
    lines = ci.splitlines()
    out = ['''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Continuum | Functional parity</title><style>
body{font:16px/1.5 system-ui;max-width:78rem;margin:auto;padding:1.3rem;background:#f8f9fa;color:#132d35}
a{color:#095b85}summary,h2{font-weight:650}summary{cursor:pointer;padding:.7rem}details{background:white;margin:.6rem 0}
table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{text-align:left;vertical-align:top;padding:.5rem;border-top:1px solid #ccc;overflow-wrap:anywhere}
input{padding:.6rem;max-width:90%}code{overflow-wrap:anywhere}.blocked{color:#8a3412}.pass{color:#11644a}
</style><main><h1>Functional parity</h1>''']
    out.append('<h2>'+('All listed checks passed' if data['release'] else 'Release blocked')+'</h2>')
    out.append('<p>Native build <code>'+data['build']+'</code><br>Frozen source <code>'+SOURCE+'</code></p>')
    out.append('<p><a href="manifest.json">Evidence manifest</a> &middot; <a href="'+CI+'">Clean CI</a> &middot; <a href="../../tools/p15/origins.json">1,188 TAP origins</a></p>')
    out.append('<p>Each group shows passes and open obligations. A passing related test alone cannot close an obligation. See the manifest for expected and actual scenario digests.</p>')
    out.append('<label>Filter obligations <input id="query" type="search"></label>')
    for group,counts in data['summary'].items():
        out.append(f'<details><summary>{group} &middot; {counts.get("pass",0)} passed &middot; {counts.get("blocked",0)} open</summary>')
        out.append('<table><thead><tr><th>Obligation</th><th>Result</th><th>Executed controls</th></tr></thead><tbody>')
        for r in data['results']:
            if r['group']!=group:
                continue
            key,status = esc(r['id']),r['status']
            source = '../../'+esc(r['source'])+('#L'+str(r['line']) if r['line'] else '')
            controls = '<br>'.join(f'<a href="{CI}#L{i}">L{i} {esc(lines[i-1][2:])}</a>' for i in r['tests'])
            reason = esc(r['reason'])
            if group=='intents':
                key += ' (legacy TAP line '+str(r['line'])+')'
            if group=='operations':
                for family,n,j,note in data['differences'].get(r['id'],[]):
                    reason += f'<br>{esc(family)} {n+1}.{j+1} {esc(note)}'
            out.append(f'<tr><td><a href="{source}">{key}</a></td><td class="{status}">{status} {reason}</td><td>{controls}</td></tr>')
        out.append('</tbody></table></details>')
    out.append("""</main><script>
const query=document.querySelector('#query');
query.oninput=()=>{const term=query.value.trim().toLowerCase();
for(const section of document.querySelectorAll('details')){
let any=false;
for(const row of section.querySelectorAll('tbody tr')){
row.hidden=!row.textContent.toLowerCase().includes(term);
any ||= !row.hidden;
}
section.hidden=!any;section.open=!!term && any;
}};
</script></html>""")
    return '\n'.join(out)+'\n'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--write',action='store_true',help='Create evidence once in the local evidence directory')
    parser.add_argument('--refresh',action='store_true',help='Replace only clean, Git-archived reports for an older build')
    parser.add_argument('--release',action='store_true',help='Fail on any unresolved obligation')
    args = parser.parse_args()
    ci = read(OUT/CI)
    data = collect(ci)
    artifacts = {'manifest.json':json.dumps(data,ensure_ascii=True,sort_keys=True,indent=1)+'\n','index.html':dashboard(data,ci)}
    if args.refresh:
        require(not args.write and not args.release,'Use --refresh alone')
        for name in artifacts:
            path = (OUT/name).relative_to(ROOT).as_posix()
            old = subprocess.check_output(['git','show','HEAD:'+path],cwd=ROOT).decode()
            require(read(OUT/name)==old,'Uncommitted report: '+name)
        require(json.loads(read(OUT/'manifest.json'))['build'] != data['build'],'Already archived this build')
    for name,body in artifacts.items():
        file = OUT/name
        if args.refresh:
            file.write_text(body,encoding='utf8',newline='\n')
        if args.write and not file.exists():
            with file.open('x',encoding='utf8',newline='\n') as f:
                f.write(body)
        require(read(file)==body,'Evidence differs: '+name)
    print(json.dumps(data['summary']))
    if not data['release']:
        print('Release blocked')
        if args.release:
            return 1
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (OSError,ValueError,KeyError,IndexError,TypeError) as error:
        sys.exit('Invalid parity evidence: '+str(error))
