"""P00.2: a repeatable environment manifest, versions only (no keys, hosts, paths or story data).

Usage: python -I tools/env_manifest.py [--server] > evidence/P00/environment.json
  --server  also asks the server, read-only, over ssh (from Git Bash, set MSYS2_ENV_CONV_EXCL="*" so the folder is not rewritten). The host and SillyTavern folder come from the
            environment (CN_HOST, CN_ST_DIR) and are never written to the output.
"""
import json, os, platform, shlex, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REF = ROOT.parent / 'continuum-next-reference'
NODE_SQLITE = 'const m=require("node:sqlite");console.log(new m.DatabaseSync(":memory:").prepare("select sqlite_version() v").get().v)'


def out(*cmd, **kw):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=60, **kw)
        return r.stdout.strip().splitlines()[-1] if r.returncode == 0 and r.stdout.strip() else None
    except (OSError, subprocess.TimeoutExpired):
        return None


def local():
    ref = json.loads((REF / 'package.json').read_text(encoding='utf8')) if (REF / 'package.json').is_file() else {}
    manifest = json.loads((REF / 'manifest.json').read_text(encoding='utf8')) if (REF / 'manifest.json').is_file() else {}
    return {
        'os': f'{platform.system()} {platform.release()} {platform.version()}',
        'python': platform.python_version(),
        'node': out('node', '--version'),
        'npm': out('npm.cmd' if os.name == 'nt' else 'npm', '--version'),
        'git': out('git', '--version'),
        'node_sqlite': out('node', '--no-warnings', '-e', NODE_SQLITE),
        'reference': {
            'commit': out('git', '-C', str(REF), 'rev-parse', 'HEAD'),
            'version': manifest.get('version'),
            'engines': ref.get('engines'),
            'npm_dependencies': sorted({**ref.get('dependencies', {}), **ref.get('devDependencies', {})}) or 'none',
            'bundled_packs': sum(1 for _ in (REF / 'packs').glob('**/*.json')) if (REF / 'packs').is_dir() else 0,
        },
    }


def server():
    host, st = os.environ.get('CN_HOST'), os.environ.get('CN_ST_DIR')
    if not host or not st:
        return {'skipped': 'CN_HOST and CN_ST_DIR not set'}
    q = shlex.quote
    script = f"""
echo "os=$(uname -sr)"
echo "docker=$(docker version --format '{{{{.Server.Version}}}}')"
echo "sqlite_host=$(sqlite3 --version | cut -d' ' -f1)"
echo "continuum_image=$(docker inspect -f '{{{{.Config.Image}}}}' continuum)"
echo "continuum_node=$(docker exec continuum node --version)"
echo "continuum_node_sqlite=$(docker exec continuum node --no-warnings -e {q(NODE_SQLITE)})"
echo "extension=$(grep -o '"version": *"[^"]*"' {q(st)}/data/default-user/extensions/continuum-next/manifest.json | cut -d'"' -f4)"
echo "sillytavern=$(docker exec rp-sillytavern sh -c 'grep -o "\\"version\\": *\\"[^\\"]*\\"" /home/node/app/package.json | head -1' | cut -d'"' -f4)"
echo "sillytavern_node=$(docker exec rp-sillytavern node --version)"
echo "sillytavern_image_id=$(docker inspect -f '{{{{.Image}}}}' rp-sillytavern | cut -c8-19)"
echo "koboldcpp_image_id=$(docker inspect -f '{{{{.Image}}}}' rp-koboldcpp | cut -c8-19)"
echo "comfyui_image=$(docker inspect -f '{{{{.Config.Image}}}}' rp-comfyui)"
"""
    r = subprocess.run(['ssh', host, 'sh -s'], input=script, capture_output=True, text=True, timeout=120)
    found = dict(l.split('=', 1) for l in r.stdout.splitlines() if '=' in l)
    for k, v in found.items():
        if host in v or st in v:
            found[k] = '<redacted>'
    return found


if __name__ == '__main__':
    data = {'kind': 'continuum-2 environment manifest', 'local': local()}
    if '--server' in sys.argv:
        data['server'] = server()
    print(json.dumps(data, indent=2))
