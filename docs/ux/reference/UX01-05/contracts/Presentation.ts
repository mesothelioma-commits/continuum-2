// Illustrative vocabulary for design review. Adapt to the project's generated types.
export type EntityId = string
export type Action = 'inspect' | 'source' | 'use' | 'lend' | 'move'
export type VisibleItem = Readonly<{
  id: EntityId
  label: string
  ownerLabel?: string
  holderLabel?: string
  allowed: readonly Action[]
  sourceRef?: string
}>
export type View = Readonly<{
  scopeEpoch: string
  storyId: string
  head: string
  items: readonly VisibleItem[]
}>
export type LocalAction = { kind: 'inspect' | 'source'; id: EntityId }
export type Request = {
  kind: 'use' | 'lend' | 'move'
  id: EntityId
  target?: EntityId
}
export type Outcome =
  | { kind: 'saved'; head: string; duplicate: boolean }
  | { kind: 'pending' | 'uncertain'; receiptRef: string }
  | { kind: 'stale' | 'refused' | 'unavailable'; message: string }
export interface HostAdapter {
  // Implemented by the trusted shell. Never expose the adapter object to imported data.
  view(): View
  observe(change: (authorized: View) => void): () => void
  open(intent: LocalAction): void
  // Host validates scope, authority, target and revision. It owns confirmation and IDs.
  request(intent: Request, renderedHead: string, scopeEpoch: string): Promise<Outcome>
  defaultView(): void
}
