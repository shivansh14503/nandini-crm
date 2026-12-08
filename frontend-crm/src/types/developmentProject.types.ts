// ─── Development Project Types ────────────────────────────────────────────────
// Mirrors backend-crm/src/modules/development-projects (DevProjectDto / devProjectInputSchema).

import type { RecordFile } from './recordFile.types';

/** A line of the Customization Requirement Checklist: Open → Delivered (a version delivers it) → Done (Support passes it). */
export interface DevelopmentProjectRequirement {
    /** Absent on a line not saved yet. */
    id?: string;
    text: string;
}

export interface DevelopmentProjectFormData {
    /** Admin-defined custom field values, keyed by FormFieldDefinition.fieldKey. */
    customFields?: Record<string, unknown>;

    // Project Details
    organizationName: string;
    organizationId?: string;
    /** Contact Person. */
    contact: string;
    contactId?: string;
    contactNumber: string;
    contactEmail: string;
    /** Developer (username). */
    assignedTo: string;
    /** `YYYY-MM-DD` or `''`. */
    expectedCloseDate: string;
    /** Option of the `dev_project_tally_release` dropdown. */
    tallyRelease: string;
    tallySerialNo: string;

    // Amount
    /** Decimal amount as text (`''` when empty). */
    projectAmount: string;
    /** 'Yes' or 'No'. */
    advanceReceived: string;
    /** Required when an advance was received; never more than the Project Amount. */
    advanceAmount: string;

    // Requirement & Customization
    requirements: DevelopmentProjectRequirement[];
    requirementNotes: string;

    // Attachments (ids of uploaded files)
    sampleDataFiles: string[];
    lastRunningTdlFiles: string[];
    excelTemplateFiles: string[];
}

export interface DevelopmentProject
    extends Omit<DevelopmentProjectFormData, 'requirements' | 'sampleDataFiles' | 'lastRunningTdlFiles' | 'excelTemplateFiles'> {
    id: string;
    /** e.g. "DP-0001", or the admin series. */
    projectNumber: string;
    /** Option of the `dev_project_status` dropdown (system options set by the project's actions). */
    status: string;
    /** Project Amount less the Advance Amount; `''` without a Project Amount. */
    balanceDue: string;
    requirements: (Required<DevelopmentProjectRequirement> & { status: 'Open' | 'Delivered' | 'Done' })[];
    sampleDataFiles: RecordFile[];
    lastRunningTdlFiles: RecordFile[];
    excelTemplateFiles: RecordFile[];
    createdAt: string;
    updatedAt: string;
    createdBy: string;
    updatedBy?: string;
}
