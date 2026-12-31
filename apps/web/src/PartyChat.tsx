import {useState} from 'react';
import {ChatStatus, type ChatPlatform} from '@cn2/contracts';
import {call} from './protocol/api.ts';

export function PartyChat({story}:{story:string}){
    const [state,setState]=useState<ChatStatus|null>(null);
    const [busy,setBusy]=useState(false), [problem,setProblem]=useState(''), [note,setNote]=useState('');
    const [code,setCode]=useState<{platform:ChatPlatform;value:string}|null>(null);
    async function run(platform?:ChatPlatform,action?:string,fields?:object){
        if(busy)return;
        setBusy(true);setProblem('');setNote('');setCode(null);
        try {
            const result=await call(action?'POST':'GET','/parties/'+story+'/chat',ChatStatus,action?{platform,action,...fields}:undefined);
            setState(result);
            if(result.code&&platform)setCode({platform,value:result.code});
            else if(action)setNote(action==='register'?'Discord command registered.':'Channel settings saved.');
        }catch{setProblem('Could not complete this request. Check the party, channel IDs, app credentials and permissions.');}
        finally{setBusy(false);}
    }
    return <details onToggle={e=>{if(e.currentTarget.open)void run();else setCode(null);}}>
        <summary>Discord and Slack</summary>
        <p>Use one dedicated private channel per party. Everyone in it can see published group messages and turn notices. Keep GM notes out of ordinary channel messages.</p>
        {problem&&<p role="alert">{problem}</p>}{note&&<p role="status">{note}</p>}
        {state&&(['discord','slack'] as const).map(platform=>{
            const route=state.channels.find(c=>c.platform===platform), discord=platform==='discord';
            const name=discord?'Discord':'Slack';
            const endpoint=location.origin+'/hooks/chat/'+platform;
            return <section key={platform}><h3>{name}</h3>
                {!route&& !state.manage && <p>Ask your GM to connect a channel.</p>}
                {!route&&state.manage&&<details>
                    <summary>Connect {name}</summary>
                    <p>{discord?'Create a Discord app and install its bot with applications.commands, View Channel, Send Messages and Embed Links. Save here first, then set the Interactions Endpoint URL and register /cn2.':'Create a Slack app with chat:write. Add /cn2 and enable Interactivity using the same Request URL. Install the app and invite the bot into your channel.'}</p>
                    <label>{discord?'Interactions Endpoint URL':'Request URL'}<input readOnly value={endpoint}/></label>
                    <form className="stack" autoComplete="off" onSubmit={e=>{
                        e.preventDefault();
                        const data=new FormData(e.currentTarget);
                        void run(platform,'connect',{app:data.get('app'),space:data.get('space'),channel:data.get('channel'),
                            verify:data.get('verify'),token:data.get('token'),sheets:data.has('sheets'),gm:data.get('gm')});
                    }}>
                        <label>{name} app ID<input name="app" required/></label>
                        <label>{discord?'Server ID':'Workspace ID'}<input name="space" required/></label>
                        <label>Channel ID<input name="channel" required/></label>
                        <label>{discord?'Application public key':'Signing secret'}<input type="password" name="verify" required autoComplete="new-password"/></label>
                        <label>Bot token<input type="password" name="token" required autoComplete="new-password"/></label>
                        <label>GM mode<select name="gm"><option value="manual">Human GM</option><option value="assisted">AI drafts on GM request</option>
                            <option value="automatic">AI draft when all seats are ready</option></select></label>
                        <p>AI modes send approved actions to the story provider and can incur charges. Automatic mode locks and accepts all submitted actions without item awards when everyone is ready and there are no private notes. The GM must approve publication. Use manual decisions for disputes.</p>
                        <label><input type="checkbox" name="sheets"/> Allow linked players to check their bound character, carried items, personal account balances and time privately.</label>
                        <label><input type="checkbox" required/> Send future published rounds and turn notices to this channel. I checked its membership and have consent.</label>
                        <button disabled={busy}>Connect {name} channel</button>
                    </form>
                </details>}
                {route&&<>
                    <p>Channel {route.channel} / {route.gm} GM / {route.linked?'Linked':'Not linked'}</p>
                    {!route.active&&<p>Delivery paused. The GM must check channel membership and link their own account here first. After seat removal, unlink and link the GM again to resume.</p>}
                    {route.problem&&<p role="alert">{route.problem}</p>}
                    {state.manage&&<><label>Endpoint URL<input readOnly value={endpoint}/></label>
                        {discord&&<button disabled={busy} onClick={()=>void run(platform,'register')}>Register /cn2 in Discord</button>}</>}
                    {route.linked?<><p>{route.direct?'Private results by DM enabled.':'Private results stay in Parties unless requested.'}</p>
                        <button disabled={busy} onClick={()=>void run(platform,'unlink')}>Unlink my {name} account</button></>:
                        (state.manage||route.active)&&<form className="stack" onSubmit={e=>{
                            e.preventDefault();const data=new FormData(e.currentTarget);
                            void run(platform,'pair',{direct:data.has('direct'),portrait:data.get('portrait')});
                        }}>
                            <label><input type="checkbox" name="direct"/> Send my private results to this account by DM.</label>
                            <label>Optional public portrait URL for character replies and direct messages<input name="portrait" type="url" placeholder="https://"/></label>
                            <button disabled={busy}>Create my {name} link code</button>
                        </form>}
                    {code?.platform===platform&&<p role="status">In channel {route.channel} use <code>/cn2 link {code.value}</code> within five minutes. In Discord put the code in the text option. Never paste it into a regular message. <button onClick={()=>void run()}>Check link</button></p>}
                    <p>In Discord select the command and put any remaining words in the text option. In Slack type the whole command.</p>
                    <p>Use /cn2 with action, say, whisper, pass, status, latest, scene, time, inventory, character or balance. GM commands start with /cn2 gm.</p>
                    {state.manage&&<details><summary>GM command guide</summary>
                        <p>Use /cn2 gm actions to read submissions privately. Lock with gm lock. Use gm resolve only to accept every action without transfers. Handle disputes and item awards in Parties.</p>
                        <p>Use gm write followed by your narration, or gm generate for AI when enabled. Read gm drafts, then gm approve followed by the revision number. Publish with gm publish and the new revision. Use gm next to open the next round.</p>
                    </details>}
                    {state.manage&&<details><summary>Disconnect {name}</summary><p>Stops delivery and removes all links for this channel. Previously posted messages remain.</p>
                        <button disabled={busy} onClick={()=>void run(platform,'disconnect')}>Disconnect channel</button></details>}
                </>}
            </section>;
        })}
    </details>;
}
