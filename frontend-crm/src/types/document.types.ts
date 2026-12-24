import type { RecordFile } from './recordFile.types';

/**
 * A document in Activities › Documents (backend `DocumentDto`): the document an opportunity records in its
 * Documentation section, one per opportunity. Added, changed and deleted here (CRM-693) or on the opportunity form. The
 * document fields use the opportunity form's keys (Document No, Document Date, Upload Doc).
 */
export interface Document {
    id: string;
    documentNo: string;
    /** YYYY-MM-DD, or empty. */
    documentDate: string;
    /** Upload Doc. */
    documentFile: RecordFile | null;
    opportunityId: string;
    opportunityCode: string;
    /** The opportunity's label: its name, else its products, else its organization. */
    opportunity: string;
    salesStage: string;
    organizationName: string;
    organizationId?: string;
    contact: string;
    contactId?: string;
    /** The opportunity's owner. */
    assignedTo: string;
    /** The opportunity's creator: with `assignedTo`, whose the document is for Group / Own rights. */
    opportunityCreatedBy: string;
    /** The opportunity has a sub-opportunity, so its document is locked like the rest of it (CRM-694). */
    hasSubOpportunities?: true;
    /** Who added the document. */
    createdBy: string;
    /** Last user to change it; empty until then. */
    updatedBy: string;
    createdAt: string;
    updatedAt: string;
}

/** What a document is saved with; `opportunityId` only when it is added. */
export interface DocumentInput {
    documentNo: string;
    documentDate: string;
    documentFile: RecordFile | null;
}
export type DocumentCreateInput = DocumentInput & { opportunityId: string };
