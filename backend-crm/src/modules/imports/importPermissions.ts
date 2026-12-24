import type { AuthUser } from '../../types/user.types.js';
import { assertPermission, type PermissionModule } from '../shared/accessControl.js';
import type { ImportEntity } from './import.processor.js';
import type { ImportMatchBy } from './importMatch.js';

/** The Admin › Roles module each import entity fills. */
export const IMPORT_PERMISSION_MODULE: Record<ImportEntity, PermissionModule> = {
    organizations: 'organizations',
    contacts: 'contacts',
    products: 'products',
    leads: 'leads',
    opportunities: 'opportunities',
    tickets: 'tickets',
    quotations: 'quotations',
    contracts: 'contracts',
    referrals: 'referrals',
    activities: 'activities',
    'sub-opportunities': 'sub-opportunities',
    documents: 'documents',
};

/**
 * Admin › Roles: the module's Import permission; Create when rows may add records (every add import, and an update
 * import with "Also add rows that match no record"); Edit for an update import (DAT-04 PR B; each matched record's own
 * edit access is checked by the matching and the module's service). A preview needs what its import would.
 */
export function assertImportPermissions(user: AuthUser, entity: ImportEntity, body: { match?: { by: ImportMatchBy; addUnmatched?: boolean } }): void {
    const module = IMPORT_PERMISSION_MODULE[entity];
    assertPermission(user, module, 'import');
    if (!body.match || body.match.addUnmatched) assertPermission(user, module, 'create');
    if (body.match) assertPermission(user, module, 'edit');
}
