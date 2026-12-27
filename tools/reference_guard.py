"""P00.1: accept a legacy reference checkout only if it is the pinned baseline, clean and read-only.

Refuses anything that could be the production installation or the live development checkout:
- a path inside a protected root (the live continuum-next checkout by default; add more in
  guard.local.json as {"protected": ["..."]}, which is not committed),
- a checkout whose HEAD is not the ledger's baseline, or with local changes,
- a checkout whose files can be written.

Usage: python -I tools/reference_guard.py PATH        exit 0 accepted, 1 refused (with reasons)
       python -I tools/reference_guard.py --lock PATH  make the checkout's files read-only first
Offline: runs git only against the given path.
"""
import json, os, stat, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASELINE = json.loads((ROOT / 'registers/backlog.json').read_text(encoding='utf8'))['baseline']


def protected_roots():
    roots = [ROOT.parent / 'continuum-next']
    local = ROOT / 'guard.local.json'
    if local.is_file():
        roots += [Path(p) for p in json.loads(local.read_text(encoding='utf8')).get('protected', [])]
    return [r.resolve() for r in roots]


def git(path, *args):
    r = subprocess.run(['git', '-C', str(path), *args], capture_output=True, text=True)
    return r.stdout.strip() if r.returncode == 0 else None


def tracked_files(path):
    out = git(path, 'ls-files', '-z')
    return [path / f for f in (out or '').split('\0') if f]


def lock(path):
    for f in tracked_files(path):
        os.chmod(f, stat.S_IREAD)


def check(path):
    p = Path(path).resolve()
    reasons = []
    if p == ROOT or ROOT in p.parents or p in ROOT.parents:
        reasons.append('the v2 workspace itself')
    for r in protected_roots():
        if p == r or r in p.parents or p in r.parents:
            reasons.append(f'protected directory ({r.name})')
    if not (p / '.git').exists():
        reasons.append('not a git checkout')
        return reasons
    head = git(p, 'rev-parse', 'HEAD')
    if head != BASELINE:
        reasons.append(f'HEAD {head} is not the baseline {BASELINE}')
    if git(p, 'status', '--porcelain', '--untracked-files=no'):
        reasons.append('has local changes')
    files = tracked_files(p)
    writable = [f for f in files if os.access(f, os.W_OK)]
    if not files:
        reasons.append('no tracked files')
    elif writable:
        reasons.append(f'{len(writable)} of {len(files)} files are writable (run with --lock)')
    return reasons


if __name__ == '__main__':
    args = sys.argv[1:]
    if not args:
        raise SystemExit(__doc__)
    if args[0] == '--lock':
        target = Path(args[1]).resolve()
        if [r for r in check(target) if not r.endswith('(run with --lock)')]:
            print('REFUSED to lock:', '; '.join(check(target)))
            raise SystemExit(1)
        lock(target)
        args = args[1:]
    reasons = check(args[0])
    if reasons:
        print('REFUSED', args[0], '-', '; '.join(reasons))
        raise SystemExit(1)
    print('ACCEPTED', Path(args[0]).resolve().name, 'at', BASELINE)
