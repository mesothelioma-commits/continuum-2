// Separate the cost of orchestrating a turn from the cost of external inference.
import assert from 'node:assert/strict';
import { diagnostics } from '@cn2/application';
import { turnTimings, type DiagnosticReportV2 } from '@cn2/contracts';
import { setup, NOTHING } from '../../apps/server/test/play.ts';

const cases=()=>setup({narrate:{text:'The room is quiet.'},review:{text:'{"claims":[]}'},extract:NOTHING});
for(const players of [1,2]) {
    const games=Array.from({length:players},cases);
    const details:DiagnosticReportV2['details']=[];
    try {
        for(let i=-1;i<30;i++) {
            const replies=await Promise.all(games.map(e=>e.turn('I listen.')));
            for(const [j,e] of games.entries()) {
                const turn=replies[j]!;
                assert.equal(turn.outcome,'committed');
                if(i<0)continue;
                const report=diagnostics(e.ctx(),e.p,e.story,0,'local',true)!;
                const current=report.details![report.attempts!.indexOf(turn.attemptId)]!;
                assert.equal(current.result,'applied');
                assert.ok(current.elapsed?.saved!==undefined);
                details.push(current);
            }
        }
        const report=diagnostics(games[0]!.ctx(),games[0]!.p,games[0]!.story)!;
        console.log(JSON.stringify({players,timings:turnTimings({...report.report,format:'continuum-2/diagnostics@2',details})}));
    } finally {for(const e of games)e.store.close();}
}
