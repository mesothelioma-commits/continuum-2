import { useSyncExternalStore } from 'react';

// The browser may offer installation before sign-in, or while a story is open.
// Keep the single-use prompt across client-side navigation, outside account state.
type Offer = Event & { prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }> };
const standalone = matchMedia('(display-mode: standalone)');
const listeners = new Set<() => void>();
let offer: Offer | null = null, installed = standalone.matches;
const notify = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const state = () => installed ? 'installed' : offer ? 'ready' : 'waiting';

window.addEventListener('beforeinstallprompt', event => {
    if (installed || !('prompt' in event)) return;
    event.preventDefault();
    offer = event as Offer;
    notify();
});
window.addEventListener('appinstalled', () => { installed = true; offer = null; notify(); });

async function install() {
    const pending = offer;
    if (!pending) return;
    offer = null;
    notify();
    try {
        if ((await pending.prompt()).outcome === 'accepted') { installed = true; notify(); }
    } catch { /* The browser may withdraw its offer. The menu instructions remain available on Android. */ }
}

export function Install() {
    const status = useSyncExternalStore(subscribe, state);
    if (!window.isSecureContext || status === 'installed') return null;
    if (status === 'ready') return <p><button type="button" onClick={() => void install()}>Install Continuum</button></p>;
    if (!/Android/i.test(navigator.userAgent)) return null;
    return <details><summary>Install Continuum</summary>
        <p className="small">In Chrome, open the three-dot menu, choose <strong>Add to Home screen</strong>, then <strong>Install</strong>. Playing requires a connection to your server.</p>
    </details>;
}
