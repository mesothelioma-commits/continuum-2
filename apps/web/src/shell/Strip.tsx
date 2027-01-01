// The status strip (UX03-19 to 25, UX09.10.01): when, where, who is here, what is being written, what waits. Every part
// opens its detail. On a narrow screen the words shorten and the full ones stay as the accessible name.
import type { ReactNode } from 'react';
import type { StoryState } from '../protocol/story.ts';
import { clock } from '../story/tools.tsx';
import { dateLong, dateShort, timeOf } from '../story/when.ts';
import { Icon, type IconName } from './icons.tsx';
import type { PanelId } from './places.ts';
import type { StripPart } from './prefs.ts';

const linkWord = (s: StoryState) => (s.status === 'loading' ? 'Connecting' : s.status !== 'live' ? 'Offline' : s.pending ? 'Writing' : s.sent ? 'Sending' : 'Connected');

/** The words on the button are part of its name, with what a sighted reader gets from the icon and the panel around them. */
function Part({ id, icon, before = '', after = '', long, short, unit = '', tone = '', go }: { id: string; icon: IconName; before?: string; after?: string; long: string; short: string; /** Said after the short form. */ unit?: string; tone?: string; go: () => void }) {
    const hear = (t: string) => t && <span className="sr-only">{t}</span>;
    return (
        <button type="button" className={`chip ${id} ${tone}`} onClick={go}>
            <Icon name={icon} />{hear(before && `${before}:`)}
            <span className="long" data-testid={`strip-${id}`}>{long}</span><span className="short">{short}{hear(unit)}</span>{hear(after)}
        </button>
    );
}

export function Strip({ s, names, order, ringing, open, inert }: { /** Who is calling the character, unless that is quiet. */ ringing: string | null; s: StoryState; /** How many people are named before the rest are counted. */ names: number; order: readonly StripPart[]; open: (id: PanelId) => void; inert: boolean }) {
    const { scene, world } = s, go = () => open('scene');
    const parts: Record<StripPart, () => ReactNode> = {
        time: () => {
            if (world.minute === null) return null;
            const at = scene?.at ?? null, day = clock(world.minute);
            return <Part key="time" id="clock" icon="clock" before="Story time" long={at ? `${dateShort(at)} · ${timeOf(at)}` : day} short={at ? timeOf(at) : day.split(', ')[1]!} after={at ? dateLong(at) : ''} go={go} />;
        },
        place: () => scene?.place && <Part key="place" id="place" icon="place" before="Place" long={scene.place.name} short={scene.place.name} after={scene.place.within.length ? `in ${scene.place.within.join(', ')}` : ''} go={go} />,
        people: () => {
            if (!scene?.place) return null;
            const all = scene.people.map(p => p.name), more = all.length - names;
            if (!all.length) { const none = scene.light === 'dark' ? 'Too dark to see' : 'Nobody else'; return <Part key="people" id="people" icon="people" before="Here with you" long={none} short={scene.light === 'dark' ? '?' : '0'} unit={none} go={go} />; }
            return <Part key="people" id="people" icon="people" before="Here with you" long={`${all.slice(0, names).map(n => n.split(' ')[0]).join(', ')}${more > 0 ? ` and ${more} more` : ''}`} short={String(all.length)} after={all.join(', ')} go={go} />;
        },
    };
    const word = linkWord(s), good = word === 'Connected';
    return (
        <header className="strip" inert={inert}>
            {s.tools === 'ready' && order.map(k => parts[k]())}
            <span className="fill" />
            {s.tools === 'ready' && ringing && <Part id="ring" icon="phone" long={`${ringing} is calling`} short="Call" unit={`from ${ringing}`} tone="warn" go={() => open('phone')} />}
            {s.tools === 'ready' && s.reviews === 0 && <Part id="reviews" icon="review" long={s.diagnostics ? `Review log (${s.diagnostics} diagnostic${s.diagnostics===1?"":"s"})` : "Review log"} short={s.diagnostics ? `Log (${s.diagnostics})` : "Log"} unit="of reviews" go={() => open('reviews')} />}
            {s.tools === 'ready' && !!s.reviews && <Part id="reviews" icon="review" long={`${s.reviews} to review`} short={String(s.reviews)} unit="to review" tone="warn" go={() => open('reviews')} />}
            <Part id="link" icon="link" before="Connection" long={word} short={good ? '' : word} unit={good ? word : ''} tone={s.status === 'live' ? 'good' : 'warn'} go={() => open('link')} />
        </header>
    );
}
