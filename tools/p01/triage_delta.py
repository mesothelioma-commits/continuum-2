"""P01 (DT-005): the files continuum-next changed after the 0.99.160 baseline, triaged like the source index.

Reads continuum-next's git history (read only) between the baseline and the commit given, and writes
registers/source-delta.csv. Run: python -I tools/p01/triage_delta.py <commit>
"""
import csv, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
NEXT = ROOT.parent / 'continuum-next'
BASE = '67383a69bcd762fcce3e435f8f2b3c081781d5ff'
sys.path.insert(0, str(ROOT / 'tools/p01'))
import triage_sources as T  # noqa: E402

NEW = {
    'src/foreign.js': ('preserved', 'P08', 'packages/intelligence (words in another script, put back by repair)'),
    'tests/replyfixes.test.js': ('preserved', 'P08', 'port intent: tests of reply repair and clothes fixes (0.99.161-0.99.163)'),
}


def main():
    head = subprocess.run(['git', '-C', str(NEXT), 'rev-parse', sys.argv[1]], capture_output=True, text=True, check=True).stdout.strip()
    diff = subprocess.run(['git', '-C', str(NEXT), 'diff', '--name-status', BASE, head], capture_output=True, text=True, check=True).stdout
    log = subprocess.run(['git', '-C', str(NEXT), 'log', '--format=%s', f'{BASE}..{head}'], capture_output=True, text=True, check=True).stdout
    releases = sorted({s.split(':')[0] for s in log.splitlines() if s.startswith('0.99.')})
    mapped = {**T.SRC, **T.ROOTFILES, **T.DOCS, **T.TOOLS, **NEW}
    rows = []
    for line in diff.splitlines():
        status, path = line.split('\t')[0], line.split('\t')[-1]
        if path in mapped: d, ph, tgt = mapped[path]
        elif path.startswith('docs/'): d, ph, tgt = 'redesigned', 'P18', 'docs (v2): ' + path.split('/')[-1]
        elif path.startswith('tests/'): d, ph, tgt = T.test_owner(path, mapped)
        else: d, ph, tgt = 'unresolved', 'P01', 'no rule yet'
        blob = subprocess.run(['git', '-C', str(NEXT), 'rev-parse', f'{head}:{path}'], capture_output=True, text=True).stdout.strip()
        rows.append({'path': path, 'change': {'A': 'added', 'M': 'modified', 'D': 'deleted'}.get(status[0], status), 'gitBlob': blob,
                     'releases': ' '.join(releases), 'disposition': d, 'mappedTo': tgt, 'owner': f'{ph} {T.LEADS.get(ph, "")}'.strip(),
                     'evidence': f'tools/p01/triage_delta.py (continuum-next {head[:7]}; DT-005)'})
    with (ROOT / 'registers/source-delta.csv').open('w', encoding='utf8', newline='') as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator='\n'); w.writeheader(); w.writerows(rows)
    print(len(rows), 'files changed after the baseline, in', releases)


if __name__ == '__main__':
    main()
