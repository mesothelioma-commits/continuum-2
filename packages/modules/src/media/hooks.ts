// The fans and marketing calls the audience makes as views flow (Continuum Next 0.99.160 src/state/fans.js
// engagement, retention, fanComments, simulateFans; services.js simulateLocals; marketing.js growAccount, autoMarketing). Until those
// parts of the media module are ported, each answers as v1 does for a platform with no fans: engagement and
// retention 1, no comments, no messages, no local clients. Account growth and automatic marketing are marketing.ts's.
import type { Outlet, Project, Wave } from './state.ts';
import type { Work } from './core.ts';
import { autoMarketing, growAccount } from './marketing.ts';

export const FANS = {
    engagement: (_w: Work, _o: Outlet, _at: string) => 1,
    retention: (_w: Work, _o: Outlet, _at: string) => 1,
    comments: (_w: Work, _o: Outlet, _p: Project, _wv: Wave, _views: number, _subShare: number, _at: string) => {},
    simulate: (_w: Work, _o: Outlet, _from: string, _to: string) => {},
    growAccount: (w: Work, wv: Wave, views: number) => growAccount(w, wv, views),
    autoMarketing: (w: Work, o: Outlet, p: Project) => autoMarketing(w, o, p),
};
