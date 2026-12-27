// SQLite storage (ADR-0004): one writer connection per server, WAL, full sync. Repositories arrive in P04.
export const PRAGMAS = ['journal_mode = WAL', 'synchronous = FULL', 'foreign_keys = ON', 'busy_timeout = 5000'] as const;
