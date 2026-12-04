import type { MergeModule } from '../recordMerge.modules.js';
import { contactMergeAdapter } from './contact.merge.js';
import { leadMergeAdapter } from './lead.merge.js';
import { organizationMergeAdapter } from './organization.merge.js';
import type { MergeAdapter } from './types.js';

/**
 * The merge adapter of each module. Kept apart from `recordMerge.modules.ts` (which the duplicate rules import) so the
 * module services the adapters import don't load in a cycle.
 */
export const MERGE_ADAPTERS: Record<MergeModule, MergeAdapter> = {
    leads: leadMergeAdapter,
    contacts: contactMergeAdapter,
    organizations: organizationMergeAdapter,
};

export type { MergeAdapter, MergeRow } from './types.js';
