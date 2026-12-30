import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,NOTHING,op} from './play.ts';

const person='Robin Vale';
const wear=(name:string)=>op('item.create',{name,holder:{kind:'worn',ref:person}});
const fact=(text:string,zone?:string,knownBy:string|string[]='all')=>op('knowledge.add',{
    text:person+' \u2014 '+text,knownBy,tags:['body','core'],...(zone?{about:person,zone}:{})
});
const facts=[
    fact('Navel piercing with a copper loop.','waist'),
    fact('Lower piercing with an amber bead.','hips'),
    fact('Piercings include a navel ring and an intimate piercing with a lilac bead.'),
    fact('Private piercing with a silver disc.','hips',[person]),
];
for (const [label,clothes,waist,hips] of [
    ['open outer layer over shorts',['Shorts','Open robe'],true,false],
    ['shirt alone',['Shirt'],false,true],
    ['shirt and shorts',['Shirt','Shorts'],false,false],
    ['unknown outfit',[],false,false],
    ['both sites clear',['Boots'],true,true],
] as const) test('narration respects separate piercing locations with '+label,async()=>{
    const e=setup({narrate:{text:'The room is quiet.'},extract:NOTHING,review:{text:JSON.stringify({claims:[]})}});
    try {
        e.run(...facts,...clothes.map(wear));
        if (clothes.some(x=>x==='Open robe')) e.run(op('clothing.wear',{item:'Open robe',open:true}));
        await e.turn('I look at the jewelry.');
        const prompt=e.models.calls.find(x=>x.purpose==='narrate')!.messages.map(m=>m.content).join(' ');
        assert.equal(prompt.includes('copper loop'),waist);
        assert.equal(prompt.includes('amber bead'),hips);
        assert.equal(prompt.includes('lilac bead'),waist && hips);
        assert.ok(!prompt.includes('silver disc'));
        assert.match(prompt,/Keep each piercing/);
        const check=e.models.calls.find(x=>x.purpose==='review')!.messages.map(m=>m.content).join(' ');
        assert.equal(check.includes('copper loop'),waist);
        assert.equal(check.includes('amber bead'),hips);
        assert.equal(check.includes('lilac bead'),waist && hips);
        assert.ok(!check.includes('silver disc'));
        if (label==='open outer layer over shorts') assert.match(prompt,/coverage: waist bare, hips covered/);
    } finally { e.store.close(); }
});

test('a known detail returns only when its own layer opens and leaves again out of sight',async()=>{
    const e=setup({narrate:{text:'The hall is quiet.'},extract:NOTHING});
    try {
        e.run(...facts,wear('Robe'),wear('Shorts'));
        const check=async(visible:boolean)=>{
            await e.turn('I look around.');
            const prompt=e.models.calls.filter(x=>x.purpose==='narrate').at(-1)!.messages.map(m=>m.content).join(' ');
            assert.equal(prompt.includes('copper loop'),visible);
            assert.ok(!prompt.includes('amber bead'));
        };
        await check(false);
        e.run(op('clothing.wear',{item:'Robe',open:true}));
        await check(true);
        e.run(op('place.move',{actor:person,to:'Gallery'}));
        await check(false);
    } finally { e.store.close(); }
});
