import type { ChatMessage } from '@cn2/application';

// This dictionary lives for one request only. Never translate quotes, prose,
// evidence, or returned object keys. The usual schema, authority and citation checks follow.
export function compactReferences(role: string, messages: readonly ChatMessage[]) {
    const original = { messages, decode: (value: unknown) => value };
    const review = role === 'review';
    if (!review && role !== 'extract') return original;
    const last = messages.at(-1);
    if (!last || last.role !== 'user') return original;
    const tag = review ? 'facts' : 'state';
    const open = '<'+tag+'>\n', close = '\n</'+tag+'>';
    const start = last.content.indexOf(open), end = last.content.indexOf(close);
    if (start < 0 || end <= start || start !== last.content.lastIndexOf(open) || end !== last.content.lastIndexOf(close)) return original;
    const text = last.content.slice(start+open.length,end);
    if (text.length < 4096 || messages.some(m => /\b(?:ref|ev)\d+\b/i.test(m.content))) return original;
    const ids = new Map<string,string>(), back = new Map<string,string>();
    const short = (id:string) => {
        if (!ids.has(id)) {
            const key = (review ? 'ev' : 'ref') + (ids.size+1);
            ids.set(id,key); back.set(key,id);
        }
        return ids.get(id)!;
    };
    // Only replace complete quoted UUIDs in machine state. Skip free-form scene lines.
    const value = review ? text.replace(/^\[([^\]\n]{10,})\] /gm,(_,id:string) => '['+short(id)+'] ') :
        text.split('\n').map(line => line.startsWith('- ') ? line :
            line.replace(/"([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})"/gi,(_,id:string)=>'"'+short(id)+'"')).join('\n');
    if (text.length-value.length < 256) return original;
    const content = last.content.slice(0,start+open.length)+value+last.content.slice(end);
    const restore = (entry:unknown, depth=0):unknown => {
        if (typeof entry==='string') return back.get(entry) ?? entry;
        if (!entry || typeof entry !== 'object' || depth>32) return entry;
        if (Array.isArray(entry)) return entry.map(v=>restore(v,depth+1));
        return Object.fromEntries(Object.entries(entry).map(([k,v])=>[k,restore(v,depth+1)]));
    };
    return { messages:[...messages.slice(0,-1),{...last,content}], decode:(obj:unknown)=>{
        if (!obj || typeof obj !== 'object') return obj;
        const rows = (obj as Record<string,unknown>)[review?'claims':'ops'];
        if (Array.isArray(rows)) for (const row of rows) {
            if (!row || typeof row !== 'object') continue;
            if (review && typeof row.cite==='string') row.cite=back.get(row.cite.replace(/^\[|\]$/g,'')) ?? row.cite;
            if (!review && row.payload) row.payload=restore(row.payload);
        }
        return obj;
    }};
}
