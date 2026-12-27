"""P01.3: every historical failure gets an owner phase and an executable v2 test target.

registers/historical-scenarios.csv (95 rows, the 0.99.157-0.99.160 re-audits): owner, v2Test, legacyTests, status.
registers/historical-tests.csv (new): every other audit test case in the reference (audit4-9, 0.99.91, 0.99.92,
0.99.154, 0.99.156), by its test name, plus registers/findings/*.md, each with an owner and a v2 test target.

Run: python -I tools/p01/map_history.py
"""
import csv, re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REF = ROOT.parent / 'continuum-next-reference'
LEADS = {'P03': 'Platform', 'P04': 'Core', 'P05': 'Core', 'P06': 'Simulation', 'P07': 'Core', 'P08': 'AI', 'P09': 'Simulation',
         'P10': 'Web', 'P11': 'Platform', 'P13': 'Adapters', 'P14': 'Data', 'P15': 'QA'}
# Exceptions to the by-prefix owner, from each scenario's words.
OWNER = {
    'APP-303': 'P09', 'APP-401': 'P09', 'APP-305': 'P14', 'APP-306': 'P14', 'APP-403': 'P14', 'APP-307': 'P04',
    'ENG-301': 'P04', 'ENG-302': 'P04', 'ENG-303': 'P04', 'ENG-310': 'P09', 'ENG-408': 'P09', 'ENG-409': 'P09', 'ENG-410': 'P04',
    'ENG-411': 'P09', 'ENG-304': 'P04', 'ENG-401': 'P14', 'ENG-402': 'P04', 'ENG-501': 'P04', 'ENG-502': 'P04', 'ENG-601': 'P04',
    'ENG-311': 'P07', 'ST-303': 'P13', 'ST-304': 'P13', 'ST-404': 'P13',
}
PREFIX = {'APP': 'P10', 'DATA': 'P14', 'PARTY': 'P11', 'ENG': 'P06', 'LLM': 'P08', 'PACK': 'P05', 'ST': 'P08',
          'AUTH': 'P03', 'SEC': 'P03', 'REPLAY': 'P04', 'STATE': 'P04', 'TIME': 'P06', 'PERF': 'P15'}


def owner(ref):
    ph = OWNER.get(ref) or PREFIX.get(ref.split('-')[0], 'P15')
    return f'{ph} {LEADS[ph]}'


def test_cases():
    out = []
    for f in sorted((REF / 'tests').glob('*.test.js')):
        audit = f.name.startswith('audit') or f.name.startswith('reaudit')
        text = f.read_text(encoding='utf8')
        for m in re.finditer(r"^\s*test\((['`\"])(.+?)\1", text, re.M):
            # Audit files count whole; elsewhere only a test that names an audit finding.
            if audit or re.search(r'\b[A-Z]+-\d{3}\b', m.group(2)):
                out.append((f.name, text[:m.start()].count('\n') + 1, m.group(2)))
    return out


def main():
    cases = test_cases()
    by_ref = {}
    for f, line, name in cases:
        for ref in re.findall(r'\b([A-Z]+-\d{3})\b', name):
            by_ref.setdefault(ref, []).append(f'{f}:{line}')
    p = ROOT / 'registers/historical-scenarios.csv'
    with p.open(encoding='utf8', newline='') as fh:
        r = csv.DictReader(fh); fields = r.fieldnames; rows = list(r)
    for extra in ['owner', 'legacyTests']:
        if extra not in fields: fields.append(extra)
    known = set()
    for row in rows:
        ref = row['reference']; known.add(ref)
        legacy = by_ref.get(ref, [])
        if not legacy:
            raise SystemExit(f'no legacy test names {ref}')
        row.update(owner=owner(ref), legacyTests=' '.join(legacy), status='mapped',
                   v2Test=f'tests/historical/{ref}.test (fails on the reference behavior, passes on v2)')
    with p.open('w', encoding='utf8', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=fields, lineterminator='\n'); w.writeheader(); w.writerows(rows)

    extra = []
    for f, line, name in cases:
        refs = re.findall(r'\b([A-Z]+-\d{3})\b', name)
        if refs and all(x in known for x in refs):
            continue
        ref = refs[0] if refs else ''
        ph = owner(ref) if ref else 'P15 QA'
        extra.append({'id': f'{f.removesuffix(".test.js")}:{line}', 'reference': ref, 'legacyTest': f'tests/{f}:{line}', 'name': name[:200],
                      'owner': ph, 'v2Test': f'tests/historical/{(ref or f.removesuffix(".test.js") + "-" + str(line))}.test', 'status': 'mapped'})
    for md in sorted((ROOT / 'registers/findings').glob('*.md')):
        title = md.read_text(encoding='utf8').splitlines()[0].lstrip('# ').strip()
        extra.append({'id': f'finding:{md.stem}', 'reference': md.stem, 'legacyTest': 'none (found in P00 rehearsal)', 'name': title,
                      'owner': 'P03 Platform', 'v2Test': f'tests/historical/{md.stem}.test', 'status': 'mapped'})
    q = ROOT / 'registers/historical-tests.csv'
    with q.open('w', encoding='utf8', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=list(extra[0]), lineterminator='\n'); w.writeheader(); w.writerows(extra)
    print('scenarios:', len(rows), Counter(r['owner'] for r in rows).most_common())
    print('other historical tests:', len(extra), Counter(r['owner'] for r in extra).most_common())


if __name__ == '__main__':
    main()
