// The web app's API calls (framework-free, ADR-0005). Every call names the protocol; writes carry the session's
// CSRF token. Responses are checked against the shared contracts.
import { StoryWorldView, MergeView, Capabilities, AccountList, AccountView, ModelSettingsView, ServerState, type ModelConnection, PreferencesView, type PreferencesPatch, CorrectionChoices, CorrectionPreview, ReviewPreview, type Correction, AiView, type AiSettingsBody, type CardPreview, type CastView, type ChangeItem, type GivenView, type LibraryItem, type LibraryList, type LibraryVersions, type SaveItem, type ChangeStory, type CreateStory, FileCheck, AroundView, SkipState, Backup, BackupList, BranchDiff, BranchList, LineRevisions, ImportReceipt, PROTOCOL, ErrorBody, JournalView, MapView, RoutesView, LivedPage, Me, ModuleCatalog, Note, PagesView, PersonView, PhoneView, ReviewItem, StoryList, StorySummary, ThingList, ThingView, TiesView, type LivedQuery, type SaveNote, type SignIn } from '@cn2/contracts';
import { z } from 'zod';

export class ApiError extends Error {
    status: number;
    body: (ErrorBody & Record<string, unknown>) | null;
    constructor(status: number, body: (ErrorBody & Record<string, unknown>) | null) {
        super(body?.message ?? `HTTP ${status}`);
        this.status = status;
        this.body = body;
    }
}

let csrf = '';
export const setCsrf = (token: string) => { csrf = token; };

export async function call<T>(method: string, path: string, schema: z.ZodType<T> | null, body?: unknown, idempotencyKey?: string, account?: string, signal?: AbortSignal): Promise<T> {
    const headers: Record<string, string> = { 'x-cn2-protocol': `${PROTOCOL.major}.${PROTOCOL.minor}` };
    if (account) headers['x-cn2-account'] = account;
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (method !== 'GET' && csrf) headers['x-cn2-csrf'] = csrf;
    if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
    const r = await fetch(`/api/v2${path}`, { method, headers, ...(signal ? { signal } : {}), credentials: 'same-origin', ...(body !== undefined ? { body: body instanceof Blob ? body : JSON.stringify(body) } : {}) });
    if (r.status === 426) { location.reload(); throw new ApiError(426, null); }
    const json: unknown = r.status === 204 ? null : await r.json().catch(() => null);
    if (!r.ok) {
        const parsed = ErrorBody.passthrough().safeParse(json);
        throw new ApiError(r.status, parsed.success ? (parsed.data as ErrorBody & Record<string, unknown>) : null);
    }
    return schema ? schema.parse(json) : (json as T);
}

export const me = () => call('GET', '/me', Me);
export const capabilities = () => call('GET', '/capabilities', Capabilities);
export const signIn = async (input: SignIn) => { const m = await call('POST', '/sessions', Me, input); setCsrf(m.csrf); return m; };
export const signOut = () => call('DELETE', '/sessions/current', null);
export const listStories = () => call('GET', '/stories', StoryList);
export const moduleCatalog = () => call('GET', '/modules', ModuleCatalog);
/** The key: asked again after a lost answer, it is the same story. */
export const createStory = (x: Partial<CreateStory> & { title: string }, key: string) => call('POST', '/stories', StorySummary, x, key);
export const changeStory = (id: string, x: ChangeStory) => call('PATCH', `/stories/${id}`, StorySummary, x);
export const deleteStory = (id: string, title: string) => call('DELETE', `/stories/${id}`, null, { title });
export const listWorlds = () => call('GET', '/worlds', z.object({ worlds: z.array(z.object({ id: z.string(), name: z.string() })) }));
export const makeWorld = (name: string) => call('POST', '/worlds', z.object({ id: z.string(), name: z.string() }), { name });
export const pauseWorld = (id: string, paused: boolean) => call('POST', `/worlds/${id}/pause`, null, { paused });
/** How a story stands to the world it shares; what a change of that would do; and the changes. */
export const storyWorld = (storyId: string) => call('GET', `/stories/${storyId}/world`, StoryWorldView);
export const joinWorld = (storyId: string, x: { worldId: string; mode: 'shared' | 'readonly' | 'alternate'; writer: string | null; from?: 'now' | 'start' }) => call('PUT', `/stories/${storyId}/world`, null, x);
export const leaveWorld = (storyId: string, takeBack: boolean) => call('POST', `/stories/${storyId}/world/leave`, null, { takeBack });
export const previewMerge = (storyId: string) => call('GET', `/stories/${storyId}/world/merge`, MergeView);
export const mergeWorld = (storyId: string, x: { expectedHead: string; revision: number; settle: Record<string, 'mine' | 'theirs'> }) => call('POST', `/stories/${storyId}/world/merge`, null, x);
export const checkStoryFile = (file: File) => call('POST', '/stories/import/check', FileCheck, file);
/** Where the browser downloads a story's file from. */
export const exportPath = (storyId: string) => `/api/v2/stories/${storyId}/export`;
/** The file goes as it is; the server reads and checks it. */
export const importStory = (file: File, key: string) => call('POST', '/stories/import', ImportReceipt, file, key);
export const listBackups = () => call('GET', '/admin/backups', BackupList);
export const makeBackup = (key: string) => call('POST', '/admin/backups', Backup, undefined, key);
export const readPreferences = () => call('GET', '/me/preferences', PreferencesView);
export const savePreferences = (x: PreferencesPatch) => call('PATCH', '/me/preferences', PreferencesView, x);
export const changePassword = (current: string, password: string) => call('PUT', '/me/password', null, { current, password });
export const endOthers = () => call('DELETE', '/sessions/others', null);
export const readAccounts = () => call('GET', '/admin/accounts', AccountList);
export const addAccount = (name: string, password: string) => call('POST', '/admin/accounts', AccountView, { name, password });
export const changeAccount = (id: string, x: { admin?: boolean; closed?: boolean; password?: string }) => call('PATCH', `/admin/accounts/${id}`, AccountView, x);
export const readServer = () => call('GET', '/admin/server', ServerState);
export type ModelSettings = ModelSettingsView;
export type Connection = ModelConnection & { hasKey?: boolean };
export const modelSettings = () => call('GET', '/admin/models', ModelSettingsView);
/** A key goes in and never comes out: '' forgets it, undefined leaves it. */
export const saveConnection = (connection: ModelConnection, key?: string) => call('PUT', '/admin/models/connections', null, { connection, ...(key === undefined ? {} : { key }) });
export const removeConnection = (id: string) => call('DELETE', `/admin/models/connections/${encodeURIComponent(id)}`, null);
export const assignModels = (assignments: ModelSettingsView['assignments'], routing?: ModelSettingsView['routing'], routingRevision?:number) => call('PUT', '/admin/models/assignments', null, { assignments, routing, routingRevision });
export const setLimits = (limits: ModelSettingsView['limits']) => call('PUT', '/admin/models/limits', null, { limits });
export const pauseModels = (paused: ModelSettingsView['paused']) => call('PUT', '/admin/models/pause', null, { paused });
const Reviews = z.object({ reviews: z.array(ReviewItem) });
/** What a decision would change now, and what a correction would: in words. */
export const previewReview = (storyId: string, id: string, expectedHead: string) => call('POST', `/stories/${storyId}/reviews/${id}/preview`, ReviewPreview, { expectedHead });
export const previewCorrection = (storyId: string, x: Correction) => call('POST', `/stories/${storyId}/corrections/preview`, CorrectionPreview, x);
export const readChoices = (storyId: string, thing: string) => call('GET', `/stories/${storyId}/corrections/things/${encodeURIComponent(thing)}`, CorrectionChoices);
export const readAgain = (storyId: string, line: string) => call('POST', `/stories/${storyId}/lines/${line}/track`, null);
/** One thing as the player's character may know it; a 404 when they cannot. */
export const readThing = (storyId: string, id: string) => call('GET', `/stories/${storyId}/things/${encodeURIComponent(id)}`, ThingView);
/** Everything they can tell about, and someone as they know them. */
export const readThings = (storyId: string) => call('GET', `/stories/${storyId}/things`, ThingList);
export const readPerson = (storyId: string, id: string) => call('GET', `/stories/${storyId}/people/${encodeURIComponent(id)}`, PersonView);
/** The character's phone; `phone` is null when the story has none. */
export const readPhone = (storyId: string) => call('GET', `/stories/${storyId}/phone`, PhoneView);
/** The pages the character runs, and their bank. */
export const readPages = (storyId: string) => call('GET', `/stories/${storyId}/pages`, PagesView);
export const readTies = (storyId: string) => call('GET', `/stories/${storyId}/relationships`, TiesView);
/** The journal, a stretch of its entries, and this account's own notes (the id is made here, so that asking again saves once). */
export const readJournal = (storyId: string) => call('GET', `/stories/${storyId}/journal`, JournalView);
export const readLived = (storyId: string, q: Partial<LivedQuery>) => call('GET', `/stories/${storyId}/journal/entries?${new URLSearchParams(Object.entries(q).flatMap(([k, v]) => (v === undefined || v === '' ? [] : [[k, String(v)]])))}`, LivedPage);
/** The places the character has found, and the ways to one of them with whoever comes along. */
export const readMap = (storyId: string) => call('GET', `/stories/${storyId}/map`, MapView);
export const readRoutes = (storyId: string, to: string, others: readonly string[]) => call('GET', `/stories/${storyId}/map/routes?${new URLSearchParams({ to, with: others.join(',') })}`, RoutesView);
/** The world as the character can know it; what is followed and what was seen are this account's. */
export const readAround = (storyId: string) => call('GET', `/stories/${storyId}/around`, AroundView);
export const setAround = (storyId: string, x: { follow?: { key: string; on: boolean }; seen?: string[] }) => call('PUT', `/stories/${storyId}/around`, AroundView, x);
export const readSkip = (storyId: string) => call('GET', `/stories/${storyId}/skip`, SkipState);
export const startSkip = (storyId: string, x: { commandId: string; expectedHead: string; to: string; pages: boolean }) => call('POST', `/stories/${storyId}/skip`, SkipState, x);
export const stopSkip = (storyId: string) => call('POST', `/stories/${storyId}/skip/stop`, SkipState, {});
export const saveNote = (storyId: string, id: string, note: SaveNote) => call('PUT', `/stories/${storyId}/notes/${id}`, Note, note);
export const deleteNote = (storyId: string, id: string) => call('DELETE', `/stories/${storyId}/notes/${id}`, null);
/** A line's texts on this branch, oldest first. */
export const versionsOf = async (storyId: string, line: string) => (await call('GET', `/stories/${storyId}/lines/${line}/revisions`, LineRevisions)).revisions;
/** The story's branches in the order they were made; naming one or putting it away answers with the new list. */
export const listBranches = async (storyId: string) => (await call('GET', `/stories/${storyId}/branches`, BranchList)).branches;
export const updateBranch = async (storyId: string, branch: string, change: { name?: string | null; archived?: boolean }) => (await call('PUT', `/stories/${storyId}/branches/${branch}`, BranchList, change)).branches;
export const compareBranch = (storyId: string, branch: string) => call('GET', `/stories/${storyId}/branches/${branch}/compare`, BranchDiff);
/** What waits for the owner; a 404 for anyone else. */
export const reviewsOf = async (storyId: string) => (await call('GET', `/stories/${storyId}/reviews`, Reviews)).reviews;
/** The account's cards, personas and presets. Saving names the version it was written over: a 409 brings the newer one. */
export const readLibrary = () => call<LibraryList>('GET', '/library', null);
export const libraryVersions = (id: string) => call<LibraryVersions>('GET', `/library/${id}/versions`, null);
export const saveItem = (id: string, x: SaveItem) => call<LibraryItem>('PUT', `/library/${id}`, null, x);
export const changeItem = (id: string, x: ChangeItem) => call<LibraryItem>('PATCH', `/library/${id}`, null, x);
export const deleteItem = (id: string) => call('DELETE', `/library/${id}`, null);
/** Where people in a story were written from, and what a card would write. Its owner only. */
export const readCast = (storyId: string) => call<CastView>('GET', `/stories/${storyId}/cast`, null);
export const previewCard = (storyId: string, x: { card: string; version: number; who: string | null; expectedHead: string }) => call<CardPreview>('POST', `/stories/${storyId}/cast/preview`, null, x);
/** How a story is told, and what a reply was given to write from (null: what the next one would be). */
export const readAi = (storyId: string) => call('GET', `/stories/${storyId}/ai`, AiView);
export const saveAi = (storyId: string, x: z.infer<typeof AiSettingsBody>) => call('PUT', `/stories/${storyId}/ai`, null, x);
export const usePreset = (storyId: string, preset: { id: string; version: number } | null) => call('PUT', `/stories/${storyId}/ai/preset`, null, { preset });
export const readGiven = (storyId: string, line: string | null) => call<GivenView>('GET', `/stories/${storyId}/given${line ? `?line=${line}` : ''}`, null);

export const templates = () => call<import('@cn2/contracts').WorldIndex>('GET', '/templates', null);
export const template = (id: string, version?: number) => call<import('@cn2/contracts').WorldEdition>('GET', `/templates/${id}${version ? '?version=' + version : ''}`, null);
export const saveTemplate = (id: string, base: number, body: import('@cn2/contracts').WorldTemplate) => call<import('@cn2/contracts').WorldEdition>('PUT', `/templates/${id}`, null, { base, body });

export const studio = () => call<import('@cn2/contracts').StudioIndex>('GET', '/studio', null);
export const edition = (id: string, version: number) => call<import('@cn2/contracts').Edition>('GET', `/studio/${id}?version=${version}`, null);
export const publicPackage = (id: string, version: number) => call<import('@cn2/contracts').Package>('GET', `/studio/${id}?version=${version}&file=public`, null);
export const stage = (input: import('@cn2/contracts').StudioRequest) => call<import('@cn2/contracts').StudioResult>('POST', '/studio', null, input);
