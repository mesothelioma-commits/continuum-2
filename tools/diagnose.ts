// Read only an explicitly supplied, redacted diagnostic export. No database or network.
import { readFileSync, statSync } from 'node:fs';
import { DiagnosticFile, accountPage, turnTimings, type DiagnosticReport, type DiagnosticReportV2 } from '@cn2/contracts';

function analyse(report: DiagnosticReport|DiagnosticReportV2) {
    const groups=new Map<string,number>();
    const add=(label:string,n=1)=>groups.set(label,(groups.get(label)??0)+n);
    const calls=new Map<string,{latency:number[]; failed:number; total:number}>();
    for (const flag of report.flags) {
        const operations=flag.operations.join(', ') || 'no operation';
        add([flag.source,operations,flag.code ?? flag.cause,flag.status].join(' / '));
    }
    for (const run of report.runs) for (const step of run.steps) {
        const name=step.role+' / '+(step.model ? 'M'+step.model : 'unassigned');
        const info=calls.get(name) ?? {latency:[],failed:0,total:0};
        info.total++;
        if (!step.ok) info.failed++;
        if (step.ms!==null) info.latency.push(step.ms);
        calls.set(name,info);
        for (const signal of step.signals) add(name+' / '+signal.cause,signal.count);
    }
    for (const task of report.tasks) add('job / '+task.system+' / '+task.state);
    for (const event of report.device ?? []) add('device / '+event.area+' / '+event.kind+(event.http?' / '+event.http:''));
    const rows=[...groups].sort((a,b)=>b[1]-a[1]);
    const timing=[...calls].map(([name,c])=>{
        const sorted=c.latency.sort((a,b)=>a-b);
        return {name,steps:c.total,failed:c.failed,timed:sorted.length,
            medianMs:sorted[Math.ceil(sorted.length*0.5)-1]??null,maximumMs:sorted.at(-1)??null};
    });
    return {...(report.format==='continuum-2/diagnostics@2'?{accounting:accountPage(report),timings:turnTimings(report),reads:report.details}:{}),build:report.build,generated:report.generated,page:report.page+1,olderPages:report.more,
        allDecisions:report.totals,signalsOnPage:report.patterns,byFrequency:rows,modelSteps:timing};
}
try {
    const path=process.argv[2];
    if(!path || process.argv.length!==3) throw Error();
    const stat=statSync(path);
    if(!stat.isFile() || stat.size>16*1024*1024) throw Error();
    const report=DiagnosticFile.parse(JSON.parse(readFileSync(path,'utf8')));
    console.log(JSON.stringify(analyse(report),null,2));
} catch {
    console.error('Expected one readable continuum-2/diagnostics@1 or @2 JSON export up to 16 MiB. Do not supply a story file or a database.');
    process.exitCode=1;
}
