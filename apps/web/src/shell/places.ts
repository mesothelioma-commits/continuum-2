// Where one can go from a story. A place is offered only once it works; what is still being built is named in More and
// nowhere else (docs/UX-INTEGRATION.md). The two between Story and More on a phone become the player's choice with P10.2.
import type { IconName } from './icons.tsx';

export type PanelId = 'scene' | 'modules' | 'reading' | 'more';
export type Place = Readonly<{ id: PanelId; name: string; icon: IconName }>;
export const PLACES: readonly Place[] = [
    { id: 'scene', name: 'Scene', icon: 'scene' },
    { id: 'modules', name: 'Modules', icon: 'modules' },
    { id: 'reading', name: 'Reading', icon: 'reading' },
];
export const PINS: readonly PanelId[] = ['scene', 'reading'];
export const TO_COME = ['Character', 'Inventory', 'Phone', 'Map', 'Journal', 'Relationships', 'World', 'Assets'] as const;
export const isPanel = (x: unknown): x is PanelId => x === 'more' || PLACES.some(p => p.id === x);
export const nameOf = (id: PanelId) => (id === 'more' ? 'More' : PLACES.find(p => p.id === id)!.name);
