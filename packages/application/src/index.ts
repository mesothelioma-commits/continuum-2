// Use cases and the ports they need. Adapters (persistence, intelligence, the HTTP server) implement the ports;
// use cases never reach past them.
export type { Context } from '@cn2/core';

export interface Clock { now(): Date }
export interface Ids { next(): string }

/** A storage health probe for readiness (P03.2). */
export interface StorageProbe { check(): Promise<{ ok: boolean; detail?: string }> }
