// Where one can go from a story. A place is offered only once it works; what is still being built is named in More and
// nowhere else (docs/UX-INTEGRATION.md). The two between Story and More on a phone are the player's choice (prefs.ts).
import type { IconName } from './icons.tsx';

export type PanelId = 'scene' | 'character' | 'inventory' | 'phone' | 'relations' | 'journal' | 'map' | 'world' | 'modules' | 'reading' | 'more' | 'reviews' | 'link' | 'line' | 'branches' | 'cards' | 'teller' | 'shared';
export type Place = Readonly<{ id: PanelId; name: string; icon: IconName; /** For the story's owner alone. */ owner?: true }>;
export const PLACES: readonly Place[] = [
    { id: 'scene', name: 'Scene', icon: 'scene' },
    { id: 'character', name: 'Character', icon: 'people' },
    { id: 'inventory', name: 'Inventory', icon: 'things' },
    { id: 'phone', name: 'Phone', icon: 'phone' },
    { id: 'relations', name: 'Relationships', icon: 'relations' },
    { id: 'journal', name: 'Journal', icon: 'journal' },
    { id: 'map', name: 'Map', icon: 'map' },
    { id: 'world', name: 'World', icon: 'world' },
    { id: 'branches', name: 'Branches', icon: 'branches' },
    { id: 'cards', name: 'Cards', icon: 'cards', owner: true },
    { id: 'teller', name: 'Storyteller', icon: 'teller', owner: true },
    { id: 'modules', name: 'Modules', icon: 'modules' },
    { id: 'reading', name: 'Reading', icon: 'reading' },
];
export const TO_COME = ['Assets'] as const;
/** Opened from More, the status strip, a line or World only. */
const OTHERS = { more: 'More', reviews: 'To review', link: 'Connection', line: 'This line', shared: 'Shared world' } as const;
export const isPanel = (x: unknown): x is PanelId => (typeof x === 'string' && Object.hasOwn(OTHERS, x)) || PLACES.some(p => p.id === x);
export const nameOf = (id: PanelId) => (Object.hasOwn(OTHERS, id) ? OTHERS[id as keyof typeof OTHERS] : PLACES.find(p => p.id === id)!.name);
