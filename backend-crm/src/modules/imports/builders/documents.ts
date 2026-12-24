import type { TransactionClient } from '../../../config/prisma.js';
import type { AuthUser } from '../../../types/user.types.js';
import { documentInputSchema } from '../../documents/document.validator.js';
import { assertNoDocument, loadOpportunityForDocument, saveOpportunityDocument } from '../../documents/document.write.js';
import type { ModuleFieldConfig } from '../../form-configs/customFieldValidator.js';
import { buildImportPayload } from '../importValues.js';
import { findOpportunityId, onlyFields, opportunityCell } from './opportunityRef.js';

/**
 * Bulk import of documents (POST /api/import/documents, CRM-693). One row adds the document of one opportunity (named by
 * its number) that has none yet: Document No and Document Date. A spreadsheet can't carry the file, so Upload Doc isn't
 * asked for here; it is added by editing the document.
 */
export function buildDocumentImportRow(values: Record<string, string>, user: AuthUser, config: ModuleFieldConfig): (tx: TransactionClient) => Promise<unknown> {
    const cell = opportunityCell(values);
    const { payload } = buildImportPayload(onlyFields(config, ['documentNo', 'documentDate']), values);
    const input = documentInputSchema.parse(payload);
    return async (tx) => {
        const opportunity = await loadOpportunityForDocument(tx, await findOpportunityId(tx, user, 'documents', cell), user, 'edit');
        assertNoDocument(opportunity, user);
        return saveOpportunityDocument(tx, opportunity, input, user, config, { withoutFile: true });
    };
}
