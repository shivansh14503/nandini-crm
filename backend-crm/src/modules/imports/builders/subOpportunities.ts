import type { TransactionClient } from '../../../config/prisma.js';
import type { AuthUser } from '../../../types/user.types.js';
import type { ModuleFieldConfig } from '../../form-configs/customFieldValidator.js';
import { createSubOpportunityRecord } from '../../sub-opportunities/subOpportunity.service.js';
import { subOpportunityCreateSchema } from '../../sub-opportunities/subOpportunity.validator.js';
import { buildImportPayload } from '../importValues.js';
import { findOpportunityId, onlyFields, opportunityCell } from './opportunityRef.js';
import { requestedLineOf, subOpportunityLineCells } from './subOpportunities.values.js';

/**
 * Bulk import of sub-opportunities (POST /api/import/sub-opportunities, CRM-693). One row is one In Process
 * sub-opportunity, made as the opportunity's Create Sub-opportunity makes it: **Opportunity** (its number) must be
 * billable, **Product** with a **Quantity** (or an **Amount** for a service) bills that part of one line, no Product bills
 * everything still left. Invoice No and Invoice Date are the opportunity form's fields.
 */
export function buildSubOpportunityImportRow(values: Record<string, string>, user: AuthUser, config: ModuleFieldConfig): (tx: TransactionClient) => Promise<unknown> {
    const opportunity = opportunityCell(values);
    const cells = subOpportunityLineCells(values);
    const { payload } = buildImportPayload(onlyFields(config, ['invoiceNo', 'invoiceDate']), values);
    const input = subOpportunityCreateSchema.omit({ lineItems: true }).parse(payload);
    return async (tx) => {
        const opportunityId = await findOpportunityId(tx, user, 'sub-opportunities', opportunity);
        return createSubOpportunityRecord(tx, opportunityId, input, user, (parent, billing) => requestedLineOf(cells, parent.lines, billing));
    };
}
