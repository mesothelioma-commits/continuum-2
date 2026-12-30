import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { cleanPicture, configured, digest, pcm, type ImageAdapter } from '../src/optional.ts';
import { mediaService } from '../src/asset-routes.ts';
import { checkFile, canonical, createWorld, setWorld, exportStory, importStory, changeStory, deleteStory, pictureFor, pictureScene } from '@cn2/application';
import { buildApp } from '../src/app.ts';
import { hashPassword } from '../src/auth.ts';
import { ALEX, BLAIR, id, setup } from './play.ts';

function pixel(shade = 0) {
    const chunk = (kind: string, data: Buffer) => {
        const part = Buffer.alloc(data.length+12);
        part.writeUInt32BE(data.length); part.write(kind,4); data.copy(part,8);
        part.writeUInt32BE(crc32(part.subarray(4,part.length-4)),part.length-4);
        return part;
    };
    const head = Buffer.alloc(13); head.writeUInt32BE(1); head.writeUInt32BE(1,4); head[8]=8; head[9]=6;
    return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),chunk('tEXt',Buffer.from('private metadata')),
        chunk('IDAT',deflateSync(Buffer.from([0,shade,0,0,255]))),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
const cycle = () => new Promise<void>(resolve => setImmediate(resolve));
const request = (head: string) => ({ id: id(), caption: 'Draw the table.', head, consent: true as const });
const bridge = (start: ImageAdapter['start']): ImageAdapter => ({ name: 'Synthetic', identity: 'fake', start, check: async () => ({ png: pixel() }) });

test('P13.3 private library checks consent, rejects corrupt bytes, strips metadata and repairs only a matching picture', async () => {
    const e = setup({}), { p,story,ctx } = e, api = mediaService(p,{});
    const input = { ...request(e.view().head), png: pixel() };
    assert.equal(api.create(ctx(BLAIR),story,input),null);
    assert.equal(api.create(ctx(),story,{ ...input,consent: false as true }),null);
    assert.throws(() => cleanPicture(pixel().slice(0,-8)));
    const saved = api.create(ctx(),story,input)!;
    assert.deepEqual(api.create(ctx(),story,input),saved);
    assert.equal(pictureFor(ctx(BLAIR),p,story,saved.id),null);
    const bytes = p.assets.bytes(story,saved.hash!)!;
    assert.ok(!Buffer.from(bytes,'base64').includes('private metadata'));
    assert.equal(api.act(ctx(),story,saved.id,{ action: 'unlink' })?.status,'missing');
    assert.equal(p.assets.bytes(story,saved.hash!),null);
    assert.equal(api.act(ctx(),story,saved.id,{ action: 'repair',png:pixel(1) }),null);
    assert.equal(api.act(ctx(),story,saved.id,{ action: 'repair',png:pixel() })?.caption,input.caption);
    assert.equal(p.assets.bytes(story,saved.hash!),bytes);
    await api.close(); e.store.close();
});

test('P13.3 Early-T15 9.8B timeout and restart reconcile one accepted job without a second submission or charge', async () => {
    const e = setup({}), { p,story,ctx } = e;
    let calls = 0, checks = 0;
    const input = request(e.view().head);
    const image = bridge(async (key,prompt) => {
        calls++; assert.equal(key,input.id); assert.equal(prompt,[pictureScene(ctx(),p,story)!.scene,input.caption].filter(Boolean).join('\n'));
        throw new Error('Timeout after acceptance');
    });
    image.check = async key => { checks++; assert.equal(key,input.id); return { png: pixel() }; };
    const api = mediaService(p,{ image });
    p.models.setLimits([{ id: 'test',scope: 'all',lane:'all',calls:1,costMicros:null }]);
    assert.equal(api.create(ctx(),story,input)?.status,'running');
    await cycle();
    assert.equal(api.create(ctx(),story,input)?.status,'unknown');
    assert.equal(api.create(ctx(),story,request(input.head)),null);
    p.assets.save({ ...p.assets.get(input.id)!,status:'running' });
    p.assets.recover();
    assert.equal(p.assets.get(input.id)?.status,'unknown');
    assert.equal(api.act(ctx(),story,input.id,{ action:'check' })?.status,'running');
    await cycle();
    assert.equal(p.assets.get(input.id)?.status,'ready');
    assert.deepEqual([calls,checks],[1,1]);
    await api.close(); e.store.close();
});

test('P13.3 cancelled and revoked work never keeps late bytes, paused jobs stay local', async () => {
    const e = setup({}), { p,story,ctx } = e;
    let release!: () => void;
    const image = bridge(async () => { await new Promise<void>(r => { release = r; }); return { png:pixel() }; });
    const api = mediaService(p,{ image });
    const input = request(e.view().head);
    p.models.setPaused('all'); assert.equal(api.create(ctx(),story,input),null); p.models.setPaused('off');
    api.create(ctx(),story,input);
    api.act(ctx(),story,input.id,{ action:'cancel' });
    release(); await cycle();
    assert.equal(p.assets.get(input.id)?.status,'cancelled');
    const other = request(input.head);
    api.create(ctx(),story,other);
    assert.equal(p.accounts.change(BLAIR,{ admin:true }),'ok');
    assert.equal(p.accounts.change(ALEX,{ disabled:true }),'ok');
    assert.ok(p.accounts.byId(ALEX)?.disabled);
    release(); await cycle();
    assert.equal(p.assets.get(other.id)?.status,'cancelled');
    assert.equal(p.assets.bytes(story,cleanPicture(pixel()).hash),null);
    await api.close(); e.store.close();
});

test('P13.3 injected ComfyUI workflow, provider bridge and local voice stay scoped to configured destinations', async () => {
    const e = setup({}), file = e.file + '.settings', key = id(), remote = id(), ctrl = new AbortController();
    assert.deepEqual(configured(undefined),{});
    writeFileSync(file,JSON.stringify({ voice:'https://example.invalid' }));
    assert.throws(() => configured(file));
    writeFileSync(file,JSON.stringify({ image:{ kind:'comfy',url:'http://127.0.0.1:8188',workflow:{ text:'$PROMPT',seed:'$SEED' } } }));
    const urls: string[] = [];
    const fake = configured(file,async (url,opts) => {
        urls.push(String(url)); assert.equal(opts!.redirect,'error');
        if (String(url).endsWith('/prompt')) {
            assert.deepEqual(JSON.parse(String(opts!.body)),{ client_id:key,prompt:{ text:'Synthetic',seed:7 } });
            return Response.json({ prompt_id:remote });
        }
        if (String(url).includes('/history/')) return Response.json({ [remote]:{ outputs:{ a:{ images:[{ filename:'tile.png',subfolder:'',type:'output' }] } } } });
        return new Response(Buffer.from(pixel(),'base64'));
    }).image!;
    assert.equal((await fake.start(key,'Synthetic',7,ctrl.signal)).remote,remote);
    assert.equal((await fake.check(key,remote,ctrl.signal)).png,pixel());
    assert.equal(urls.length,3);
    writeFileSync(file,JSON.stringify({ voice:'http://localhost:8800', image:{ kind:'bridge',url:'https://example.invalid' } }));
    const services = configured(file,async url => Response.json(String(url).includes('localhost') ? { text:'Draft only' } : { remote:key }));
    assert.equal((await services.image!.start(key,'Synthetic',7,ctrl.signal)).remote,key);
    assert.throws(() => pcm(pixel()));
    const b = Buffer.alloc(46); b.write('RIFF'); b.writeUInt32LE(38,4); b.write('WAVEfmt ',8); b.writeUInt32LE(16,16);
    b.writeUInt16LE(1,20); b.writeUInt16LE(1,22); b.writeUInt32LE(8000,24); b.writeUInt32LE(16000,28); b.writeUInt16LE(2,32);
    b.writeUInt16LE(16,34); b.write('data',36); b.writeUInt32LE(2,40);
    const wav = pcm(b.toString('base64'));
    assert.deepEqual(await services.voice!({ kind:'listen',consent:true,wav },ctrl.signal),{ text:'Draft only' });
    e.store.close();
});

test('P13.1 and P13.3 wrong account resume denied, voice requires consent and changes no story, album restore is atomic', async () => {
    const e = setup({}), { p,store,story } = e;
    const password = 'Synthetic test only';
    p.accounts.change(ALEX,{ passwordHash: await hashPassword(password) });
    let calls = 0;
    const app = buildApp({ build:'test',storage:store,ports:p,logStream:{ write() {} }, integrations:{ voice: async () => { calls++; return { text:'Synthetic' }; } } });
    try {
        const login = await app.inject({ method:'POST',url:'/api/v2/sessions',payload:{ name:'Alex',password } });
        const headers = { cookie:String(login.headers['set-cookie']).split(';')[0]!, 'x-cn2-csrf':login.json().csrf as string };
        const base = '/api/v2/stories/' + story;
        assert.equal((await app.inject({ method:'GET',url:base + '/view',headers:{ ...headers,'x-cn2-account':BLAIR } })).statusCode,401);
        const post = (suffix: string, payload: object) => app.inject({ method:'POST',url:base + '/assets/' + suffix,headers,payload });
        const before = e.view();
        assert.equal((await post('voice/local',{ kind:'read',text:'Test',consent:false })).statusCode,422);
        assert.equal((await post('voice/local',{ kind:'read',text:'Test',consent:true })).statusCode,200);
        assert.equal(calls,1); assert.deepEqual(e.view(),before);
        const r = { id:id(),caption:'Tile',hash:cleanPicture(pixel()).hash,png:pixel() };
        const restore = (pictures: object[]) => post('album/restore',{ format:'cn2-pictures-1',pictures });
        assert.equal((await restore([r,{ ...r,id:id(),hash:digest('wrong') }])).statusCode,422);
        assert.equal(p.assets.get(r.id),null);
        assert.equal((await restore([{ ...r,png:undefined }])).statusCode,200);
        assert.equal(p.assets.get(r.id)?.status,'missing');
        assert.equal((await restore([r])).statusCode,200);
        assert.equal(p.assets.get(r.id)?.status,'ready');
    } finally { await app.close(); store.close(); }
});

test('P13.3 picture deletion removes bytes and records, trash denies access, hashes stay within a story', async () => {
    const e = setup({}), { p,story,ctx } = e, api = mediaService(p,{});
    const picture = api.create(ctx(),story,{ ...request(e.view().head),png:pixel() })!;
    const again = api.create(ctx(),story,{ ...request(e.view().head),png:pixel() })!;
    api.act(ctx(),story,again.id,{ action:'unlink' });
    assert.ok(p.assets.has(story,picture.hash!));
    assert.equal(p.assets.has(id(),picture.hash!),false);
    assert.equal(changeStory(ctx(),p,story,{ trashed:true }).kind,'ok');
    assert.equal(pictureFor(ctx(),p,story,picture.id),null);
    assert.equal(deleteStory(ctx(),p,story,'Kitchen').kind,'ok');
    assert.equal(p.assets.has(story,picture.hash!),false);
    assert.equal(p.assets.get(picture.id),null);
    await api.close(); e.store.close();
});

test('P13.3 variants, labels and restoration check the expected version and keep originals', async () => {
    const e = setup({}), { p,story,ctx } = e, api = mediaService(p,{});
    const original = api.create(ctx(),story,{ ...request(e.view().head),png:pixel() })!;
    const next = api.create(ctx(),story,{ ...request(e.view().head),png:pixel(2),variant:original.id })!;
    assert.equal(next.family,original.id);
    assert.equal(next.version,2);
    assert.equal(next.selected,false);
    const spots = [{ name:'Entrance',x:50,y:50 }];
    assert.deepEqual(api.act(ctx(),story,original.id,{ action:'label',labels:spots,revision:0 })?.labels,spots);
    assert.equal(api.act(ctx(),story,original.id,{ action:'archive',revision:0 }),null);
    assert.equal(api.act(ctx(),story,next.id,{ action:'choose',revision:0 })?.selected,true);
    assert.equal(p.assets.get(original.id)?.selected,false);
    assert.equal(api.act(ctx(),story,original.id,{ action:'choose',revision:2 })?.selected,true);
    assert.equal(p.assets.get(next.id)?.selected,false);
    assert.deepEqual(p.assets.get(original.id)?.labels,spots);
    await api.close(); e.store.close();
});

test('P14.2 pictures and isolated world links round trip, missing and corrupt bytes are distinguished', async () => {
    const e = setup({}), { p,story,ctx } = e, api = mediaService(p,{});
    const world = createWorld(ctx(),p,'Quay');
    assert.equal(setWorld(ctx(),p,story,{ worldId:world.id,mode:'shared',writer:'Boat',from:'now' }).kind,'ok');
    const image = api.create(ctx(),story,{ ...request(e.view().head),png:pixel() })!;
    api.act(ctx(),story,image.id,{ action:'label',revision:0,labels:[{ name:'Corner',x:20,y:30 }] });
    const full = exportStory(ctx(),p,story), small = exportStory(ctx(),p,story,false);
    assert.equal(full.kind,'ok'); assert.equal(small.kind,'ok');
    assert.equal(exportStory(ctx(BLAIR),p,story).kind,'not-found');
    const preview = checkFile(ctx(BLAIR),p,small.file);
    assert.equal(preview.kind,'ok');
    assert.deepEqual(preview.check.missing,[image.caption]);
    assert.deepEqual(preview.check.worlds,['Quay']);
    const token = id();
    for (const f of [full.file,small.file]) {
        const key = f === full.file ? token : id();
        const r = importStory(ctx(BLAIR),p,f,key);
        assert.equal(r.kind,'ok');
        const fresh = r.receipt.story.id, b = p.history.currentBranch(fresh).id;
        const member = p.worlds.member(b)!;
        assert.notEqual(member.worldId,world.id);
        assert.equal(p.worlds.get(member.worldId)?.paused,true);
        assert.equal(member.mode,'alternate');
        const copy = p.assets.list(fresh,BLAIR,b)[0]!;
        assert.equal(copy.status,f === full.file ? 'ready' : 'missing');
        assert.equal(copy.labels?.[0]?.name,'Corner');
        assert.equal(copy.hash,image.hash);
        assert.notEqual(copy.id,image.id);
        assert.equal(pictureFor(ctx(),p,fresh,copy.id),null);
        const duplicate = importStory(ctx(BLAIR),p,f,key);
        assert.equal(duplicate.kind,'ok'); assert.ok(duplicate.receipt.duplicate);
        assert.equal(p.assets.list(fresh,BLAIR,b).length,1);
    }
    const damaged = structuredClone(full.file);
    damaged.story.dependencies!.bytes[image.hash!] = cleanPicture(pixel(2)).png;
    damaged.check.sum = p.archive.digest(canonical(damaged.story));
    assert.equal(importStory(ctx(BLAIR),p,damaged,id()).kind,'refused');
    assert.equal(p.worlds.listFor(BLAIR).length,2);
    await api.close(); e.store.close();
});
