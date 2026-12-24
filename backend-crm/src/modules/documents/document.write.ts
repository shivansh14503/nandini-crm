import { StatusCodes } from 'http-status-codes';
import type { TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { assertNotAwaitingApproval } from '../approvals/approval.lock.js';
import type { DuplicateMatchDto } from '../duplicates/duplicate.types.js';
import { assertRecordFile } from '../files/recordFile.service.js';
import { checkModulePayload, type ModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import { toOpportunityDto } from '../opportunities/opportunity.mapper.js';
import { opportunityInclude } from '../opportunities/opportunity.service.js';
import { assertRecordAccess, canAccessRecord } from '../shared/accessControl.js';
import { lockRecords } from '../shared/transactions.js';
import { assertParentEditable } from '../sub-opportunities/subOpportunity.core.js';
import { syncOpportunityDocument } from './document.sync.js';
import type { DocumentInput } from './document.validator.js';

/**
 * Writes of the Documents module (CRM-693). A document is its opportunity's Documentation section, one per opportunity,
 * so adding, changing or deleting one here is the same change as making it on the opportunity form: Add Document turns
 * Yes / No with it, the form's Field Rules and required fields apply to its fields, an opportunity waiting for approval
 * is locked, so is one with a sub-opportunity for roles without Edit after sub-opportunity (CRM-694), and the change is
 * an UPDATE on the opportunity's audit trail (where it can be undone). The right asked is the role's own on Documents, at
 * the opportunity's owner and creator.
 */

type OpportunityRow = Prisma.OpportunityGetPayload<{ include: typeof opportunityInclude }>;

const DOCUMENTATION_KEYS: ReadonlySet<string> = new Set(['addDocument', 'documentNo', 'documentDate', 'documentFile']);

/** The live opportunity, locked for the write, with the caller's Documents `action` checked on it. */
export async function loadOpportunityForDocument(tx: TransactionClient, opportunityId: string, user: AuthUser, action: 'edit' | 'delete'): Promise<OpportunityRow> {
    await lockRecords(tx, 'opportunity', [opportunityId]);
    const row = await tx.opportunity.findFirst({ where: { id: opportunityId, isDeleted: false }, include: opportunityInclude });
    if (!row) throw HttpError.notFound('Opportunity not found');
    assertRecordAccess(user, row, 'documents', action);
    await assertParentEditable(tx, user, opportunityId);
    await assertNotAwaitingApproval(tx, 'opportunities', [opportunityId]);
    return row;
}

/** 409 DUPLICATE_RECORD when the opportunity already has its document, with the document to open. */
export function assertNoDocument(opportunity: OpportunityRow, user: AuthUser): void {
    const { document } = opportunity;
    if (!document) return;
    const label = 'Opportunity';
    const visible = canAccessRecord(user, opportunity, 'documents', 'view');
    const match: DuplicateMatchDto = {
        ref: `document:${document.id}`,
        ruleId: 'documents.opportunity',
        ruleLabel: 'One document per opportunity',
        action: 'block',
        acknowledged: false,
        field: 'opportunityId',
        fieldLabel: label,
        method: 'exact',
        value: opportunity.opportunityCode,
        module: 'documents',
        matchedField: 'opportunityId',
        matchKind: 'exact',
        visible,
        ...(visible
            ? {
                  id: document.id,
                  code: null,
                  name: document.documentNo || document.documentFile?.fileName || 'Document',
                  organizationName: opportunity.organizationName,
              }
            : {}),
    };
    const message = `${opportunity.opportunityCode} already has a document. Each opportunity has one: edit that document instead.`;
    throw new HttpError(message, StatusCodes.CONFLICT, {
        code: 'DUPLICATE_RECORD',
        errors: [{ path: ['opportunityId'], message }],
        duplicates: { ackToken: null, expiresAt: null, matches: [match], moreCount: 0 },
    });
}

export interface SaveDocumentOptions {
    /** An import can't carry a file: Upload Doc isn't required then (it is added by editing the document). */
    withoutFile?: boolean;
    /** The keys an edit sent (all of them on create). */
    submitted?: readonly string[];
}

/**
 * Saves (`input`) or removes (`null`) the opportunity's document in the caller's transaction, through the opportunity
 * form's rules, with the change on the opportunity's trail.
 */
export async function saveOpportunityDocument(
    tx: TransactionClient,
    opportunity: OpportunityRow,
    input: DocumentInput | null,
    user: AuthUser,
    config: ModuleFieldConfig,
    { withoutFile = false, submitted }: SaveDocumentOptions = {},
): Promise<void> {
    const before = toOpportunityDto(opportunity);
    const values = { addDocument: input ? 'Yes' : 'No', documentNo: input?.documentNo, documentDate: input?.documentDate, documentFile: input?.documentFile ?? null };
    if (input) await assertRecordFile(tx, 'opportunities', input.documentFile, 'documentFile', opportunity.document?.documentFileId);
    checkModulePayload(config, { ...before, ...values }, before.customFields, {
        submittedKeys: submitted ? new Set(['addDocument', ...submitted]) : DOCUMENTATION_KEYS,
        notRequired: withoutFile ? new Set(['documentFile']) : undefined,
        previousCustomFields: before.customFields,
        clearInto: values,
    });
    await tx.opportunity.update({ where: { id: opportunity.id }, data: { addDocument: values.addDocument, updatedBy: user.username } });
    await syncOpportunityDocument(tx, opportunity.id, values, user);
    const saved = await tx.opportunity.findUniqueOrThrow({ where: { id: opportunity.id }, include: opportunityInclude });
    const changes = diffRecords(before, toOpportunityDto(saved));
    if (Object.keys(changes).length > 0) {
        await auditService.record(tx, { entityType: 'Opportunity', entityId: opportunity.id, action: 'UPDATE', changedBy: user.username, changes });
    }
}
