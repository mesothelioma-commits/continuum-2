// The fans and marketing calls the audience makes as views flow (Continuum Next 0.99.160 src/state/fans.js
// engagement, retention, fanComments, simulateFans; services.js simulateLocals; marketing.js growAccount, autoMarketing). Until those
// parts of the media module are ported, each answers as v1 does for a platform with no fans and an account-less wave:
// engagement and retention 1, no comments, no messages, no local clients, no account growth.
import type { Outlet, Project, Wave } from './state.ts';
import type { Work } from './core.ts';

export const FANS = {
    engagement: (_w: Work, _o: Outlet, _at: string) => 1,
    retention: (_w: Work, _o: Outlet, _at: string) => 1,
    comments: (_w: Work, _o: Outlet, _p: Project, _wv: Wave, _views: number, _subShare: number, _at: string) => {},
    simulate: (_w: Work, _o: Outlet, _from: string, _to: string) => {},
    growAccount: (_w: Work, _wv: Wave, _views: number) => {},
    autoMarketing: (_w: Work, _o: Outlet, _p: Project) => {},
};
