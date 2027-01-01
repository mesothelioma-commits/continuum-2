import {test} from 'node:test';
import assert from 'node:assert/strict';
import {moduleCatalog} from '@cn2/application';
import {lore} from '../src/roles/packs.ts';

const ids=['vehicles','powertrain','aftermarket','workshop','dynamics','electronics','imaging','car-culture','weapons'];
const refs=ids.map(id=>({pack:JSON.parse(moduleCatalog().packs.find(x=>x.id==='lore-'+id)!.source) as
    {id:string;loreNote:string;loreLimit:number;lore:{id:string;title:string;keys:string[];text:string}[]}}));
test('technical references are selectable, unique, bounded and passive',()=>{
    const entries=refs.flatMap(r=>r.pack.lore);
    assert.equal(entries.length,228);
    for(const field of ['id','text'] as const)assert.equal(new Set(entries.map(x=>x[field])).size,entries.length);
    for(const {pack} of refs){
        assert.ok(!('ops' in pack || 'actions' in pack || 'rules' in pack));
        assert.ok(pack.lore.length>=20);
        for(const e of pack.lore){
            assert.ok(e.text.length>=45);
            for(const key of e.keys){
                assert.ok(key.trim().length>=2);
                assert.ok(lore([{pack}],key,key).includes(e.text),e.id+' '+key);
            }
        }
    }
    assert.equal(lore(refs,'I can see the shelf. The camera is off.',''), '');
    assert.equal(lore(refs,'The hotdog vendor spoke softly.',''), '');
});
test('campaign text takes precedence and consumes the shared cap',()=>{
    const ref=refs[0]!.pack.lore[0]!;
    assert.equal(lore(refs,'VIN','VIN',1,1000,['A known vehicle.']),'');
    assert.equal(lore(refs,'VIN','VIN',6,1000,[ref.text]),'');
    const topic='VIN throttle body flywheel CAN bus GPU depth of field brake fade double clutching caliber tire slip car meet';
    const result=lore(refs,topic,'caliber',6,1000,['x'.repeat(260)]);
    assert.ok(result.length+261<=1000);
    assert.ok(result.includes('Caliber labels'));
    assert.equal(result.split('Use only relevant details.').length,2);
    const limited=lore(refs,topic,topic,6,5000,['a campaign reference']);
    assert.equal(limited.split('\n- ').length-1,5);
});
