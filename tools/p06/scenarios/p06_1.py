# P06.1 parity scenarios: geography, spatial, inventory, clothing. Run: python -I tools/p06/scenarios/p06_1.py
# then node tools/p06/legacy-record.mjs <reference checkout> --write, and review both diffs.
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from lib import *  # noqa: E402,F403

P, D, M = ['places'], ['doors'], ['map']
geo = [
    {'name': 'places inside places, with sorts, seats, reach and places not yet found', 'steps': [
        place('Bayside', kind='city'), place('Harbor View 804', 'Bayside', 'apartment'), place('Kitchen', 'Harbor View 804'), place('Bedroom', 'Harbor View 804'),
        place('Nightstand', 'Bedroom', 'furniture'), place('Harbor Gym', 'Bayside'),
        S({'op': 'place.add', 'name': 'kitchen'}, [V('place.create', {'name': 'kitchen'}, 2)], expect='refused', note='two places cannot share a name'),
        S({'op': 'place.set', 'place': 'Bedroom', 'detail': 'Blue walls', 'kind': 'room'}, [V('place.update', {'place': 'Bedroom', 'detail': 'Blue walls', 'sort': 'room'})], expect='ok', observe=P),
        S({'op': 'place.set', 'place': 'Harbor View 804', 'parent': 'Nightstand'}, [V('place.update', {'place': 'Harbor View 804', 'parent': 'Nightstand'})], expect='refused', note='a flat cannot go inside its own nightstand'),
        place('Bed', 'Bedroom', seats=3),
        S({'op': 'place.set', 'place': 'Bed', 'reach': ['Nightstand']}, [V('place.update', {'place': 'Bed', 'reach': ['Nightstand']})], expect='ok'),
        S({'op': 'place.set', 'place': 'Bed', 'seats': 60}, [V('place.update', {'place': 'Bed', 'seats': 60})], expect='refused'),
        S({'op': 'place.set', 'place': 'Bed', 'reach': ['Bed']}, [V('place.update', {'place': 'Bed', 'reach': ['Bed']})], expect='refused'),
        S({'op': 'place.set', 'place': 'Bed', 'seats': ''}, [V('place.update', {'place': 'Bed', 'seats': ''})], expect='ok'),
        place('Attic', 'Harbor View 804', discovered=False),
        S({'op': 'place.set', 'place': 'Kitchen', 'name': 'Galley', 'parent': 'Bayside'}, [V('place.update', {'place': 'Kitchen', 'name': 'Galley', 'parent': 'Bayside'})], expect='ok', observe=P),
        S({'op': 'place.set', 'place': 'Cellar', 'name': 'Basement'}, [V('place.update', {'place': 'Cellar', 'name': 'Basement'})], expect='refused'),
    ]},
    {'name': 'removing a place: nobody may be in it; what is in it moves up; its doors go', 'steps': [
        place('Flat', kind='apartment'), place('Hall', 'Flat'), place('Closet', 'Hall'), place('Shelf', 'Closet'), char('Robin', 'Hall'),
        item('Box', at='Closet'),
        door('Hall', 'Closet', expect='ok'),
        S({'op': 'place.remove', 'place': 'Hall'}, [V('place.remove', {'place': 'Hall'})], expect='refused', note='someone is still there'),
        move('Robin', 'Flat', expect='ok'),
        S({'op': 'place.remove', 'place': 'Closet'}, [V('place.remove', {'place': 'Closet'})], expect='ok', observe=['places', 'doors', 'items']),
        S({'op': 'place.remove', 'place': 'Hall'}, [V('place.remove', {'place': 'Hall'})], expect='ok', observe=P),
        S({'op': 'place.remove', 'place': 'Hall'}, [V('place.remove', {'place': 'Hall'})], expect='refused'),
    ]},
    {'name': 'doors: made by hand, opened, shut and locked by tracking, never rebuilt by it', 'steps': [
        place('Flat', kind='apartment'), place('Hall', 'Flat'), place('Bedroom', 'Flat'), place('Lounge', 'Flat'),
        door('Hall', 'Bedroom', expect='ok', observe=D),
        door('Hall', 'Bedroom', src='model', state='locked', expect='ok'),
        door('Hall', 'Lounge', src='model', state='open', expect='refused', note='tracking cannot add a door'),
        door('Hall', 'Lounge', kind='archway', expect='ok'),
        door('Lounge', 'Hall', state='closed', expect='refused', note='an archway has nothing to shut'),
        door('Hall', 'Bedroom', src='model', kind='window', expect='refused'),
        door('Hall', 'Bedroom', src='model', see='clear', expect='refused'),
        door('Hall', 'Bedroom', see='clear', sound='blocks', name='Bedroom door', state='closed', expect='ok', observe=D),
        door('Hall', 'Bedroom', state='ajar', expect='refused'),
        door('Hall', 'Bedroom', src='model', remove=True, expect='refused'),
        door('Hall', 'Hall', expect='refused'),
        door('Hall', 'Attic', expect='refused'),
        door('Lounge', 'Hall', remove=True, expect='ok', observe=D),
        door('Lounge', 'Hall', remove=True, expect='refused'),
    ]},
    {'name': 'the city map: districts, streets and traffic, by hand only', 'steps': [
        place('Old Town', kind='district'), place('Harbor', kind='district'),
        S({'op': 'map.set', 'districts': {'Old Town': [[0, 0], [10, 0], [10, 10]]}, 'streets': [{'name': 'High Street', 'path': [[0, 5], [10, 5]]}], 'traffic': 'light'},
          [V('place.map', {'districts': {'Old Town': [[0, 0], [10, 0], [10, 10]]}, 'streets': [{'name': 'High Street', 'path': [[0, 5], [10, 5]]}], 'traffic': 'light'})], expect='ok', observe=M),
        S({'op': 'map.set', 'traffic': 'gridlock'}, [V('place.map', {'traffic': 'gridlock'})], expect='refused'),
        S({'op': 'map.set', 'districts': {'Harbor': [[0, 0], [1, 1]]}}, [V('place.map', {'districts': {'Harbor': [[0, 0], [1, 1]]}})], expect='refused'),
        S({'op': 'map.set', 'districts': {'Nowhere': [[0, 0], [1, 1], [1, 0]]}}, [V('place.map', {'districts': {'Nowhere': [[0, 0], [1, 1], [1, 0]]}})], expect='refused'),
        S({'op': 'map.set', 'traffic': 'heavy'}, [V('place.map', {'traffic': 'heavy'})], src='model', expect='refused'),
        S({'op': 'map.set', 'streets': [{'path': [[1, 1], [2, 2]], 'kind': 'lane'}]}, [V('place.map', {'streets': [{'path': [[1, 1], [2, 2]], 'kind': 'lane'}]})], expect='ok',
          differs='v1 silently turned an unknown street kind into "street"; v2 refuses the unknown value (a field is never silently replaced)', v2expect='refused'),
        S({'op': 'map.set', 'districts': {'Harbor': [[0.123, 0], [5, 0], [5, 5]]}, 'streets': [{'path': [[1, 1], [2, 2]]}]}, [V('place.map', {'districts': {'Harbor': [[0.123, 0], [5, 0], [5, 5]]}, 'streets': [{'path': [[1, 1], [2, 2]]}]})], expect='ok', observe=M),
    ]},
]
family('geography', ['place.add', 'place.set', 'place.remove', 'door.set', 'map.set'], geo)

PE, SC = ['people'], ['scene']
def after_armchair(facing=False, lying=False):
    people = {'Kim': dict(place='Garden'), 'Lee': dict(place='Garden'),
              'Robin': dict(place='Lounge', pose='standing'),
              'Sam': dict(place='Lounge', pose='seated', seat='Sofa')}
    if facing:
        people['Sam'].update(facing='toward', distance='close', to='Robin')
    if lying:
        people['Lee'].update(pose='lying down', legs='tucked')
    return dict(differs='V2 drops a stationary pose when leaving the room.', v2expect='ok', v2seen={'people': people})


spatial = [
    {'name': 'the scene moves on and brings along whoever was there with the player; staff stay at their work', 'steps': [
        place('Town', kind='city'), place('Flat 4', 'Town', 'apartment'), place('Lounge', 'Flat 4', 'room'), place('Bedroom', 'Flat 4', 'room'), place('Ink Studio', 'Town', 'studio'),
        char('Sam', 'Lounge', player=True), char('Robin', 'Lounge'), char('Jo', 'Ink Studio'),
        scene(location='Lounge', expect='ok', observe=SC),
        scene(location='Bedroom', summary='Getting ready to go out', expect='ok', observe=PE + SC),
        move('Sam', 'Ink Studio', expect='ok'), move('Robin', 'Ink Studio', expect='ok'),
        scene(location='Ink Studio', expect='ok', observe=PE),
        scene(location='Lounge', expect='ok', observe=PE + SC, note='Jo works at the studio and stays',
              differs='V2 clears a summary on a change of place.', v2expect='ok', v2seen={'scene': {'place': 'Lounge', 'summary': ''}}),
        scene(summary='Back home', expect='ok', observe=SC),
        scene(location='', expect='ok', observe=SC,
              differs='V2 clears a summary on a change of place.', v2expect='ok', v2seen={'scene': {'place': None, 'summary': ''}}),
        scene(location='Bedroom', src='campaign', carry=False, expect='ok', observe=PE + SC,
              differs='V2 clears a summary on a change of place.', v2expect='ok', v2seen={'scene': {'place': 'Bedroom', 'summary': ''}}),
        scene(summary=['a', 'list'], expect='refused', note='a summary is text'),
        scene(location='Nowhere Land', expect='ok', differs='v1 made up a place for an unknown name (and moved everyone into it); v2 refuses it: create the place first, in the same batch', v2expect='refused'),
    ]},
    {'name': 'the player finds hidden places by going there', 'steps': [
        place('Old House', kind='house', discovered=False), place('Cellar', 'Old House', discovered=False), place('Street'),
        char('Sam', 'Street', player=True), char('Robin', 'Street'),
        move('Robin', 'Cellar', expect='ok', observe=P),
        move('Sam', 'Cellar', expect='ok', observe=P),
    ]},
    {'name': 'poses, seats and positions relative to others', 'steps': [
        place('Lounge'), place('Sofa', 'Lounge', seats=2), place('Coffee table', 'Lounge'), place('Armchair', 'Lounge', seats=1), place('Garden'),
        char('Robin', 'Lounge'), char('Sam', 'Lounge'), char('Kim', 'Lounge'), char('Lee', 'Garden'),
        pos('Robin', seat='Sofa', expect='ok'),
        pos('Sam', src='model', seat='Sofa', to='Robin', facing='toward', distance='close', expect='ok', observe=PE),
        pos('Kim', seat='Sofa', expect='refused', note='the sofa seats two'),
        pos('Kim', pose='floating', expect='refused'),
        pos('Kim', to='Lee', expect='refused'),
        pos('Kim', to='Kim', expect='refused'),
        pos('Robin', pose='standing', expect='ok', observe=PE, ask=[{'q': 'seats', 'place': 'Sofa'}]),
        pos('Kim', pose='kneeling', seat='Armchair', expect='refused'),
        pos('Kim', seat='Armchair', legs='crossed', expect='ok', observe=PE, ask=[{'q': 'seats', 'place': 'Armchair'}, {'q': 'seats', 'place': 'Coffee table'}]),
        move('Kim', 'Garden', expect='ok', observe=PE, **after_armchair(facing=True)),
        pos('Sam', to='', expect='ok', observe=PE, **after_armchair()),
        pos('Lee', seat='Sofa', expect='refused'),
        pos('Lee', pose='lying down', legs='tucked', expect='ok', observe=PE, **after_armchair(lying=True)),
        pos('Lee', pose='', legs='', expect='ok', observe=PE, **after_armchair()),
    ]},
    {'name': 'reach, sight, hearing and the way through doors', 'steps': [
        place('Bayside', kind='city'), place('Harbor View 804', 'Bayside', 'apartment'), place('Kitchen', 'Harbor View 804'), place('Bedroom', 'Harbor View 804'),
        place('Nightstand', 'Bedroom', 'furniture'), place('Harbor Gym', 'Bayside'),
        scene(location='Kitchen', expect='ok'), char('Sam', 'Kitchen', player=True), char('Robin', 'Bedroom'), char('Jordan', 'Harbor Gym'),
        item('Phone', at='Nightstand'), item('Bag', carriedBy='Robin'), item('Keys', **{'in': 'Bag'}), item('Mug', at='Kitchen',
            ask=[{'q': 'reach', 'who': 'Robin', 'item': 'Phone'}, {'q': 'reach', 'who': 'Robin', 'item': 'Keys'}, {'q': 'reach', 'who': 'Sam', 'item': 'Mug'}, {'q': 'reach', 'who': 'Sam', 'item': 'Phone'},
                 {'q': 'reach', 'who': 'Jordan', 'item': 'Phone'}, {'q': 'see', 'who': 'Sam', 'target': 'Robin'}, {'q': 'see', 'who': 'Sam', 'target': 'Keys'}, {'q': 'see', 'who': 'Robin', 'target': 'Phone'},
                 {'q': 'hear', 'who': 'Sam', 'other': 'Robin'}, {'q': 'hear', 'who': 'Sam', 'other': 'Jordan'}, {'q': 'go', 'who': 'Sam', 'to': 'Bedroom'}, {'q': 'go', 'who': 'Jordan', 'to': 'Kitchen'}, {'q': 'hands', 'who': 'Robin'}]),
        door('Kitchen', 'Bedroom', expect='ok', ask=[{'q': 'see', 'who': 'Sam', 'target': 'Robin'}, {'q': 'hear', 'who': 'Sam', 'other': 'Robin'}, {'q': 'go', 'who': 'Sam', 'to': 'Bedroom'}]),
        door('Kitchen', 'Bedroom', state='locked', expect='ok', ask=[{'q': 'go', 'who': 'Sam', 'to': 'Bedroom'}, {'q': 'go', 'who': 'Robin', 'to': 'Kitchen'}]),
        move('Robin', 'Kitchen', src='model', expect='ok', differs='v1 held this for Review in the tracker (src/extract.js spaceBlock: a locked door), not in the engine; v2 refuses it with the same reason', v2expect='refused'),
        move('Robin', 'Bedroom', expect='ok', note='back in the bedroom, where v2 kept Robin, so both worlds agree again'),
        door('Kitchen', 'Bedroom', state='open', expect='ok', ask=[{'q': 'see', 'who': 'Sam', 'target': 'Robin'}, {'q': 'hear', 'who': 'Sam', 'other': 'Robin'}, {'q': 'go', 'who': 'Sam', 'to': 'Bedroom'}]),
        door('Kitchen', 'Bedroom', state='closed', see='clear', sound='blocks', expect='ok', ask=[{'q': 'see', 'who': 'Sam', 'target': 'Robin'}, {'q': 'hear', 'who': 'Sam', 'other': 'Robin'}]),
        door('Kitchen', 'Bedroom', kind='window', expect='ok', ask=[{'q': 'go', 'who': 'Sam', 'to': 'Bedroom'}]),
        imove('Bag', carriedBy='Robin', hands=2, expect='ok', ask=[{'q': 'hands', 'who': 'Robin'}]),
        iset('Bag', open=True, expect='ok', ask=[{'q': 'see', 'who': 'Robin', 'target': 'Keys'}]),
    ]},
    {'name': 'seated: only what is within arm\'s reach', 'steps': [
        place('Lounge'), place('Sofa', 'Lounge', seats=3), place('Coffee table', 'Lounge'), place('Shelf', 'Lounge'),
        S({'op': 'place.set', 'place': 'Sofa', 'reach': ['Coffee table']}, [V('place.update', {'place': 'Sofa', 'reach': ['Coffee table']})], expect='ok'),
        char('Robin', 'Lounge'), pos('Robin', seat='Sofa', expect='ok'), item('Remote', at='Coffee table'), item('Book', at='Shelf',
            ask=[{'q': 'reach', 'who': 'Robin', 'item': 'Remote'}, {'q': 'reach', 'who': 'Robin', 'item': 'Book'}, {'q': 'go', 'who': 'Robin', 'to': 'Shelf'}]),
        imove('Remote', src='model', carriedBy='Robin', expect='ok', observe=['items']),
        imove('Book', src='model', carriedBy='Robin', expect='ok', differs='v1 held this for Review in the tracker (src/extract.js spaceBlock: beyond the seat\'s reach), not in the engine; v2 refuses it with the same reason and plan', v2expect='refused'),
    ]},
]
family('spatial', ['scene.set', 'pos.set'], spatial)

I = ['items']
boxes = [item('Box 1', at='Kitchen')] + [item(f'Box {n}', **{'in': f'Box {n - 1}'}) for n in range(2, 10)] + [item('Box 10', expect='refused', **{'in': 'Box 9'})]
inventory = [
    {'name': 'held, put in and on things, in hand and put away', 'steps': [
        place('Kitchen'), char('Robin', 'Kitchen'), char('Sam', 'Kitchen'),
        item('Mug', carriedBy='Robin', owner='Robin'), item('Tray', at='Kitchen'), item('Bag', carriedBy='Sam', capacity=2),
        imove('Mug', on='Tray', expect='ok'),
        imove('Tray', expect='refused', **{'in': 'Mug'}),
        imove('Tray', expect='refused', on='Tray'),
        item('Coins', qty=3, expect='refused', **{'in': 'Bag'}),
        item('Coins', qty=2, **{'in': 'Bag'}),
        item('Key', expect='refused', **{'in': 'Bag'}),
        iset('Bag', capacity=1, expect='refused'),
        iset('Bag', capacity='', expect='ok'),
        item('Key', **{'in': 'Bag'}),
        imove('Mug', carriedBy='Sam', hands=1, expect='ok'),
        imove('Tray', carriedBy='Sam', hands=2, expect='refused'),
        imove('Tray', carriedBy='Sam', hands=1, expect='ok', ask=[{'q': 'hands', 'who': 'Sam'}]),
        imove('Mug', at='Kitchen', hands=1, expect='refused'),
        imove('Key', carriedBy='Robin', hands=0, expect='ok'),
        imove('Mug', nowhere=True, expect='ok'),
        imove('Mug', expect='refused'),
        imove('Spoon', carriedBy='Robin', expect='refused', observe=I, ask=[{'q': 'hands', 'who': 'Sam'}]),
    ]},
    {'name': 'at most eight things inside one another', 'steps': [place('Kitchen'), *boxes]},
    {'name': 'changed, lent and returned', 'steps': [
        place('Hall'), char('Robin', 'Hall'), char('Sam', 'Hall'), item('Umbrella', carriedBy='Robin', owner='Robin'), item('Scarf', at='Hall'),
        iset('Umbrella', condition='torn', kind='accessory', detail='Black', expect='ok'),
        iset('Umbrella', name='Black umbrella', expect='ok'),
        iset('Black umbrella', qty=-1, expect='refused'),
        iset('Black umbrella', unit='pieces', expect='ok'),
        iset('Black umbrella', unit='', expect='ok'),
        iset('Black umbrella', open=True, expect='ok', observe=I),
        S({'op': 'item.lend', 'item': 'Black umbrella', 'to': 'Sam'}, [V('item.lend', {'item': 'Black umbrella', 'to': 'Sam'})], expect='ok', observe=I),
        S({'op': 'item.lend', 'item': 'Scarf', 'to': 'Sam'}, [V('item.lend', {'item': 'Scarf', 'to': 'Sam'})], expect='refused', note='nobody owns it'),
        S({'op': 'item.lend', 'item': 'Black umbrella', 'to': 'Robin'}, [V('item.lend', {'item': 'Black umbrella', 'to': 'Robin'})], expect='refused'),
        S({'op': 'item.lend', 'item': 'Scarf', 'to': 'Sam', 'by': 'Robin'}, [V('item.lend', {'item': 'Scarf', 'to': 'Sam', 'by': 'Robin'})], expect='ok'),
        S({'op': 'item.return', 'item': 'Black umbrella'}, [V('item.return', {'item': 'Black umbrella'})], expect='ok'),
        S({'op': 'item.return', 'item': 'Black umbrella'}, [V('item.return', {'item': 'Black umbrella'})], expect='refused'),
        S({'op': 'item.return', 'item': 'Scarf', 'at': 'Hall'}, [V('item.return', {'item': 'Scarf', 'at': 'Hall'})], expect='ok', observe=I),
        S({'op': 'item.lend', 'item': 'Black umbrella', 'to': 'Sam', 'until': '2026-01-01T08:00:00'}, [V('item.lend', {'item': 'Black umbrella', 'to': 'Sam', 'until': 0})], expect='refused', note='due back before now'),
        S({'op': 'item.lend', 'item': 'Black umbrella', 'to': 'Sam', 'until': '2026-01-01T10:00:00'}, [V('item.lend', {'item': 'Black umbrella', 'to': 'Sam', 'until': 60})], expect='ok'),
        imove('Black umbrella', carriedBy='Robin', expect='ok', observe=I, note='back with the lender: no longer lent'),
        S({'op': 'item.lend', 'item': 'Black umbrella', 'to': 'Sam'}, [V('item.lend', {'item': 'Black umbrella', 'to': 'Sam'})], expect='ok'),
        iset('Black umbrella', owner='Sam', expect='ok', observe=I, note='given away: no longer lent'),
        iset('Black umbrella', v2={'owner': ''}, owner=None, expect='ok', observe=I),
    ]},
    {'name': 'stacks split, merge and go; what was in a thing stays', 'steps': [
        place('Kitchen'), char('Robin', 'Kitchen'),
        item('Beer', at='Kitchen', owner='Robin', qty=6, unit='bottles'), item('Cooler', at='Kitchen', capacity=4), item('Wine', at='Kitchen', owner='Robin'), item('Beers', at='Kitchen', qty=2, unit='bottles'),
        S({'op': 'item.split', 'item': 'Beer', 'qty': 2, 'name': 'Two beers', 'carriedBy': 'Robin'}, [V('item.split', {'item': 'Beer', 'qty': 2, 'name': 'Two beers', 'to': {'kind': 'carried', 'ref': 'Robin'}})], expect='ok', observe=I),
        S({'op': 'item.split', 'item': 'Beer', 'qty': 4, 'carriedBy': 'Robin'}, [V('item.split', {'item': 'Beer', 'qty': 4, 'to': {'kind': 'carried', 'ref': 'Robin'}})], expect='refused', note='a split leaves some behind'),
        S({'op': 'item.split', 'item': 'Beer', 'qty': 1.5, 'carriedBy': 'Robin'}, [V('item.split', {'item': 'Beer', 'qty': 1.5, 'to': {'kind': 'carried', 'ref': 'Robin'}})], expect='refused'),
        S({'op': 'item.split', 'item': 'Beer', 'qty': 1}, [V('item.split', {'item': 'Beer', 'qty': 1})], expect='refused', note='say where the part goes'),
        S({'op': 'item.split', 'item': 'Beer', 'qty': 3, 'name': 'Cold beer', 'in': 'Cooler'}, [V('item.split', {'item': 'Beer', 'qty': 3, 'name': 'Cold beer', 'to': {'kind': 'in', 'ref': 'Cooler'}})], expect='ok'),
        item('Ice', qty=2, expect='refused', note='the cooler holds four', **{'in': 'Cooler'}),
        S({'op': 'item.merge', 'item': 'Two beers', 'into': 'Beer'}, [V('item.merge', {'item': 'Two beers', 'into': 'Beer'})], expect='ok', observe=I),
        S({'op': 'item.merge', 'item': 'Cold beer', 'into': 'Beer'}, [V('item.merge', {'item': 'Cold beer', 'into': 'Beer'})], expect='refused', note='cold beer is not beer by name'),
        S({'op': 'item.merge', 'item': 'Wine', 'into': 'Beer'}, [V('item.merge', {'item': 'Wine', 'into': 'Beer'})], expect='refused'),
        S({'op': 'item.merge', 'item': 'Beers', 'into': 'Beer'}, [V('item.merge', {'item': 'Beers', 'into': 'Beer'})], expect='refused', note='nobody owns the other stack'),
        S({'op': 'item.merge', 'item': 'Beer', 'into': 'Beer'}, [V('item.merge', {'item': 'Beer', 'into': 'Beer'})], expect='refused'),
        iset('Beers', owner='Robin', unit='cans', expect='ok'),
        S({'op': 'item.merge', 'item': 'Beers', 'into': 'Beer'}, [V('item.merge', {'item': 'Beers', 'into': 'Beer'})], expect='refused', note='cans and bottles are not added up'),
        S({'op': 'item.remove', 'item': 'Cooler'}, [V('item.remove', {'item': 'Cooler'})], expect='ok', observe=I),
        item('Jacket', wornBy='Robin'), item('Phone', **{'in': 'Jacket'}),
        S({'op': 'item.remove', 'item': 'Jacket'}, [V('item.remove', {'item': 'Jacket'})], expect='ok', observe=I, note='a worn jacket\'s pockets go to the wearer\'s hands'),
        item('Crate', at='Kitchen', capacity=2), item('Marble', **{'in': 'Crate'}), item('Tin', **{'in': 'Crate'}), item('Pouch', on='Tin'), item('Token', on='Tin'),
        S({'op': 'item.remove', 'item': 'Tin'}, [V('item.remove', {'item': 'Tin'})], expect='refused', note='what sat on it would not fit the crate'),
        S({'op': 'item.remove', 'item': 'Nothing'}, [V('item.remove', {'item': 'Nothing'})], expect='refused'),
    ]},
    {'name': 'tracking: no copies of what the story has, no guessing between two', 'steps': [
        place('Lounge'), char('Robin', 'Lounge'), item('Towel', at='Lounge'),
        item('Towel', src='model', at='Lounge', expect='ok', differs='v1 moved the towel the story has instead of adding a copy; v2 refuses with that towel as the candidate, so the tracker moves it', v2expect='refused', observe=I),
        item('Mug', src='model', carriedBy='Robin'),
        item('Towel', at='Lounge'),
        imove('Towel', carriedBy='Robin', expect='refused', note='two towels: neither is guessed'),
        imove('Mug', src='model', carriedBy='Robin', hands=1, expect='ok', observe=I),
    ]},
]
family('inventory', ['item.add', 'item.move', 'item.set', 'item.lend', 'item.return', 'item.split', 'item.merge', 'item.remove'], inventory)

DR = ['dress']
def wear(item_, v2=None, src='user', **kw):
    ex = split(kw)
    v = dict(kw) if v2 is None else v2
    return S({'op': 'wear.set', 'item': item_, **kw}, [V('clothing.wear', {'item': item_, **v})], src=src, **ex)
def off(who, src='user', **kw):
    ex = split(kw)
    return S({'op': 'wear.off', 'who': who, **kw}, [V('clothing.strip', {'who': who, **kw})], src=src, **ex)
def outfit(name, v2kind, src='user', v2=None, **kw):
    ex = split(kw)
    return S({'op': name, **kw}, [V(v2kind, dict(kw) if v2 is None else v2)], src=src, **ex)
clothes = [
    {'name': 'layers: the most covering one wins; open fronts and sheer fabric show', 'steps': [
        place('Flat', kind='apartment'), place('Bedroom', 'Flat'), place('Laundry', 'Flat'), char('Robin', 'Bedroom'),
        item('Lace bra', wornBy='Robin', observe=DR), item('Jeans', wornBy='Robin'), item('White shirt', wornBy='Robin', observe=DR),
        wear('White shirt', open=True, expect='ok', observe=DR),
        wear('White shirt', sheer=True, expect='ok', observe=DR),
        wear('Jeans', covers=['legs'], expect='ok', observe=DR),
        wear('Jeans', covers=['tail'], expect='refused'),
        wear('Jeans', v2={'covers': ''}, covers=None, expect='ok', observe=DR + ['items']),
        imove('White shirt', at='Bedroom', expect='ok'), imove('Lace bra', at='Bedroom', expect='ok'),
        imove('Jeans', at='Bedroom', expect='ok', observe=DR, note='the last thing off: known to be naked'),
        clock(180), S({'op': 'clock.advance', 'minutes': 120}, [V('clock.advance', {'minutes': 120})], expect='ok', observe=DR, note='after four hours, unknown again'),
        item('Socks', wornBy='Robin', observe=DR),
        imove('Socks', at='Laundry', expect='ok', observe=DR, note='put away in another room: says nothing about what Robin has on'),
    ]},
    {'name': 'into the shower: everything off but what is kept', 'steps': [
        place('Bathroom'), char('Robin', 'Bathroom'), item('Robe', wornBy='Robin'), item('Gold earrings', wornBy='Robin'), item('Slippers', wornBy='Robin'),
        off('Robin', src='model', keep=['earrings'], expect='ok', observe=I + DR),
        off('Robin', expect='ok', observe=I + DR),
        off('Nobody', expect='refused'),
        item('Towel', wornBy='Robin', observe=DR),
    ]},
    {'name': 'a model dressing someone takes off what each piece replaces; a hand edit layers freely', 'steps': [
        place('Bedroom'), char('Robin', 'Bedroom'), item('Blue shirt', wornBy='Robin'), item('Red shirt', at='Bedroom'), item('Towel', wornBy='Robin'),
        imove('Red shirt', wornBy='Robin', expect='ok', observe=I),
        imove('Blue shirt', at='Bedroom', expect='ok'),
        imove('Blue shirt', src='model', wornBy='Robin', expect='ok', observe=I + DR),
    ]},
    {'name': 'outfit picks: chosen by the outfit writer or by hand, shown by the story', 'steps': [
        place('Flat', kind='apartment'), place('Bedroom', 'Flat'), place('Wardrobe', 'Bedroom'), char('Kim', 'Bedroom'),
        item('Black dress', at='Wardrobe', owner='Kim', kind='clothing'),
        outfit('outfit.config', 'clothing.config', on=True, expect='ok'),
        outfit('outfit.config', 'clothing.config', src='model', auto=True, expect='refused'),
        outfit('outfit.prefer', 'clothing.prefer', who='Kim', home='lingerie', expect='ok', observe=['prefs']),
        outfit('outfit.prefer', 'clothing.prefer', who='Kim', home=[], expect='refused'),
        outfit('outfit.prefer', 'clothing.prefer', src='model', who='Kim', home=['silk'], expect='refused'),
        outfit('outfit.prefer', 'clothing.prefer', who='Kim', home=['silk, satin'], note='a list, or words with commas', expect='ok', observe=['prefs']),
        outfit('outfit.pick', 'clothing.pick', who='Kim', wear=[{'name': 'Grey cardigan'}, {'item': 'Black dress'}], expect='ok', observe=I + ['outfits']),
        outfit('outfit.pick', 'clothing.pick', who='Kim', wear=[{'name': 'Jeans'}], expect='refused', note='Kim has clothes on'),
        outfit('outfit.pick', 'clothing.pick', who='Kim', wear=[], replace=True, expect='refused'),
        outfit('outfit.pick', 'clothing.pick', src='model', who='Kim', wear=[{'name': 'Jeans'}], replace=True, expect='refused'),
        outfit('outfit.shown', 'clothing.shown', src='model', item='Black dress', expect='ok', observe=I),
        wear('Grey cardigan', open=True, expect='ok', observe=I, note='the story said how it is worn: no longer only a pick'),
        outfit('outfit.pick', 'clothing.pick', who='Kim', wear=[{'name': 'Pyjamas'}], replace=True, expect='ok', observe=I),
        outfit('outfit.tried', 'clothing.tried', who='Kim', expect='ok', observe=['outfits']),
        outfit('outfit.tried', 'clothing.tried', who='Nobody', expect='refused'),
        outfit('outfit.pick', 'clothing.pick', who='Kim', naked=True, replace=True, expect='ok', observe=I + DR),
        outfit('outfit.pick', 'clothing.pick', who='Kim', wear=[{'name': 'Tank top'}, {'name': 'Shorts'}], replace=True, expect='ok'),
        imove('Black dress', src='model', wornBy='Kim', expect='ok', observe=I + DR, note='a dress the story puts on replaces the picks it covers'),
        outfit('outfit.shown', 'clothing.shown', item='Lost sock', expect='refused'),
    ]},
]
family('clothing', ['wear.set', 'wear.off', 'outfit.prefer', 'outfit.config', 'outfit.pick', 'outfit.tried', 'outfit.shown'], clothes)
print('ok')
