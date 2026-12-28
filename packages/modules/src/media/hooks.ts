// The calls the audience makes as views flow, in one place (Continuum Next 0.99.160 src/state/media.js flow and
// simulateAudience): fans (engagement, retention, comments, messages), marketing (account growth, automatic marketing).
// and local clients (services.js simulateLocals: residents who find the site, from localFansFrom on).
import type { Outlet, Project, Wave } from './state.ts';
import type { Work } from './core.ts';
import { autoMarketing, growAccount } from './marketing.ts';
import { engagement, fanComments, retention, simulateFans } from './fans.ts';
import { simulateLocals } from './services.ts';

export const FANS = {
    engagement: (w: Work, o: Outlet, at: string) => engagement(w, o, at),
    retention: (w: Work, o: Outlet, at: string) => retention(w, o, at),
    comments: (w: Work, o: Outlet, p: Project, wv: Wave, views: number, subShare: number, at: string) => fanComments(w, o, p, wv, views, subShare, at),
    simulate: (w: Work, o: Outlet, from: string, to: string) => { simulateFans(w, o, from, to); simulateLocals(w, o, from, to); },
    growAccount: (w: Work, wv: Wave, views: number) => growAccount(w, wv, views),
    autoMarketing: (w: Work, o: Outlet, p: Project) => autoMarketing(w, o, p),
};
