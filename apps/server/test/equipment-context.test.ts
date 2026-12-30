import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sceneAt} from '@cn2/application';
import {op,setup} from './play.ts';

test('equipment readings describe existing units and distinguish possession, location and remote references',()=>{
    const e=setup({});
    try {
        e.run(op('gear.define',{id:'fieldkit',stats:[{id:'battery',max:100}]}));
        for(const [name,kind,ref] of [['Radio','carried','Robin Vale'],['Compass','place','Kitchen'],['Beacon','place','Gallery']] as const) {
            e.run(op('item.create',{name,holder:{kind,ref}}),op('gear.fit',{item:name,profile:'fieldkit'}));
        }
        const scene=sceneAt(e.p,{storyId:e.story,branchId:e.view().branch.id,seq:e.state().seq,attemptId:null,player:'What about the beacon?'});
        const gear=scene.sections.find(x=>x.id==='gear')!;
        assert.match(gear.title,/do not count again/);
        const readings=gear.lines.map(x=>x.text).join(' ');
        assert.match(readings,/Radio \(quantity 1, with Robin Vale\)/);
        assert.match(readings,/Compass \(quantity 1, in this location\)/);
        assert.match(readings,/Beacon \(availability here unconfirmed\)/);
        assert.doesNotMatch(readings,/Gallery/);
    } finally {e.store.close();}
});
