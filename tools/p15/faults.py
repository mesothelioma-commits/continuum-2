"""Check the recorded commit and match the controls within their own blocks."""
import re

EXPECTED = {
    'a':'P15.2 ST-302 ST-402 ST-501 ',
    'b':'P15.2 LLM-501 ',
    'c':'P15.2 LLM-301 LLM-401 ',
    'd':'P15.2 ST-301 ST-403 ST-405 ST-502 ',
}


def caught(faults, build):
    if not faults.startswith('commit '+build+',') or not re.search(r'^4/4 caught \(of \d+, chosen by: track15\)\s*\Z',faults,re.M):
        return False
    blocks = {}
    active = None
    for line in faults.splitlines():
        if line.startswith(('MISSED','BROKEN')):
            return False
        if line.startswith('CAUGHT'):
            match = re.fullmatch(r'CAUGHT  track15([abcd]) .+',line)
            if not match or match[1] in blocks:
                return False
            active = match[1]
            blocks[active] = []
        elif line.startswith('    by: '):
            if active is None:
                return False
            blocks[active].append(line[8:])
        else:
            active = None
    return all(any(name.startswith(title) for name in blocks.get(code,[])) for code,title in EXPECTED.items())
