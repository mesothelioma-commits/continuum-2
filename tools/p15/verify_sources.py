"""Audit frozen projections using only a read-only pinned source tree."""
import collections, csv, hashlib, json, re, sys
from pathlib import Path

root = Path(__file__).resolve().parents[2]


def rows(name):
    with (root / 'registers' / (name+'.csv')).open(encoding='utf8',newline='') as f:
        return list(csv.DictReader(f))


def source(row):
    data = (Path(sys.argv[1]) / row['path']).read_bytes().replace(b'\r\n',b'\n')
    if hashlib.sha256(data).hexdigest() != row['sha256']:
        sys.exit('Source differs: '+row['path'])
    return data.decode()


packs = []
for row in rows('packs'):
    d = json.loads(source(row))
    if any(d[k] != row[k] for k in ('id','version','format')):
        sys.exit('Wrong edition: '+row['id'])
    packs.append(dict(id=d['id'], version=d['version'], sha256=row['sha256'],
                      commands=dict(collections.Counter(x['op'] for x in d.get('ops',[]))),
                      sections={k:len(v) for k,v in d.items() if isinstance(v,(dict,list))}))

# Three lore suites reuse titles. Disambiguate using their contiguous TAP blocks.
lore = {578:'adult',580:'adult',583:'cannabis',584:'lingerie',586:'lingerie'}
tap = (root / 'evidence/P00/reference-tests.tap').read_text(encoding='utf8')
sources = {r['path']:re.sub(r'\\u([0-9a-fA-F]{4})',lambda m:chr(int(m[1],16)),source(r)) for r in rows('tests')}
cases = []
for n,line in enumerate(tap.splitlines(),1):
    m = re.match(r'^ok (\d+) - (.*)',line)
    if not m:
        continue
    number, title = int(m[1]), m[2].replace('\\#','#')
    if 450 <= number <= 453:
        title = re.sub(r'^fixture [\w-]+\.json:', 'fixture $'+'{f}:', title)
    hits = [k for k,v in sources.items() if title in v or title in v.replace("\\'","'").replace('\\"','"')]
    if number in lore:
        hits = [h for h in hits if h == 'tests/lore-'+lore[number]+'.test.js']
    if len(hits) != 1 or number != len(cases)+1:
        sys.exit(f'Ambiguous origin at case {number}')
    cases.append([n,hits[0]])
origins = dict(tap=hashlib.sha256(tap.encode()).hexdigest(),cases=cases)
for name,data in [('origins',origins),('packs',packs)]:
    path = Path(__file__).with_name(name+'.json')
    if json.loads(path.read_bytes()) != data:
        sys.exit('Index differs: '+name)
print(len(cases),'cases in',len(sources),'files and',len(packs),'pack projections verified')
