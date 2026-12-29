"""Build the offline P10 fixture index from the public design contract and synthetic evidence."""
import csv
from html import escape
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parents[2]
folder = root / 'evidence/P10'
web = root / 'apps/web'
contract = root / 'docs/ux/reference/UX01-05/contracts/Components.csv'
# Family -> implementation, component, suite, captures (optional). Captures illustrate individual
# journeys. A family without a capture still has its live fixture in the named browser suite.
fixtures = {
    'Shell': ('App', 'App', 'states', 'safe reader-new reader-classic'),
    'Navigation': ('shell/Workspace', 'Workspace', 'workspace', 'forced'),
    'Button': ('Home', 'Home', 'shared', 'home-390x560'),
    'Selection': ('story/Shared', 'Shared', 'shared', 'shared-390x560'),
    'Form': ('Home', 'Home', 'shared', ''),
    'Text editor': ('story/Composer', 'Composer', 'story', 'rtl storage'),
    'Data view': ('present/Journal', 'Journal', 'journal', ''),
    'Chart': ('present/Map', 'MapPage', 'map', ''),
    'Overlay': ('shell/Palette', 'Palette', 'library', ''),
    'Story message': ('story/Transcript', 'Transcript', 'branches', 'large line-narrowest stopped'),
    'Composer': ('story/Composer', 'Composer', 'states', 'waiting refused'),
    'Send status': ('shell/Workspace', 'Receipt', 'states', 'receipt turn-receipt stale-tools'),
    'Character chip': ('shell/Strip', 'Strip', 'workspace', 'strip-cover'),
    'Gameplay record': ('present/Character', 'Character', 'character', 'character-390x560'),
    'Source drawer': ('present/Source', 'SourceStatus', 'source', 'source-pending source-offline source-revised source-comparison'),
    'Change review': ('story/Reviews', 'Reviews', 'corrections', 'changes-390x560 decide-390x560'),
    'Confirmation': ('present/Correct', 'Proposal', 'corrections', 'applying'),
    'Diagnostic card': ('Admin', 'Server', 'states', 'diagnostics'),
    'Photo region': ('present/Picture', 'Picture', 'picture', ''),
    'Notification': ('present/World', 'WorldPage', 'world', ''),
}
later = {'Party roster': 'P11', 'Studio canvas': 'P12', 'Asset thumbnail': 'P13.3'}
guide = (folder / 'gallery.md').read_text(encoding='utf8')
labels = {name: label for label, name in re.findall(r'\[([^\]]+)\]\(gallery/([\w-]+)\.png\)', guide)}
examples = {row[1].strip(): row[2].strip() for row in
            (line.split('|') for line in guide.splitlines() if line.startswith('| ')) if len(row) == 5}
header = """<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Continuum | Interface fixtures</title>
<style>
*{box-sizing:border-box}body{font:1rem/1.55 system-ui;margin:auto;max-width:74rem;padding:1rem;color:#162c2a;background:#f6f7f5}
h1,h2{font-family:Georgia,serif;font-weight:normal;margin:.25em 0}h1{font-size:clamp(2rem,5vw,3rem)}
a{color:#00615b}input{display:block;font:inherit;max-width:100%;padding:.55em;border:1px solid;border-radius:.3em}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,29rem),1fr));gap:1rem}
article{background:white;border:1px solid #bbc8c3;border-radius:.5em;padding:1rem;overflow-wrap:anywhere}
figure{margin:1em 0}img{width:100%;max-height:22rem;object-fit:contain;object-position:left;display:block}
select{font:inherit;padding:.45em;max-width:100%}dt{font-weight:600}dd{margin:0 0 .8em}dd small{display:block}
summary{cursor:pointer;padding:.5rem 0}small{color:#42605c}a:focus-visible,summary:focus-visible,input:focus-visible{outline:3px solid #984000}
</style>
<body><header><small>CONTINUUM 2.0 / EARLY-T36</small><h1>Interface fixtures</h1>
<p>Use the linked browser tests with synthetic data. Each card gives a manual check and the design contract.
Captures show individual examples. A card alone does not establish coverage.</p>
<label>Filter by component, state or test <input type="search" id="query"></label>
<label for="result">Evidence</label> <select id="result"><option value="">All fixtures</option>
<option>observed</option><option>open</option><option>deferred</option><option>inapplicable</option>
</select>
<p role="status" id="count"></p></header><main>"""
footer = """</main><script>
const query = document.querySelector('#query'), cards = [...document.querySelectorAll('article')];
const result = document.querySelector('#result');
function filter() {
    const text = query.value.trim().toLowerCase();
    let visible = 0;
    for (const card of cards) {
        const rows = [...card.querySelectorAll('[data-result]')];
        const matches = [...card.children].some(child => !child.matches('.states') && child.textContent.toLowerCase().includes(text));
        for (const row of rows) row.hidden = (!!result.value && row.dataset.result !== result.value) ||
            (!matches && !row.textContent.toLowerCase().includes(text));
        card.hidden = rows.length ? rows.every(row => row.hidden) : !!result.value || !matches;
        if (!card.hidden) visible++;
    }
    document.querySelector('#count').textContent = visible + ' of ' + cards.length + ' families';
}
query.addEventListener('input', filter);
result.addEventListener('change', filter);
filter();
</script></body></html>"""


def render():
    cards = []
    used = set()
    states = {}
    for state in csv.DictReader((folder / 'states.csv').read_text(encoding='utf8').splitlines()):
        component = state['component']
        family = {'App shell': 'Shell', 'Input box': 'Composer'}.get(component, component)
        states.setdefault(family, []).append(state)
    rows = list(csv.DictReader(contract.read_text(encoding='utf8').splitlines()))
    if {row['Family'] for row in rows} != set(fixtures) | set(later):
        raise ValueError('Update family bindings for the current component contract')
    for row in rows:
        name = row['Family']
        card = f"<article><small>{escape(row['Decision'])}</small><h2>{escape(name)}</h2>"
        if name in states:
            card += '<details class="states"><summary>11-T15 states</summary><dl>'
            for state in states.pop(name):
                result, title, cue, proof = (escape(state[key]) for key in ('result', 'state', 'cue', 'evidence'))
                card += f'<div data-result="{result}"><dt>{title} / {result}</dt><dd>{cue}<small>{proof}</small></dd></div>'
            card += '</dl></details>'
        if name in later:
            cards.append(card + f'<p>Planned for {later[name]}</p></article>')
            continue
        module, component, suite, captures = fixtures[name]
        src, test = f'src/{module}.tsx', f'test/{suite}.spec.ts'
        code = (web / src).read_text(encoding='utf8')
        signature = re.search(r'function ' + component + r'\(([^:)]*)', code)
        if not signature or not (web / test).is_file():
            raise ValueError(f'Check {name} source or suite')
        props = signature[1].strip().strip('{} ') or 'No external props'
        card += f'<a href="../../apps/web/{src}">{module}.{component}</a> &middot; <a href="../../apps/web/{test}">{suite}.spec.ts</a>'
        card += f'<p>{escape(examples[name])}</p><p><b>Check</b> &middot; {escape(row["Verification"])}</p>'
        card += f'<details><summary>Inputs and events</summary><code>{escape(props)}</code><p>{escape(row["Inputs"])} &rarr; {escape(row["Interaction and output"])}</p></details>'
        for shot in captures.split():
            path = f'gallery/{shot}.png'
            if not (folder / path).is_file():
                raise ValueError(path)
            label = escape(labels[shot])
            card += f'<figure><a href="{path}"><img loading="lazy" src="{path}" alt="{label}"></a><figcaption>{label}</figcaption></figure>'
            used.add(shot)
        cards.append(card + '</article>')
    if states:
        raise ValueError(f'Unindexed families: {list(states)}')
    if set(labels) != used:
        raise ValueError(f'Unindexed captures: {set(labels) - used}')
    return '\n'.join([header, *cards, footer, ''])


if __name__ == '__main__':
    html = render()
    path = folder / 'gallery.html'
    if sys.argv[1:] == ['--write']:
        path.write_text(html, encoding='utf8', newline='\n')
    if not path.exists() or html != path.read_text(encoding='utf8'):
        sys.exit('Run python -I tools/p10/gallery.py --write')
    print(f'Gallery: {len(fixtures)} fixtures, {len(later)} tracked dependencies, {len(labels)} examples')
