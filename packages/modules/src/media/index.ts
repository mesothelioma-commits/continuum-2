// Media 1.0.0 (P06.4): the creator's business, as Continuum Next 0.99.160 ran it (src/state/production.js, gallery.js,
// media.js and the files they read). Outlets are platforms and channels with fees, holds, payout hours and payout
// accounts; projects are videos and photo sets going from idea to release; sales are held, then paid out to an account
// (shared out at once by its income split). The gallery keeps every photo, video and clip and each of its copies.
// Commands keep v1's rules and refusals; ids are the engine's.
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Role } from '@cn2/core';
import { op } from '../shared.ts';
import { addMinutes } from '../when.ts';
import { INITIAL, State } from './state.ts';
import { applyPatch, run } from './core.ts';
import { PRODUCTION, settleOutlets } from './production.ts';
import { GALLERY } from './gallery.ts';
import { AUDIENCE, audienceBusy, simulateAudience } from './audience.ts';
import { SHOTS, cameraPass, cameraSet } from './cameras.ts';
import { MARKETING, socialBusy, socialPass } from './marketing.ts';
import { LIVE, livePass } from './live.ts';
import { FAN_OPS } from './fans.ts';
import { TUBE, tubePass } from './tube.ts';
import { PLATFORMS } from './platforms.ts';
import { POSTPLAN, postBusy, runBank } from './postplan.ts';
import { AUTOPILOT } from './autopilot.ts';
import { DEALS, dealsBusy, runDeals } from './deals.ts';
import { KIT_BUY } from './kitbuy.ts';

type Ctx = PlanCtx<State>;
const V = z.union([z.string().max(4000), z.number(), z.boolean(), z.array(z.union([z.string().max(4000), z.number(), z.record(z.string(), z.unknown())])).max(200), z.record(z.string(), z.unknown())]);
const fields = (names: string[]) => z.strictObject(Object.fromEntries(names.map(n => [n, V.optional()])));
const ANY: readonly Role[] = ['owner', 'player', 'system', 'model'];
const HAND: readonly Role[] = ['owner', 'player', 'system'];
const Time = z.string();
type Body = (w: import('./core.ts').Work, op: any) => unknown;
const cmd = (summary: string, names: string[], body: Body, permissions: readonly Role[] = ANY) =>
    ({ summary, schema: 1, payload: fields(names), permissions: [...permissions], plan: (c: Ctx, p: Record<string, unknown>) => run(c, w => body(w, p)) });

export const media: ModuleDef<State> = {
    id: 'media', version: '1.0.0', engine: '^1.0.0',
    summary: 'The creator\'s business: platforms with fees, holds and payouts; projects from idea to release; sales; the gallery of photos, videos and clips and every copy.',
    requires: { actor: '^1.0.0', clock: '^2.0.0', place: '^1.2.0' },
    optional: { story: '^1.0.0', schedule: '^1.0.0', scene: '^1.0.0', item: '^2.0.0', gear: '^1.0.0', resident: '^1.0.0', money: '^1.1.0', text: '^1.0.0', consent: '^1.0.0', environment: '^1.0.0', clothing: '^1.0.0', posture: '^1.0.0', touch: '^1.0.0', knowledge: '^1.0.0', prices: '^1.0.0', business: '^1.0.0' },
    state: State, initial: INITIAL,
    commands: {
        'media.outlet': cmd('A platform or channel: name, registered, handle, feePct (0–100), holdHours (how long a sale is held), settleHour (0–23: paid out daily then; else as each sale clears), minPayoutCents, payoutAccount, priceCents (a video\'s price), detail, metrics, suggested (prices that are only the platform\'s suggestion: price, sub). By the campaign or by hand.',
            ['name', 'registered', 'handle', 'feePct', 'holdHours', 'settleHour', 'minPayoutCents', 'payoutAccount', 'priceCents', 'detail', 'metrics', 'suggested'], PRODUCTION['outlet.add'], HAND),
        'media.outletUpdate': cmd('Change a platform: registered, handle, priceCents, autoPromote (the sites the posting agent posts each release on), subPriceCents; by hand or the campaign also feePct, holdHours, settleHour ("": none), minPayoutCents, payoutAccount, suggested.',
            ['outlet', 'suggested', 'registered', 'handle', 'priceCents', 'autoPromote', 'subPriceCents', 'feePct', 'holdHours', 'settleHour', 'minPayoutCents', 'payoutAccount'], PRODUCTION['outlet.set']),
        'media.metric': cmd('A number a platform shows (followers, views…): value, or delta. Only on a registered platform.', ['outlet', 'key', 'value', 'delta'], PRODUCTION['outlet.metric']),
        'media.payout': cmd('Cash out what has cleared (held sales stay held) to the payout account.', ['outlet'], PRODUCTION['outlet.payout']),
        'media.project': cmd('A project (a video, a photo set): title, stage (idea if not said), kind, participants, deal (an agreement), notes, script.', ['title', 'stage', 'kind', 'participants', 'deal', 'notes', 'script'], PRODUCTION['project.add']),
        'media.projectUpdate': cmd('Change a project: title, priceCents, notes, script, access (ppv, subscribers, free), kind, deal, participants, stage.', ['project', 'title', 'priceCents', 'notes', 'script', 'access', 'kind', 'deal', 'participants', 'stage'], PRODUCTION['project.set']),
        'media.record': cmd('Start (on: true) or stop recording a project; starting one that does not exist adds it. Stopping logs a take and the footage on the camera that shot it.', ['on', 'project', 'title', 'kind'], PRODUCTION['project.record']),
        'media.asset': cmd('A file or note on a project: kind, label, detail.', ['project', 'kind', 'label', 'detail'], PRODUCTION['project.asset']),
        'media.release': cmd('Post a project on a platform: access (ppv, subscribers, free), priceCents, handle, title. Posting registers the account.', ['project', 'outlet', 'access', 'priceCents', 'handle', 'title'], PRODUCTION['project.release']),
        'media.sale': cmd('Sales of a released project, or on a platform: count, priceCents, memo; held for the platform\'s hold time, less its fee.', ['project', 'outlet', 'count', 'priceCents', 'memo'], PRODUCTION['sale.record']),
        'media.add': cmd('A photo, video or clip is taken: kind, title, by, shows, purpose (private, channel, other), project, on (a device or words), holder, minutes, detail.', ['kind', 'title', 'by', 'shows', 'purpose', 'project', 'on', 'holder', 'minutes', 'detail'], GALLERY['media.add']),
        'media.update': cmd('Change a photo or video: title, purpose, by, shows, detail.', ['media', 'purpose', 'title', 'by', 'shows', 'detail'], GALLERY['media.set']),
        'media.copy': cmd('Copied (or moved: move, with from) to another device or place; holder.', ['media', 'to', 'holder', 'from', 'move'], GALLERY['media.copy']),
        'media.send': cmd('Sent to someone (via text, email, airdrop, message, cable, hand, cloud; text if not said) with a caption; by text it also shows in their texts.', ['media', 'to', 'via', 'from', 'caption'], GALLERY['media.send']),
        'media.upload': cmd('Uploaded to a site, a cloud folder or a server (public). Posting for sale is media.release.', ['media', 'to', 'public'], GALLERY['media.upload']),
        'media.delete': cmd('A copy deleted (from), or every copy (all).', ['media', 'all', 'from'], GALLERY['media.delete']),
        'media.audience': cmd('A platform\'s audience model, by the campaign or by hand (off: none): discovery, reach, halfLife (hours), followRate, subRate, buyRate, churn, variance, subPriceCents, subReach, subRateSubs, subBuyRate, churnPerPost, churnFloor, churnIdle, promoViews, promoHalfLife, promoFatigue, crowding, followerFatigue, subFatigue, ppvFatigue (v1 media.js says what each does).',
            ['outlet', 'off', 'discovery', 'reach', 'halfLife', 'followRate', 'subRate', 'buyRate', 'churn', 'variance', 'subPriceCents', 'subReach', 'subRateSubs', 'subBuyRate', 'churnPerPost', 'churnFloor', 'churnIdle', 'promoViews', 'promoHalfLife', 'promoFatigue', 'crowding', 'followerFatigue', 'subFatigue', 'ppvFatigue'], AUDIENCE['audience.config'], HAND),
        'media.quality': cmd('How good a project turned out, before release: quality 0–10 (the story: 2–8, and the creator gear they own adds its points); gear: the gear points already counted (by hand).', ['project', 'quality', 'gear'], AUDIENCE['project.quality']),
        'media.kit': cmd('By hand: an item they own is creator gear (role: camera, audio or light; grade 1–10), or no longer (off).', ['item', 'role', 'grade', 'off'], AUDIENCE['kit.set'], HAND),
        'media.camera': cmd(`A camera (camera: its name; a phone is one too): placed (place) or held (holder), aimed (target, shot: ${SHOTS.join(', ')}), for a project, started (on: true) or stopped (on: false), a still (photo), or taken away (remove). A still or a clip with no project goes into the gallery (title).`,
            ['camera', 'name', 'remove', 'on', 'photo', 'holder', 'target', 'place', 'shot', 'project', 'title'], (w, p) => cameraSet(w, p, PRODUCTION['project.record'])),
        'media.cameras': { summary: 'After each turn: recording cameras log what their take captures; a handheld clip stops when its holder leaves (the engine).', schema: 1, payload: z.strictObject({}), permissions: ['system'], plan: (c: Ctx) => run(c, w => cameraPass(w)) },
        'media.marketing': cmd('A platform\'s marketing, by the campaign or by hand (off: none): known promotion sites (name, note, aliases, reach, follow, sub, buy, fatigue, limitPerWeek, accounts, account {reach, grow, decay}), default site rates, ad products (id, name, site, note, costCents, views, follow, sub, buy, halfLife; live with minutes) and post phrases ({post: [...]}, with {title}, {handle}, {site}).',
            ['outlet', 'off', 'sites', 'default', 'ads', 'phrases'], MARKETING['marketing.config'], HAND),
        'media.promo': cmd('Posts on other sites pointing to a release (the newest if not said): sites; by (agent: the posting agent, which keeps to each site\'s weekly limit; by hand, breaking it gets the account banned there for 30 days).', ['outlet', 'project', 'sites', 'by'], MARKETING['promo.run']),
        'media.social': cmd('They make an account on a promotion site: site, handle; followers by hand only.', ['site', 'handle', 'followers'], MARKETING['social.join']),
        'media.socialUpdate': cmd('A new handle on their account on a site; followers by hand only.', ['site', 'handle', 'followers'], MARKETING['social.set']),
        'media.socialLeave': cmd('They delete their account on a site; its followers are gone.', ['site'], MARKETING['social.leave']),
        'media.ads': cmd('Paid ads on a platform switched on or off, the ads that run on every release (auto), and the account that pays.', ['outlet', 'on', 'auto', 'account'], MARKETING['ads.set']),
        'media.ad': cmd('Buy one ad now for a release (the newest if not said), or for the running live show (a live ad). Paid ads must be on.', ['outlet', 'ad', 'project'], MARKETING['ad.run']),
        'media.live': cmd('They go live on a cam site: who is on camera (the player if not said), title. Going live means the account exists.', ['outlet', 'who', 'title'], LIVE['live.start']),
        'media.liveEnd': cmd('The live show ends.', [], LIVE['live.end']),
        'media.fans': cmd('A platform\'s fan simulation, by the campaign or by hand (off: none): rates and shares (v1 fans.js says what each does), variety (fresh names and lines), menu (request kinds and their prices; false: not offered), phrases (lists of lines by kind).',
            ['outlet', 'off', 'variety', 'menu', 'phrases', 'commentRate', 'dmPerSubDay', 'dmPerFollowerDay', 'requestShare', 'callShare', 'tipShare', 'tipMinCents', 'tipMaxCents', 'answerHours', 'replyBoost', 'replyBoostMax', 'replyChurnCut', 'replyChurnFull', 'shareChance', 'shareMin', 'shareMax', 'loyalPick', 'loyalBoost', 'ignoreHours', 'ignorePenalty', 'ignoreMax', 'priceGrowth', 'richShare', 'premium', 'meets', 'meetShare', 'highlights'], FAN_OPS['fans.config'], HAND),
        'media.fansRead': cmd('They open the inbox or the comments (what: all, inbox, comments): marked read.', ['what', 'outlet'], FAN_OPS['fans.read']),
        'media.comment': cmd('A comment the story quotes that the simulation has not produced (on the newest release if not said), with the reply if there is one.', ['outlet', 'project', 'id', 'user', 'kind', 'text', 'reply', 'by'], FAN_OPS['comment.add']),
        'media.commentUpdate': cmd('A comment answered (reply, by; replace to change an answer), pinned, removed or read.', ['comment', 'reply', 'replace', 'by', 'pinned', 'removed', 'read'], FAN_OPS['comment.set']),
        'media.message': cmd('A fan message the story reads out that is not in the inbox, with the reply if there is one.', ['outlet', 'user', 'text', 'reply', 'by'], FAN_OPS['message.add']),
        'media.reply': cmd('A fan message answered (text, by; replace to change an answer).', ['message', 'text', 'reply', 'replace', 'by'], FAN_OPS['message.reply']),
        'media.fanRename': cmd('By hand: a fan renamed, or merged into another fan (to); the old handle is kept on each item.', ['user', 'to', 'outlet'], FAN_OPS['fan.rename'], HAND),
        'media.focus': cmd('A comment, message or request brought into the scene (item; solo: only that conversation), or none (clear).', ['clear', 'item', 'outlet', 'solo'], FAN_OPS['fans.focus']),
        'media.dm': cmd('Someone messages a fan privately (to: a comment id or the fan\'s name); they answer later.', ['to', 'user', 'text', 'by'], FAN_OPS['fan.dm']),
        'media.block': cmd('A fan blocked (user or item; undo): their comments and messages are hidden from now on.', ['user', 'item', 'undo'], FAN_OPS['fan.block']),
        'media.fanPerson': cmd('By hand ("Meet this fan"): the character a fan\'s handle belongs to.', ['outlet', 'user', 'who'], FAN_OPS['fan.person'], HAND),
        'media.draft': cmd('Exact words someone proposes for a reply, not sent yet (clear: none).', ['item', 'clear', 'text', 'by'], FAN_OPS['fans.draft']),
        'media.offer': cmd('The channel names a price for something a fan wants (kind: video, photos, audio, message, meet; days to deliver, or hours and at for a meetup); the fan answers later.', ['outlet', 'user', 'to', 'kind', 'priceCents', 'days', 'id', 'hours', 'at', 'text', 'by'], FAN_OPS['request.offer']),
        'media.answer': cmd('A custom request answered: accept (callAt for a call or meetup), decline, or counter (priceCents: the price, per minute for a call, per hour for a meetup).', ['request', 'text', 'by', 'answer', 'callAt', 'priceCents'], FAN_OPS['request.answer']),
        'media.move': cmd('An accepted call or meetup moved (callAt) or called off (cancel), from the phone.', ['request', 'cancel', 'callAt'], FAN_OPS['request.move'], HAND),
        'media.deliver': cmd('The finished custom is sent, or the call or meetup took place (minutes): the fan pays.', ['request', 'minutes', 'project'], FAN_OPS['request.deliver']),
        'media.platform': cmd('A world, campaign or pack defines a platform anyone could use (id, name, kind: subscription, clips, tube, cam; feePct, holdHours, settleHour, minPayoutCents, priceCents, suggested, detail, audience, marketing, fans, tube, cam, about; on: switched on by default). Nothing exists in the story until it is switched on.',
            ['id', 'name', 'kind', 'on', 'feePct', 'holdHours', 'settleHour', 'minPayoutCents', 'priceCents', 'suggested', 'detail', 'audience', 'marketing', 'fans', 'tube', 'cam', 'about'], PLATFORMS['platform.define'], HAND),
        'media.channel': cmd('A campaign or by hand: its own channel on a platform (registered, handle, metrics, payoutAccount, phrases, postPhrases).', ['platform', 'registered', 'handle', 'metrics', 'payoutAccount', 'phrases', 'postPhrases'], PLATFORMS['platform.channel'], HAND),
        'media.platformOptions': cmd('The story\'s platform options, as multipliers above 0 up to 10: audience speed, fees, fan activity.', ['speed', 'fees', 'fans'], PLATFORMS['platform.config'], HAND),
        'media.platformsOn': cmd('Platforms switched on in this story (platforms: their ids); one already on is kept as it is.', ['platforms'], PLATFORMS['platform.enable'], HAND),
        'media.browse': cmd('Someone opens a tube site or searches it (search, page, who).', ['outlet', 'search', 'page', 'who'], TUBE['tube.browse']),
        'media.watch': cmd('Someone puts a video on: by its id, its title among what is on screen, or the first match for a search.', ['outlet', 'video', 'title', 'search', 'who'], TUBE['tube.watch']),
        'media.watchStop': cmd('They stop watching, or close the site.', [], TUBE['tube.stop']),
        'media.schedule': cmd('By hand: how many videos a week go up on a channel (perWeek, 0 for none), on which days (mon…sun), by what time (HH:MM), with whom (cast), with what access.', ['outlet', 'perWeek', 'days', 'time', 'cast', 'access'], POSTPLAN['post.plan'], HAND),
        'media.bank': cmd('By hand or Skip ahead: a finished video kept back for the posting schedule (remove: taken out); at each posting time still to do, the first goes up by itself.', ['outlet', 'project', 'remove'], POSTPLAN['post.bank'], HAND),
        'media.autopilot': cmd('The phone: the fan page\'s autopilot (on, paused; parts: replies, requests, bigRequests, calls, meetups, promos, ads, deals, bills as auto, ask or off; maxCents; adId; voice) and its records (queue, drop, log, tally, replied, mentioned, promoted).',
            ['on', 'paused', 'parts', 'maxCents', 'adId', 'voice', 'queue', 'drop', 'promoted', 'replied', 'mentioned', 'tally', 'log'], AUTOPILOT['autopilot.set'], HAND),
        'media.sponsor': cmd('The world or by hand: a business that sponsors creators (name; place: its shop, where store credit is spent; local, business, person who writes, category, about; minFollowers; pay: cash or credit; rate: [lo, hi] cents per follower; minCents, maxCents; deliver: {kind: photos or video, text}; days to deliver).',
            ['name', 'place', 'pay', 'rate', 'deliver', 'id', 'local', 'business', 'person', 'category', 'about', 'minFollowers', 'minCents', 'maxCents', 'days'], DEALS['sponsor.add'], HAND),
        'media.sponsorForgive': cmd('By hand: a sponsor burned by a lapsed deal is willing to work together again.', ['sponsor'], DEALS['sponsor.forgive'], HAND),
        'media.sponsorOffer': cmd('The sponsor (by the world or by hand) offers a deal by message: to whom, pay {kind, cents}, deliver, who takes part, days to deliver, respondDays, at (a later time: it arrives then), text.',
            ['sponsor', 'outlet', 'to', 'pay', 'deliver', 'at', 'id', 'respondDays', 'who', 'days', 'text'], (w, p) => { DEALS['sponsor.offer'](w, p); }, HAND),
        'media.sponsorAccept': cmd('They say yes to a sponsorship: the clock to deliver starts; store credit is theirs to spend.', ['deal'], DEALS['sponsor.accept']),
        'media.sponsorDecline': cmd('They turn a sponsorship down.', ['deal'], DEALS['sponsor.decline']),
        'media.sponsorCounter': cmd('They ask for more, once (cents): the sponsor agrees up to its ceiling, else meets them there.', ['deal', 'cents'], DEALS['sponsor.counter']),
        'media.sponsorDeliver': cmd('The sponsored post is up (project: the release it was): cash is paid now.', ['deal', 'project'], DEALS['sponsor.deliver']),
        'media.kitOffer': cmd('The world or by hand: a thing on a shop\'s price list is creator gear (role: camera, audio or light; grade 1–10), or no longer (off).', ['place', 'item', 'role', 'grade', 'off'], KIT_BUY['kit.offer'], HAND),
        'media.buy': cmd('Someone buys something off a price list (item as listed; place: the shop, else where the player is; qty; owner; account): store credit there pays first, the account the rest; gear joins their kit.', ['item', 'place', 'qty', 'owner', 'account'], KIT_BUY['kit.buy']),
        'media.kitClaim': cmd('The engine: gear just bought now exists as an item and joins their kit.', ['item', 'name', 'owner'], KIT_BUY['kit.claim'], ['system']),
        'media.pass': {
            summary: 'Time passes: held sales clear and are paid out (the engine, when the clock moves).', schema: 1, payload: z.strictObject({ from: Time, to: Time }), permissions: ['system'],
            plan: (c: Ctx, p: { from: string; to: string }) => run(c, w => { settleOutlets(w, p.from, p.to); runBank(w, p.from, p.to); simulateAudience(w, p.from, p.to); socialPass(w, p.from, p.to); runDeals(w, p.from, p.to); tubePass(w); livePass(w, p.from, p.to); }),
        },
    },
    events: { 'media.changed': { summary: 'Outlets, projects or the gallery changed (by record).', data: z.record(z.string(), z.unknown()), reduce: (s, d: Record<string, unknown>) => applyPatch(s, d) } },
    selectors: {
        state: s => s, outlets: s => Object.values(s.outlets), projects: s => Object.values(s.projects), media: s => Object.values(s.media),
        busy: s => Object.values(s.outlets).some(o => o.receipts.some(r => !r.paid)) || audienceBusy(s) || socialBusy(s) || s.live !== null || s.browsing !== null || s.watching !== null || postBusy(s) || dealsBusy(s),
    },
    hooks: [
        { on: 'clock.advanced', summary: 'Held sales clear as time passes.', react: (c, d: { minutes: number }) => { if (d.minutes <= 0 || !c.read.select<boolean>('media', 'busy')) return []; const to = c.read.select<string>('clock', 'at'); return [op('media.pass', { from: addMinutes(to, -d.minutes), to })]; } },
        { on: 'item.created', summary: 'Gear just bought joins their kit.', react: (c, d: { id: string; name: string; owner: string | null }) => (c.read.select<{ kitPending: Array<{ name: string; owner: string }> }>('media', 'state').kitPending.some(k => k.name === d.name && k.owner === d.owner) ? [op('media.kitClaim', { item: d.id, name: d.name, owner: d.owner ?? '' })] : []) },
        { on: 'clock.set', summary: 'Held sales clear as time passes.', react: (c, d: { minute: number; from: number }) => (d.minute > d.from && c.read.select<boolean>('media', 'busy') ? [op('media.pass', { from: addMinutes(c.read.select<string>('clock', 'start'), d.from), to: c.read.select<string>('clock', 'at') })] : []) },
    ],
    invariants: s => [
        ...Object.entries(s.outlets).filter(([k, o]) => k !== o.id).map(([k]) => `outlet ${k} is filed under the wrong id`),
        ...Object.values(s.projects).filter(p => p.release && !s.outlets[p.release.outlet]).map(p => `project ${p.id} is released on a missing outlet`),
        ...Object.values(s.media).filter(m => m.project && !s.projects[m.project]).map(m => `media ${m.id} belongs to a missing project`),
    ],
    modelView: s => ({ outlets: Object.values(s.outlets).map(o => ({ id: o.id, name: o.name, registered: o.registered })), projects: Object.values(s.projects).map(p => ({ id: p.id, title: p.title, stage: p.stage })) }), modelFields: ['outlets', 'projects'],
    examples: [
        { name: 'a fan site', ops: [op('media.outlet', { name: 'Fansite', feePct: 20, holdHours: 24 })], expect: 'ok' },
        { name: 'platforms come from the campaign', role: 'model', ops: [op('media.outlet', { name: 'Fansite' })], expect: 'forbidden' },
        { name: 'a video idea', role: 'model', ops: [op('media.project', { title: 'Beach day' })], expect: 'ok' },
        { name: 'posted at $12', setup: [op('media.outlet', { name: 'Fansite' }), op('media.project', { title: 'Beach day' })], ops: [op('media.release', { project: 'Beach day', outlet: 'Fansite', priceCents: 1200 })], expect: 'ok' },
        { name: 'a photo on Sam\'s phone', setup: [op('actor.create', { name: 'Sam' })], ops: [op('media.add', { kind: 'photo', title: 'Sunset', by: 'Sam' })], expect: 'ok' },
        { name: 'no such photo', ops: [op('media.delete', { media: 'Sunset', all: true })], expect: 'not_found' },
        { name: 'Fansite registered', setup: [op('media.outlet', { name: 'Fansite' })], ops: [op('media.outletUpdate', { outlet: 'Fansite', registered: true, handle: '@robin' })], expect: 'ok' },
        { name: '120 followers', setup: [op('media.outlet', { name: 'Fansite', registered: true })], ops: [op('media.metric', { outlet: 'Fansite', key: 'followers', value: 120 })], expect: 'ok' },
        { name: 'nothing has cleared', setup: [op('media.outlet', { name: 'Fansite' })], ops: [op('media.payout', { outlet: 'Fansite' })], expect: 'refused' },
        { name: 'the script', setup: [op('media.project', { title: 'Beach day' })], ops: [op('media.projectUpdate', { project: 'Beach day', script: 'a walk, a swim' })], expect: 'ok' },
        { name: 'rolling', setup: [op('media.project', { title: 'Beach day' })], ops: [op('media.record', { project: 'Beach day', on: true })], expect: 'ok' },
        { name: 'the edit', setup: [op('media.project', { title: 'Beach day' })], ops: [op('media.asset', { project: 'Beach day', kind: 'edit', label: 'Rough cut' })], expect: 'ok' },
        { name: 'three sold', setup: [op('media.outlet', { name: 'Fansite', priceCents: 900 })], ops: [op('media.sale', { outlet: 'Fansite', count: 3 })], expect: 'ok' },
        { name: 'renamed', setup: [op('actor.create', { name: 'Sam' }), op('media.add', { title: 'Sunset', by: 'Sam' })], ops: [op('media.update', { media: 'Sunset', title: 'Sunset at the pier' })], expect: 'ok' },
        { name: 'onto a thumb drive', setup: [op('actor.create', { name: 'Sam' }), op('media.add', { title: 'Sunset', by: 'Sam' })], ops: [op('media.copy', { media: 'Sunset', to: 'a thumb drive' })], expect: 'ok' },
        { name: 'nobody sends to themselves', setup: [op('actor.create', { name: 'Sam' }), op('media.add', { title: 'Sunset', by: 'Sam' })], ops: [op('media.send', { media: 'Sunset', to: 'Sam', via: 'airdrop' })], expect: 'refused' },
        { name: 'to the cloud', setup: [op('actor.create', { name: 'Sam' }), op('media.add', { title: 'Sunset', by: 'Sam' })], ops: [op('media.upload', { media: 'Sunset', to: 'Cloud folder' })], expect: 'ok' },
        { name: 'a slow-burning audience', setup: [op('media.outlet', { name: 'Fansite' })], ops: [op('media.audience', { outlet: 'Fansite', discovery: 50, halfLife: 72 })], expect: 'ok' },
        { name: 'a strong video', role: 'model', setup: [op('media.project', { title: 'Beach day' })], ops: [op('media.quality', { project: 'Beach day', quality: 7 })], expect: 'ok' },
        { name: 'the story never grades gear', role: 'model', ops: [op('media.kit', { item: 'Camera', role: 'camera', grade: 8 })], expect: 'forbidden' },
        { name: 'a phone on the shelf, rolling', setup: [op('place.create', { name: 'Kitchen' }, 2), op('actor.create', { name: 'Sam' })], ops: [op('media.camera', { camera: 'Phone', place: 'Kitchen', target: 'Sam', on: true })], expect: 'ok' },
        { name: 'only the engine runs the camera pass', ops: [op('media.cameras', {})], expect: 'forbidden' },
        { name: 'two forums known', setup: [op('media.outlet', { name: 'Fansite' })], ops: [op('media.marketing', { outlet: 'Fansite', sites: [{ name: 'Forum A', reach: 2 }, { name: 'Forum B', buy: 3 }] })], expect: 'ok' },
        { name: 'nothing to promote', setup: [op('media.outlet', { name: 'Fansite', registered: true })], ops: [op('media.promo', { outlet: 'Fansite', sites: ['Forum A'] })], expect: 'refused' },
        { name: 'an account on a forum', ops: [op('media.social', { site: 'Forum A', handle: '@sam' })], expect: 'ok' },
        { name: 'a new handle', setup: [op('media.social', { site: 'Forum A', handle: '@sam' })], ops: [op('media.socialUpdate', { site: 'Forum A', handle: '@samr' })], expect: 'ok' },
        { name: 'account deleted', setup: [op('media.social', { site: 'Forum A' })], ops: [op('media.socialLeave', { site: 'Forum A' })], expect: 'ok' },
        { name: 'no ad options', setup: [op('media.outlet', { name: 'Fansite' })], ops: [op('media.ads', { outlet: 'Fansite', on: true })], expect: 'refused' },
        { name: 'ads are off', setup: [op('media.outlet', { name: 'Fansite' }), op('media.marketing', { outlet: 'Fansite', ads: [{ id: 'boost', name: 'Boost', costCents: 500, views: 100 }] })], ops: [op('media.ad', { outlet: 'Fansite', ad: 'boost' })], expect: 'refused' },
        { name: 'not a cam site', setup: [op('media.outlet', { name: 'Fansite' })], ops: [op('media.live', { outlet: 'Fansite' })], expect: 'refused' },
        { name: 'nobody is live', ops: [op('media.liveEnd', {})], expect: 'refused' },
        { name: 'fans on the fan site', setup: [op('media.outlet', { name: 'Fansite' })], ops: [op('media.fans', { outlet: 'Fansite', commentRate: 0.05 })], expect: 'ok' },
        { name: 'no fans anywhere', ops: [op('media.fansRead', {})], expect: 'refused' },
        { name: 'nothing released to comment on', setup: [op('media.outlet', { name: 'Fansite' }), op('media.fans', { outlet: 'Fansite' })], ops: [op('media.comment', { text: 'love it' })], expect: 'refused' },
        { name: 'a quoted message, answered', setup: [op('media.outlet', { name: 'Fansite' }), op('media.fans', { outlet: 'Fansite' })], ops: [op('media.message', { user: 'quietfan', text: 'Hi!', reply: 'Hi back' })], expect: 'ok' },
        { name: 'no such comment', setup: [op('media.outlet', { name: 'Fansite' }), op('media.fans', { outlet: 'Fansite' })], ops: [op('media.commentUpdate', { comment: 'c9', pinned: true })], expect: 'not_found' },
        { name: 'no such message', setup: [op('media.outlet', { name: 'Fansite' }), op('media.fans', { outlet: 'Fansite' })], ops: [op('media.reply', { message: 'm9', text: 'Thanks' })], expect: 'not_found' },
        { name: 'renamed', setup: [op('media.outlet', { name: 'Fansite' }), op('media.fans', { outlet: 'Fansite' }), op('media.message', { user: 'quietfan', text: 'Hi!' })], ops: [op('media.fanRename', { user: 'quietfan', to: 'quiet_fan' })], expect: 'ok' },
        { name: 'on the table', setup: [op('media.outlet', { name: 'Fansite' }), op('media.fans', { outlet: 'Fansite' }), op('media.message', { user: 'quietfan', text: 'Hi!' })], ops: [op('media.focus', { item: 'quietfan' })], expect: 'ok' },
        { name: 'a private hello', setup: [op('media.outlet', { name: 'Fansite' }), op('media.fans', { outlet: 'Fansite' }), op('media.message', { user: 'quietfan', text: 'Hi!' })], ops: [op('media.dm', { to: 'quietfan', text: 'Thanks for writing' })], expect: 'ok' },
        { name: 'blocked', setup: [op('media.outlet', { name: 'Fansite' }), op('media.fans', { outlet: 'Fansite' }), op('media.message', { user: 'creep', text: 'Where do you live?' })], ops: [op('media.block', { user: 'creep' })], expect: 'ok' },
        { name: 'the fan is Robin', setup: [op('actor.create', { name: 'Robin' }), op('media.outlet', { name: 'Fansite' }), op('media.fans', { outlet: 'Fansite' })], ops: [op('media.fanPerson', { user: 'quietfan', who: 'Robin' })], expect: 'ok' },
        { name: 'words for later', setup: [op('media.outlet', { name: 'Fansite' }), op('media.fans', { outlet: 'Fansite' }), op('media.message', { user: 'quietfan', text: 'Hi!' })], ops: [op('media.draft', { item: 'quietfan', text: 'Hi, thank you!' })], expect: 'ok' },
        { name: 'a $40 photo set', setup: [op('media.outlet', { name: 'Fansite' }), op('media.fans', { outlet: 'Fansite' }), op('media.message', { user: 'quietfan', text: 'Do you do photo sets?' })], ops: [op('media.offer', { user: 'quietfan', kind: 'photos', priceCents: 4000 })], expect: 'ok' },
        { name: 'no such request', setup: [op('media.outlet', { name: 'Fansite' }), op('media.fans', { outlet: 'Fansite' })], ops: [op('media.answer', { request: 'm9', answer: 'accept' })], expect: 'not_found' },
        { name: 'the story never moves a booking', role: 'model', ops: [op('media.move', { request: 'm9', cancel: true })], expect: 'forbidden' },
        { name: 'nothing to deliver', setup: [op('media.outlet', { name: 'Fansite' }), op('media.fans', { outlet: 'Fansite' })], ops: [op('media.deliver', { request: 'm9' })], expect: 'not_found' },
        { name: 'a cam site anyone could use', ops: [op('media.platform', { id: 'camsite', name: 'CamSite', kind: 'cam', feePct: 40 })], expect: 'ok' },
        { name: 'their channel there', setup: [op('media.platform', { id: 'camsite', name: 'CamSite', kind: 'cam' })], ops: [op('media.channel', { platform: 'camsite', handle: '@sam', registered: true })], expect: 'ok' },
        { name: 'audiences twice as fast', ops: [op('media.platformOptions', { speed: 2 })], expect: 'ok' },
        { name: 'switched on', setup: [op('media.platform', { id: 'camsite', name: 'CamSite', kind: 'cam' })], ops: [op('media.platformsOn', { platforms: ['camsite'] })], expect: 'ok' },
        { name: 'no tube site', ops: [op('media.browse', { search: 'cooking' })], expect: 'not_found' },
        { name: 'nothing to watch', ops: [op('media.watch', { search: 'cooking' })], expect: 'not_found' },
        { name: 'screen off', ops: [op('media.watchStop', {})], expect: 'ok' },
        { name: 'three a week', setup: [op('actor.create', { name: 'Sam' }), op('media.outlet', { name: 'Fansite' })], ops: [op('media.schedule', { outlet: 'Fansite', perWeek: 3, cast: ['Sam'] })], expect: 'ok' },
        { name: 'two days for three videos', setup: [op('actor.create', { name: 'Sam' }), op('media.outlet', { name: 'Fansite' })], ops: [op('media.schedule', { outlet: 'Fansite', perWeek: 3, days: ['mon', 'fri'], cast: ['Sam'] })], expect: 'refused' },
        { name: 'filmed ahead', setup: [op('media.outlet', { name: 'Fansite' }), op('media.project', { title: 'Morning' })], ops: [op('media.bank', { outlet: 'Fansite', project: 'Morning' })], expect: 'ok' },
        { name: 'autopilot on, calls by asking', ops: [op('media.autopilot', { on: true, parts: { calls: 'ask' } })], expect: 'ok' },
        { name: 'meetups are never automatic', ops: [op('media.autopilot', { parts: { meetups: 'auto' } })], expect: 'refused' },
        { name: 'a tea shop that sponsors creators', setup: [op('place.create', { name: 'Leaf & Cup' }, 2)], ops: [op('media.sponsor', { name: 'Leaf & Cup', place: 'Leaf & Cup', minFollowers: 100 })], expect: 'ok' },
        { name: 'credit needs a shop', ops: [op('media.sponsor', { name: 'BrandCo', pay: 'credit' })], expect: 'refused' },
        { name: 'nothing to forgive', setup: [op('media.sponsor', { name: 'BrandCo' })], ops: [op('media.sponsorForgive', { sponsor: 'BrandCo' })], expect: 'refused' },
        { name: 'an offer by message', setup: [op('actor.create', { name: 'Sam' }), op('media.outlet', { name: 'Fansite' }), op('media.sponsor', { name: 'BrandCo' })], ops: [op('media.sponsorOffer', { sponsor: 'BrandCo', to: 'Sam', pay: { kind: 'cash', cents: 30000 } })], expect: 'ok' },
        { name: 'no deal to accept', ops: [op('media.sponsorAccept', { deal: 'BrandCo' })], expect: 'not_found' },
        { name: 'no deal to decline', ops: [op('media.sponsorDecline', { deal: 'BrandCo' })], expect: 'not_found' },
        { name: 'no deal to haggle', ops: [op('media.sponsorCounter', { deal: 'BrandCo', cents: 50000 })], expect: 'not_found' },
        { name: 'no deal to deliver', ops: [op('media.sponsorDeliver', { deal: 'BrandCo', project: 'Tea' })], expect: 'not_found' },
        { name: 'a ring light on the list is gear', setup: [op('place.create', { name: 'Camera Shop' }, 2)], ops: [op('media.kitOffer', { place: 'Camera Shop', item: 'Ring light', role: 'light', grade: 6 })], expect: 'ok' },
        { name: 'not on the list', setup: [op('place.create', { name: 'Camera Shop' }, 2)], ops: [op('media.buy', { item: 'Ring light', place: 'Camera Shop' })], expect: 'not_found' },
        { name: 'only the engine claims gear', ops: [op('media.kitClaim', { item: 'x', name: 'Ring light', owner: 'Sam' })], expect: 'forbidden' },
        { name: 'only the engine passes time', ops: [op('media.pass', { from: '2026-01-01T09:00:00', to: '2026-01-01T10:00:00' })], expect: 'forbidden' },
    ],
};
