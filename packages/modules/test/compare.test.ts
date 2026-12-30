import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fingerprint } from './compare.ts';
import { readFileSync, readdirSync } from 'node:fs';
import { z } from 'zod';
import { CATALOG } from '../src/index.ts';
import { defineCatalog, resolve, plan, changeBundle, type ModuleDef } from '@cn2/core';

test('P15.1 only harness time and object insertion order are incidental', () => {
    const value = { at: 12, effects:['first','second'], member:{ id:'one', allowed:false }, elapsedMs:3 };
    const ref = fingerprint({ elapsedMs:1,value });
    assert.equal(fingerprint({ elapsedMs:99,value:{ ...value, member:{ allowed:false,id:'one' } } }),ref);
    for (const change of [{ at:13 },{ effects:['second','first'] },{ elapsedMs:4 },
        { member:{ id:'one',allowed:true } },{ member:{ id:'two', allowed:false } },{ more:null }]) {
        assert.notEqual(fingerprint({ value:{ ...value,...change } }),ref);
    }
    for (const bad of [undefined,Infinity,NaN,new Date()]) assert.throws(() => fingerprint({ value:bad }));
});


const index = (name: string) => JSON.parse(readFileSync(new URL('../../../tools/p15/'+name+'.json',import.meta.url),'utf8'));
const commands = index('commands') as Record<string,[string,boolean]>;
const packs = index('packs') as Array<{ id:string; version:string; sha256:string; commands:Record<string,number>; sections:Record<string,number> }>;
const latest = [...new Set(CATALOG.modules.map(m => m.id))].map(id => ({ id, version:CATALOG.versions(id).at(-1)! }));

test('P15.3 all 263 command permissions on the pinned and current catalogs', () => {
    assert.equal(Object.keys(commands).length,263);
    const issues: string[] = [];
    for (const [op,[target,allowed]] of Object.entries(commands)) {
        const [pin,kind] = target.split(':'), [id,version] = pin!.split('@');
        for (const v of new Set([version,CATALOG.versions(id!).at(-1)])) {
            const cmd = CATALOG.get(id!,v!)?.commands[kind!];
            if (!cmd || cmd.permissions.includes('viewer') || cmd.permissions.includes('model') !== allowed) issues.push(op+' '+target+' '+v);
        }
    }
    assert.deepEqual(issues,[]);
});

// Exercise the exact edition identity and command dependency projection without
// executing pack scripts or treating synthetic update data as migrated content.
for (const pack of packs) test('P15.3 pack lifecycle '+pack.id, () => {
    const { id,version,sha256 } = pack;
    const deps = Object.keys(pack.commands).map(op => commands[op]![0].split('@')[0]!);
    assert.equal(Object.values(pack.commands).reduce((a,b) => a+b,0),pack.sections['ops'] ?? 0);
    const module = 'pack-'+id;
    const def: ModuleDef = {
        id:module, version, summary:id, engine:'^1.0.0', requires:Object.fromEntries(deps.map(d => [d,'*'])),
        state:z.strictObject({ digest:z.string(),edition:z.number() }),initial:{ digest:sha256,edition:1 },
        commands:{},events:{},selectors:{},modelView:() => ({}),modelFields:[], examples:[]
    };
    const update = (Number(version.split('.')[0])+1)+'.0.0';
    const upgraded = { ...def, version:update, migration:{ summary:'edition', up:(s:any) => ({ ...s,edition:2 }),down:(s:any) => ({ ...s,edition:1 }) } };
    const cat = defineCatalog({ modules:[...CATALOG.modules,def,upgraded],base:CATALOG.base,legacy:CATALOG.legacy });
    const old = [...latest,{ id:module,version }], next = [...latest,{ id:module,version:update }];
    assert.ok(resolve(cat,old).ok);
    assert.equal(resolve(cat,[...old,...next.slice(-1)]).ok,false);
    for (const dep of new Set(deps)) assert.equal(resolve(cat,old.filter(x => x.id !== dep)).ok,false);
    const installed = changeBundle(cat,{},{},[],old);
    const changed = changeBundle(cat,installed.world,installed.dormant,old,next);
    assert.deepEqual(changed.world[module],{ digest:sha256,edition:2 });
    const back = changeBundle(cat,changed.world,changed.dormant,next,old);
    assert.deepEqual(back.world,installed.world);
    const off = changeBundle(cat,back.world,back.dormant,old,latest);
    assert.equal(off.world[module],undefined);
    assert.deepEqual(changeBundle(cat,off.world,off.dormant,latest,old).world,installed.world);
});

test('P15.3 denied command batches cannot change state on the current bundle', () => {
    const root = new URL('../../../parity/',import.meta.url);
    const world = changeBundle(CATALOG,{},{},[],latest).world;
    const before = structuredClone(world);
    const seen = new Set<string>();
    for (const name of readdirSync(root).filter(x => x.endsWith('.json'))) {
        const spec = JSON.parse(readFileSync(new URL(name,root),'utf8'));
        for (const sc of spec.scenarios) for (const step of sc.steps) {
            const op = step.legacy.op;
            if (!commands[op] || seen.has(op)) continue;
            const [target,allowed] = commands[op]!;
            for (const input of step.v2) {
                if (input.kind !== target.split(':')[1]) continue;
                for (const role of ['viewer','model'] as const) {
                    if (role === 'model' && allowed) continue;
                    const result = plan(CATALOG,latest,world,{ role,ops:[input],actorId:null,newId:() => assert.fail(op) });
                    if (!result.ok && result.errors[0]?.code === 'invalid') break;
                    assert.ok(!result.ok && result.errors[0]?.code === 'forbidden',op+' '+role);
                    if (role === 'model' || allowed) seen.add(op);
                }
                if (seen.has(op)) break;
            }
        }
    }
    assert.deepEqual(world,before);
    assert.deepEqual(Object.keys(commands).filter(x => !seen.has(x)),[]);
});

test('P15.2 ENG-305 cancelling a plan cannot make a premature model completion valid', () => {
    let n=0;
    const run = (world:Record<string,unknown>,ops:unknown,role:'owner'|'model') =>
        plan(CATALOG,latest,world,{ role,ops,actorId:null,newId:() => 'id'+(++n) });
    const add = { kind:'schedule.add',schema:1,payload:{ title:'Errand',at:'2026-01-01T11:00' } };
    const set = (status:string) => ({ kind:'schedule.update',schema:1,payload:{ event:'Errand',status } });
    const start = run(changeBundle(CATALOG,{},{},[],latest).world,[add],'owner');
    assert.ok(start.ok);
    for (const status of ['cancelled','pending']) {
        const changed = run(start.world,[set(status)],'owner');
        assert.ok(changed.ok);
        const before = structuredClone(changed.world);
        const early = run(changed.world,[set('done')],'model');
        assert.equal(early.ok,false);
        assert.deepEqual(changed.world,before);
    }
});
