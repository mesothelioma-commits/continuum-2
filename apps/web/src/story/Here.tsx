// Here and now, as far as the player's character can tell. The server decides what that is; nothing is held back here.
import type { Scene } from '../protocol/story.ts';

export function Here({ scene, person }: { scene: NonNullable<Scene>; person: (id: string) => void }) {
    const { place, light, weather, exits, people } = scene, dark = light === 'dark';
    if (!place) return <p className="muted">The story has not said where {scene.you.name} is.</p>;
    return (
        <div className="here">
            <section aria-labelledby="here-place">
                <h3 id="here-place">{place.name}</h3>
                {place.within.length > 0 && <p className="muted small">In {place.within.join(', ')}</p>}
                {place.detail && <p>{place.detail}</p>}
                {(dark || light === 'dim' || weather) && <p>{[dark ? 'It is dark.' : light === 'dim' ? 'The light is low.' : '', weather ? `Weather: ${weather}` : ''].filter(Boolean).join(' ')}</p>}
            </section>
            <section aria-labelledby="here-people">
                <h3 id="here-people">Here with {scene.you.name}</h3>
                {people.length ? <ul>{people.map(p => <li key={p.id} data-testid="here-person"><button type="button" className="quiet who-is" data-thing={p.id} onClick={() => person(p.id)}><strong>{p.name}</strong></button>{[p.posture, p.activity, p.looks].filter(Boolean).map((x, i) => <span key={i}>{x}</span>)}</li>)}</ul>
                    : <p className="muted">{dark ? 'It is too dark to see who is here.' : 'Nobody else.'}</p>}
            </section>
            {exits.length > 0 && <section aria-labelledby="here-exits">
                <h3 id="here-exits">Ways out</h3>
                <ul>{exits.map((x, i) => <li key={i}><strong>{x.to ?? 'Somewhere not found yet'}</strong><span>{x.name}, {x.state}</span></li>)}</ul>
            </section>}
        </div>
    );
}
