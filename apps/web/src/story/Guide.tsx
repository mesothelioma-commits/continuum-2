// The practice story's guide (P10.4-1, Early-T01). It stands over the story, says at all times that no AI is used, and
// shows one step at a time; the steps are done with the ordinary screens. What the story shows is read from the story; what
// it cannot (a page opened, coming back, a step passed over) is kept on this device.
import { useEffect, useState } from 'react';
import type { StoryState } from '../protocol/story.ts';
import type { PanelId } from '../shell/places.ts';

type Step = Readonly<{ id: string; title: string; text: string; go?: Readonly<{ panel: PanelId; thing?: string }> }>;
export const STEPS: readonly Step[] = [
    { id: 'time', title: 'Let some time pass', text: 'The time at the top is the story’s own. It moves only when the story says so, or when you do: press “Advance 10 minutes”.', go: { panel: 'scene' } },
    { id: 'key', title: 'Hand something over', text: 'You are Sam, and you hold the brass key. Hand it to Robin. The story then has it with Robin, whatever a reply says later.', go: { panel: 'inventory', thing: 'brass key' } },
    { id: 'secret', title: 'See what only Sam knows', text: 'Under “Known”, the Journal lists what Sam knows. Robin was not told about the spare key, so Robin does not know it. What others know and Sam does not is never shown to you.', go: { panel: 'journal' } },
    { id: 'umbrella', title: 'Put a mistake right', text: 'The story has the umbrella with Robin, but it hangs in the hallway. Choose “Something here is not right”, then where it is, and look at what that changes before you agree.', go: { panel: 'inventory', thing: 'umbrella' } },
    { id: 'undo', title: 'Take a change back', text: 'After a change the page offers “Undo it”, and after that “Do it again”. Nothing is lost by trying. To see it, change something, like where the umbrella is.', go: { panel: 'inventory', thing: 'umbrella' } },
    { id: 'turn', title: 'Take a turn', text: 'Write what Sam does or says in the box below and press Send. Here the reply comes from a script; in a story of your own an AI connection writes it.' },
    { id: 'back', title: 'Leave and come back', text: 'Everything is saved as you go. Go to Home and choose Resume: you are back at this place.' },
];
type Kept = { did: string[]; closed: boolean };
const NONE: Kept = { did: [], closed: false };
const keyFor = (account: string, story: string) => `cn2.10:practice:${JSON.stringify([account, story])}`;
const read = (key: string): Kept => { try { const x = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Kept> | null; return x && Array.isArray(x.did) ? { did: x.did.filter(d => typeof d === 'string'), closed: x.closed === true } : NONE; } catch { return NONE; } };
/** Marked by the page as it is left, and read when the story is opened again. */
const LEFT = 'left';

export type Practice = ReturnType<typeof usePractice>;
export function usePractice(s: StoryState, account: string, panel: PanelId | null) {
    const story = s.practice ? s.story?.id ?? null : null, key = story && keyFor(account, story), [kept, set] = useState<Kept>(NONE);
    useEffect(() => {
        if (!key) return;
        const was = read(key); set(was.did.includes(LEFT) ? { ...was, did: [...was.did, 'back'] } : was);
        return () => { const now = read(key); try { localStorage.setItem(key, JSON.stringify({ ...now, did: [...new Set([...now.did, LEFT])] })); } catch { /* the step stays open */ } };
    }, [key]);
    const keep = (p: Partial<Kept>) => { if (!key) return; set(was => { const next = { ...was, ...p, did: [...new Set([...was.did, ...p.did ?? []])] }; try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* for this visit only */ } return next; }); };
    // A step stays done when what it did is taken back, as the undo step does.
    const now = [...(s.practice?.done ?? []), ...(panel === 'journal' ? ['secret'] : [])].filter(d => !kept.did.includes(d)).join(' ');
    useEffect(() => { if (key && now) keep({ did: now.split(' ') }); }, [key, now]);
    const done = STEPS.filter(x => kept.did.includes(x.id)).length, step = STEPS.find(x => !kept.did.includes(x.id)) ?? null;
    return story ? { closed: kept.closed, done, step, skip: () => step && keep({ did: [step.id] }), fold: (closed: boolean) => keep({ closed }) } : null;
}

export function Guide({ p, show, home }: { p: NonNullable<Practice>; show: (go: NonNullable<Step['go']>) => void; home: () => void }) {
    const { step } = p;
    return (
        <section className="guide" aria-label="Practice">
            <button type="button" className="quiet" aria-expanded={!p.closed} onClick={() => p.fold(!p.closed)}><span><strong>Practice: no AI is used</strong><span className="muted"> {p.done} of {STEPS.length} steps</span></span><span>{p.closed ? 'Show' : 'Hide'}</span></button>
            {!p.closed && (step ? <div className="stack">
                <h2 data-testid="step">{step.title}</h2><p>{step.text}</p>
                <div className="row">{step.go && <button type="button" onClick={() => show(step.go!)}>Show me where</button>}{step.id === 'back' && <button type="button" onClick={home}>Go to Home</button>}<button type="button" className="quiet" onClick={p.skip}>Skip this step</button></div>
            </div> : <div className="stack">
                <h2 data-testid="step">That is all you need to begin</h2>
                <p>If something goes wrong later: undo it on the page where you did it; go on from an earlier line on a branch of its own (under the line’s options); save a copy of a story from Home; an administrator can back up everything there. This practice story is yours to keep or to put in the trash.</p>
                <div className="row"><button type="button" className="primary" onClick={home}>Start a story of your own</button></div>
            </div>)}
        </section>
    );
}
/** The step at hand, at the top of a panel that covers the story. */
export const StepHere = ({ p }: { p: NonNullable<Practice> }) => (p.closed || !p.step ? null : <p className="notice small" data-testid="step-here"><strong>{p.step.title}.</strong> {p.step.text}</p>);
