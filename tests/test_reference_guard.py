"""P00.1 acceptance: the path and SHA guards reject the production directory.

Run: python -I -m unittest discover -s tests -v   (from the v2 root; needs ../continuum-next-reference)
Each case clones the reference into a temporary folder, so neither checkout is changed.
"""
import os, shutil, stat, subprocess, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
import reference_guard as G  # noqa: E402

REF = ROOT.parent / 'continuum-next-reference'


def run(*a, cwd=None):
    subprocess.run(a, cwd=cwd, check=True, capture_output=True)


def unlock(path):
    for d, _, fs in os.walk(path):
        for f in fs:
            os.chmod(os.path.join(d, f), stat.S_IWRITE | stat.S_IREAD)


@unittest.skipUnless((REF / '.git').exists(), 'the reference checkout is missing')
class Guard(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix='v2guard-'))
        self.copy = self.tmp / 'ref'
        run('git', 'clone', '-q', '-c', 'core.autocrlf=false', '--no-hardlinks', str(REF), str(self.copy))
        run('git', '-c', 'advice.detachedHead=false', 'checkout', '-q', G.BASELINE, cwd=self.copy)

    def tearDown(self):
        unlock(self.tmp)
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_production_directory_is_refused(self):
        live = ROOT.parent / 'continuum-next'
        self.assertTrue(any('protected directory' in r for r in G.check(live)))
        self.assertTrue(any('protected directory' in r for r in G.check(live / 'src')))

    def test_workspace_is_refused(self):
        self.assertTrue(any('v2 workspace' in r for r in G.check(ROOT)))

    def test_writable_baseline_is_refused_until_locked(self):
        self.assertTrue(any('writable' in r for r in G.check(self.copy)))
        G.lock(self.copy)
        self.assertEqual(G.check(self.copy), [])

    def test_other_commit_is_refused(self):
        run('git', '-c', 'advice.detachedHead=false', 'checkout', '-q', 'HEAD~1', cwd=self.copy)
        G.lock(self.copy)
        self.assertTrue(any('is not the baseline' in r for r in G.check(self.copy)))

    def test_local_change_is_refused(self):
        (self.copy / 'README.md').write_text('changed', encoding='utf8')
        G.lock(self.copy)
        self.assertTrue(any('local changes' in r for r in G.check(self.copy)))

    def test_protected_roots_from_local_config(self):
        cfg = ROOT / 'guard.local.json'
        had = cfg.read_text(encoding='utf8') if cfg.exists() else None
        try:
            cfg.write_text('{"protected": ["%s"]}' % str(self.tmp).replace('\\', '/'), encoding='utf8')
            G.lock(self.copy)
            self.assertTrue(any('protected directory' in r for r in G.check(self.copy)))
        finally:
            if had is None: cfg.unlink()
            else: cfg.write_text(had, encoding='utf8')


if __name__ == '__main__':
    unittest.main()
