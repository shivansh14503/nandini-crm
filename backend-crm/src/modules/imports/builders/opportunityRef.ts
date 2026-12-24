import type { TransactionClient } from '../../../config/prisma.js';
import type { AuthUser } from '../../../types/user.types.js';
import { HttpError } from '../../../utils/httpError.js';
import type { ModuleFieldConfig } from '../../form-configs/customFieldValidator.js';
import { buildAccessScopeWhere, type PermissionModule } from '../../shared/accessControl.js';
import { onlyMatch } from './quotations.values.js';

/** The rows of a module kept on an opportunity (sub-opportunities, documents): which one, and which of its form's fields. */

/** The Opportunity cell of a row: required, an opportunity number. */
export function opportunityCell(values: Record<string, string>): string {
    const cell = (values.opportunity ?? '').trim();
    if (!cell) throw HttpError.badRequest('Opportunity is required.', [{ path: ['opportunity'], message: 'Opportunity is required.' }]);
    return cell;
}

/** The live opportunity a row names by its number, among those whose `module` records the importer may view. */
export async function findOpportunityId(tx: TransactionClient, user: AuthUser, module: PermissionModule, cell: string): Promise<string> {
    const scope = buildAccessScopeWhere(user, 'assignedTo', module, 'view');
    const found = await tx.opportunity.findFirst({ where: { opportunityCode: cell, isDeleted: false, AND: [scope] }, select: { id: true } });
    return onlyMatch(found ? [found] : [], { label: 'Opportunity', plural: 'opportunities', hint: '', path: 'opportunity' }, cell).id;
}

/** The opportunity form's configuration with only `keys` as fields, so a row's other cells are never read. */
export const onlyFields = (config: ModuleFieldConfig, keys: readonly string[]): ModuleFieldConfig => ({
    ...config,
    fields: config.fields.filter((field) => field.isSystem && keys.includes(field.fieldKey)),
});
