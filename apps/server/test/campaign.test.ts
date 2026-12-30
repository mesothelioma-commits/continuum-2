import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { campaignRequest, campaignShelf, viewStory, attachPackage, createStory, exportStory, importStory, packageChecksum, studioIndex, stageScenario, readEdition, packageEdition, saveTemplate, listTemplates, readTemplate } from '@cn2/application';
import { lintScenario, rehearse, type Scenario, type StudioRequest, type Package } from '@cn2/contracts';
import { openStore, portsOf } from '@cn2/persistence';
import { fakeClock, testContext } from '@cn2/testkit';
import { FILE, id, ALEX, BLAIR } from './play.ts';

function fresh() {
    const file = FILE(), store = openStore(file), clock = fakeClock('2026-06-01T09:00:00.000Z');
    store.migrate(clock.now());
    for (const [who,name] of [[ALEX,'Alex'],[BLAIR,'Blair']] as const) store.accounts.create({ id: who, name, passwordHash: 'x', authEpoch: 1, disabled: false, createdAt: clock.now().toISOString() });
    const p = portsOf(store,{ next: id },clock), ctx = testContext(ALEX,clock);
    const stage = (input: StudioRequest) => stageScenario(ctx,p,input);
    const save = (input: StudioRequest) => {
        const plan = stage(input);
        assert.equal(plan.kind,'preview',JSON.stringify(plan));
        const approved = { ...input, approve: plan.approve };
        const r = stage(approved);
        assert.equal(r.kind,'saved');
        assert.deepEqual(stage(approved),r);
        return r.edition;
    };
    return { p,ctx,file,store,stage,save, other: testContext(BLAIR,clock) };
}

function author() {
    const e = fresh(), start = id(), hidden = id(), actor = id(), pin = { id: id(), version: 1 };
    const world = { title: 'Test harbour', calendar: { name: 'Test', firstYear: 1, week: 6, months: [33] },
        places: [{ id: start, name: 'Dock', hidden: false }, { id: hidden, name: 'PRIVATE-PLACE', hidden: true }],
        routes: [{ id: id(), from: start, to: hidden, minutes: 10, bothWays: true }],
        people: [{ id: actor, name: 'Guide', home: start, institution: 'Port' }, { id: id(), name: 'PRIVATE-RESIDENT', home: hidden, institution: '' }],
        rules: [{ id: id(), text: 'PRIVATE-RULE', shared: false }] };
    assert.equal(typeof saveTemplate(e.ctx,e.p,pin.id,{ base: 0, body: world }), 'object');
    const a = id(), b = id();
    const s: Scenario = {
        title: 'Late boat', rights: 'Original synthetic example', start, day: 1, vehicle: 'Launch', side: 'Carry mail', secret: 'PRIVATE-CAUSE',
        cast: [{ actor, role: 'Pilot', goal: 'Get home', hour: 9 }], modules: studioIndex(e.ctx,e.p).recommended,
        scenes: [
            { id: id(), title: 'First', objective: 'Search', ending: '', choices: [
                { label: 'Follow', target: a, consequence: 'Dock', completesSide: true, recoverVehicle: true },
                { label: 'Wait', target: b, consequence: 'Divert', completesSide: false, recoverVehicle: false },
            ] },
            { id: a, title: 'Found', objective: 'Return', ending: 'Safe', choices: [] },
            { id: b, title: 'Lost', objective: 'Seek', ending: 'Delayed', choices: [] },
        ], marks: [],
    };
    const input = { id: id(), base: 0, source: { kind: 'author' as const, pin, scenario: s } };
    return { ...e, s, world, input };
}

test('P12.2 distinct branches, optional side objective, vehicle, unreachable and cyclic choices', () => {
    const { s,world,store } = author();
    assert.deepEqual(lintScenario(s,world),[]);
    const first = rehearse(s,[0]), other = rehearse(s,[1]);
    assert.deepEqual([first.current.ending, first.side, first.recovered, first.effects],['Safe',true,true,['Dock']]);
    assert.deepEqual([other.current.ending, other.side, other.recovered],['Delayed',false,false]);
    assert.throws(() => rehearse(s,[0,0]));
    s.scenes[0]!.choices[0]!.target = s.scenes[0]!.id;
    assert.match(lintScenario(s,world).join(' '),/loops.*Unreachable/);
    store.close();
});

test('P12.3 broken dependency, stale preview, upgrade and rollback retain exact world and campaign versions', () => {
    const e = author(), { input,world,s,p,ctx } = e;
    const one = e.save(input), original = structuredClone(s);
    assert.equal(readEdition(e.other,p,input.id),null);
    assert.equal(stageScenario(e.other,p,input).kind,'refused');
    saveTemplate(ctx,p,one.pin.id,{ base: 1, body: { ...world, title: 'Later' } });
    input.base = 1;
    s.title = 'Proposed';
    const plan = e.stage(input); assert.equal(plan.kind,'preview');
    assert.equal(plan.world.title,world.title);
    s.title = 'Changed after review';
    assert.equal(e.stage({ ...input, approve: plan.approve }).kind,'refused');
    const modules = s.modules;
    s.modules = modules.filter(x => x.id !== 'clock');
    assert.match(JSON.stringify(e.stage(input)),/requires clock/);
    s.modules = [...modules,{ id: 'uninstalled', version: '1.0.0' }];
    assert.equal(e.stage(input).kind,'refused');
    assert.deepEqual(readEdition(ctx,p,input.id),one);
    s.modules = modules.map(x => x.id === 'gear' ? { ...x, version: '1.0.0' } : x);
    const two = e.save(input);
    assert.equal(two.version,2);
    assert.equal(e.stage(input).kind,'refused');
    const three = e.save({ ...input, base: 2, source: { ...input.source, scenario: original } });
    assert.deepEqual(three.scenario,one.scenario);
    assert.deepEqual(readEdition(ctx,p,input.id,2),two);
    e.store.close();
});

test('P12.4 Early-T24 clean import, privacy, checksum, atomic failure and no live play writes', () => {
    const e = author(), one = e.save(e.input);
    const bundle = packageEdition(e.ctx,e.p,one.id,1)!;
    assert.ok(bundle);
    assert.deepEqual(bundle.payload.world.routes,[]);
    assert.equal(packageEdition(e.other,e.p,one.id,1),null);
    assert.doesNotMatch(JSON.stringify(bundle),/PRIVATE-|accountId|receipt|password|session/);
    assert.deepEqual(packageEdition(e.ctx,e.p,one.id,1),bundle);
    const f = fresh(), input = { id: id(), base: 0, source: { kind: 'import' as const, bundle } };
    const forge = (change: (x: Package['payload']) => void, rehash = true) => {
        const x = structuredClone(input);
        change(x.source.bundle.payload);
        if (rehash) x.source.bundle.checksum = packageChecksum(f.p,x.source.bundle.payload);
        assert.equal(f.stage(x).kind,'refused');
    };
    forge(x => { x.scenario.title = 'Changed'; },false);
    forge(x => { x.scenario.secret = 'PRIVATE'; });
    forge(x => { x.scenario.modules = []; });
    forge(x => { Object.assign(x,{ script: 'no' }); });
    assert.deepEqual(listTemplates(f.ctx,f.p),[]);
    const db = new DatabaseSync(f.file);
    db.exec("CREATE TRIGGER reject_upgrade BEFORE INSERT ON campaign_editions BEGIN SELECT RAISE(ABORT, 'forced crash'); END");
    assert.throws(() => f.save(input),/forced crash/);
    assert.deepEqual(listTemplates(f.ctx,f.p),[]);
    db.exec('DROP TRIGGER reject_upgrade');
    const saved = f.save(input);
    assert.equal(listTemplates(f.ctx,f.p).length,1);
    assert.deepEqual(saved.scenario,bundle.payload.scenario);
    assert.deepEqual(readTemplate(f.ctx,f.p,saved.pin.id)?.body, bundle.payload.world);
    assert.equal(rehearse(saved.scenario,[1]).current.ending,'Delayed');
    input.base = 1;
    forge(x => { x.scenario.modules = x.scenario.modules.filter(m => m.id !== 'item'); });
    assert.deepEqual(readEdition(f.ctx,f.p,input.id),saved);
    assert.equal(listTemplates(f.ctx,f.p).length,1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM stories').get()!['n'],0);
    db.close(); e.store.close(); f.store.close();
});

test('P14.2 the pinned public package installs once in an empty library without private author data', () => {
    const e = author(), one = e.save(e.input);
    const story = createStory(e.ctx,e.p,{ title:'Quay',template:'blank',createKey:null });
    assert.equal(attachPackage(e.other,e.p,story.id,one),false);
    assert.ok(attachPackage(e.ctx,e.p,story.id,one));
    assert.ok(attachPackage(e.ctx,e.p,story.id,one));
    const archive = exportStory(e.ctx,e.p,story.id);
    assert.equal(archive.kind,'ok');
    assert.doesNotMatch(JSON.stringify(archive.file),/PRIVATE-/);
    const f = fresh(), key = id();
    const db = new DatabaseSync(f.file);
    db.exec("CREATE TRIGGER interrupt_pin BEFORE INSERT ON story_packages BEGIN SELECT RAISE(ABORT, 'stop'); END");
    assert.throws(() => importStory(f.ctx,f.p,archive.file,key),/stop/);
    assert.deepEqual(studioIndex(f.ctx,f.p).items,[]);
    assert.deepEqual(f.p.stories.listFor(ALEX),[]);
    db.exec('DROP TRIGGER interrupt_pin');
    const r = importStory(f.ctx,f.p,archive.file,key);
    assert.equal(r.kind,'ok');
    assert.equal(importStory(f.ctx,f.p,archive.file,key).kind,'ok');
    const pin = f.p.archive.packageOf(r.receipt.story.id,ALEX)!;
    assert.notEqual(pin.id,one.id);
    assert.equal(studioIndex(f.ctx,f.p).items.length,1);
    assert.deepEqual(packageEdition(f.ctx,f.p,pin.id,pin.version),archive.file.story.dependencies!.campaign);
    db.close(); e.store.close(); f.store.close();
});

test('approved scenario@1 can start a limited story without leaking hidden world details',()=>{
    const e=author();
    try {
        const x=e.save(e.input);
        const b=campaignShelf(e.ctx,e.p)[0]!;
        assert.equal(b.legacy,true);
        assert.ok(!JSON.stringify(b).includes('PRIVATE-'));
        const r=campaignRequest(e.ctx,e.p,{action:'launch',setup:{id:x.id,version:x.version,legacy:true,player:b.cast[0]!.id,title:'Boat',key:id()}});
        assert.ok(r.story,r.error);
        assert.equal(viewStory(e.ctx,e.p,r.story)!.scene?.you.name,'Guide');
    } finally {e.store.close();}
});
