"""Run from the repo root on a clean build. Output contains only synthetic measurements."""
import argparse
import json
from pathlib import Path
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor

PROFILES = [(100,16001),(500,16001),(1000,16001),(1000,16002),(1000,16003)]
SIZES = [100,1000,5000,10000,25000]


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument('volume', type=Path)
    cli.add_argument('out', type=Path)
    args = cli.parse_args()
    if output('git','status','--porcelain') or not args.volume.is_dir() or args.out.exists():
        cli.error('require clean tree, existing second volume and unused output file')
    sha = output('git','rev-parse','HEAD')
    host = json.loads(output('node','-p',"""JSON.stringify({node:process.version,sqlite:process.versions.sqlite,
        os:process.platform,cpu:os.cpus()[0].model,threads:os.cpus().length,ram:os.totalmem()})"""))
    if not host['node'].startswith('v24.'):
        cli.error('use Node 24')
    result = dict(build=sha,host=host,runs=[])
    def run(name,*params):
        start = time.monotonic()
        proc = subprocess.run(['node','--expose-gc',f'tools/p16/{name}.ts',*map(str,params)],
                              capture_output=True, encoding='utf8', errors='replace')
        rows = [json.loads(line) for line in proc.stdout.splitlines()]
        return dict(tool=name,args=list(params[:2]),exit=proc.returncode,
                    seconds=round(time.monotonic()-start,3),rows=rows)

    def record(entry):
        result['runs'].append(entry)
        args.out.write_text(json.dumps(result, indent=2)+'\n',encoding='utf8')
        print(entry['tool'],entry['args'],entry['exit'],entry['seconds'],flush=True)

    # A five-minute closed store can sleep while independent test installations run.
    with ThreadPoolExecutor(1) as pool:
        pause = pool.submit(run,'campaign',*PROFILES[0],args.volume)
        for pair in PROFILES[1:]:
            record(run('campaign',*pair,args.volume))
        record(pause.result())
    for size in SIZES:
        record(run('load',size))
    if any(r['exit'] for r in result['runs']) or output('git','rev-parse','HEAD') != sha:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
