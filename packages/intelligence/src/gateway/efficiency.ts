import type { Connection } from '@cn2/application';

// Only provider reasoning controls. No address, credential, role, output limit,
// messages or transport options can be supplied by this map.
export function roleConnection(c:Connection, purpose:string, retry:boolean):Connection {
    if (!Object.hasOwn(c.extra,'cn2Roles')) return c;
    const {cn2Roles,...common}=c.extra;
    const extra:Record<string,unknown>={...common};
    const object=(x:unknown):x is Record<string,unknown> => !!x && typeof x==='object' && !Array.isArray(x);
    if (object(cn2Roles)) {
        const key=retry && Object.hasOwn(cn2Roles,purpose+'-retry') ? purpose+'-retry' : purpose;
        const options=cn2Roles[key];
        if (object(options)) for (const [name,value] of Object.entries(options))
            if (['reasoning_effort','reasoning','thinking','enable_thinking'].includes(name)) extra[name]=value;
    }
    return {...c,extra};
}

// Learn only numerical ratios for this connection, model, role and payload size.
// A new model, short requests or missing receipts use the original estimate.
export class InputMeter {
    private ratios = new Map<string,number>();
    key(c:Connection,model:string,purpose:string,chars:number) {
        return JSON.stringify([c.id,c.adapter,c.baseUrl,model,purpose,Math.floor(Math.log2(Math.max(1,chars)))]);
    }
    observe(key:string,chars:number,tokens:number|null) {
        if (chars<4096 || !tokens || tokens<chars/12 || tokens>chars) return;
        if (this.ratios.size>=512 && !this.ratios.has(key)) this.ratios.delete(this.ratios.keys().next().value!);
        const rate=tokens/chars;
        this.ratios.set(key,Math.max(rate,(this.ratios.get(key)??rate)*0.95));
    }
    estimate(key:string,chars:number,fallback:number) {
        const rate=this.ratios.get(key);
        return !rate || chars<4096 ? fallback : Math.max(fallback,Math.ceil(chars*rate*1.04));
    }
}
