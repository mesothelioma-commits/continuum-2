// Context assembly and provider orchestration (ADR-0001: any provider or local service through adapters).
// Provider adapters arrive in P08; P03.3 adds the mock provider.
export type ProviderKind = 'mock' | 'api' | 'local';
