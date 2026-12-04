/**
 * Record merge (admin plan DAT-02, Jira CRM-260; docs/system-design.md §3.11): the modules whose records can be merged,
 * and so the modules the duplicate finder lists groups for. A record only merges with a record of its own module.
 * Other modules come later by adding a merge adapter (DAT-02 PR 2).
 */
export const MERGE_MODULES = ['leads', 'contacts', 'organizations'] as const;
export type MergeModule = (typeof MERGE_MODULES)[number];

export const isMergeModule = (value: unknown): value is MergeModule => typeof value === 'string' && (MERGE_MODULES as readonly string[]).includes(value);
