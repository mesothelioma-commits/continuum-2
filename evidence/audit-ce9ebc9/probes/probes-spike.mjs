let failures=0
function check(label,pass,data){console.log(pass?'PASS':'FAIL',label,JSON.stringify(data));if(!pass)failures++}
import {applyVerdicts,undoDiffs} from '../spikes/turn/src/checker.ts'
const verdict=(start,audience='player')=>({claimId:String(start),verdict:'contradicted',citation:{fact:'sign',value:'C',at:'10:00',audience,revision:'s1'},span:{start,end:start+1,text:'ABC'[start]},replacement:''})
const edits=applyVerdicts('ABC',[verdict(0),verdict(1)])
check('Spike undo adjacent deletes',undoDiffs(edits.text,edits.applied)==='ABC',undoDiffs(edits.text,edits.applied))
const empty=applyVerdicts('ABC',[verdict(0,'')])
check('Spike requires audience',empty.text==='ABC',empty.text)
if(failures)process.exitCode=1
