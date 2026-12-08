// ─── Development Project Types ────────────────────────────────────────────────
// Mirrors backend-crm/src/modules/development-projects (DevProjectDto / devProjectInputSchema / devProject.constants.ts).

import type { RecordFile } from './recordFile.types';

/** A line of the Customization Requirement Checklist: Open → Delivered (a version delivers it) → Done (Support passes it). */
export const REQUIREMENT_STATUSES = ['Open', 'Delivered', 'Done'] as const;
export type RequirementStatus = (typeof REQUIREMENT_STATUSES)[number];

export interface DevelopmentProjectRequirement {
    /** Absent on a line not saved yet. */
    id?: string;
    text: string;
    /** Set by the server; new lines are Open. */
    status?: RequirementStatus;
}

/** The project's file fields, in form order (`category` is how the API files them). */
export const PROJECT_FILE_FIELDS = [
    { key: 'sampleDataFiles', label: 'Sample Data', hint: 'Customer data to build and test with' },
    { key: 'lastRunningTdlFiles', label: 'Last Running TDLs', hint: 'The TDLs the customer runs today' },
    { key: 'excelTemplateFiles', label: 'Excel Template', hint: 'Formats the customer wants' },
] as const;
export type ProjectFileKey = (typeof PROJECT_FILE_FIELDS)[number]['key'];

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
    /** Decimal amount as text (`''` when empty), in rupees. */
    projectAmount: string;
    /** 'Yes' or 'No'. */
    advanceReceived: string;
    /** Required when an advance was received; never more than the Project Amount. */
    advanceAmount: string;

    // Requirement & Customization
    requirements: DevelopmentProjectRequirement[];
    requirementNotes: string;

    // Attachments: the uploaded files (the API takes their ids).
    sampleDataFiles: RecordFile[];
    lastRunningTdlFiles: RecordFile[];
    excelTemplateFiles: RecordFile[];
}

/** What the API takes on create / update: the form with file ids instead of files. */
export type DevelopmentProjectPayload = Omit<DevelopmentProjectFormData, ProjectFileKey> & Record<ProjectFileKey, string[]>;

export interface DevelopmentProject extends DevelopmentProjectFormData {
    id: string;
    /** e.g. "DP-0001", or the admin series. Always shown. */
    projectNumber: string;
    /** Option of the `dev_project_status` dropdown (system options set by the project's actions). */
    status: string;
    /** Project Amount less the Advance Amount; `''` without a Project Amount. */
    balanceDue: string;
    requirements: (DevelopmentProjectRequirement & { id: string; status: RequirementStatus })[];
    createdAt: string;
    updatedAt: string;
    createdBy: string;
    updatedBy?: string;
}

/** Dropdown category of the project status (cards and chips read its options). */
export const DEV_PROJECT_STATUS_CATEGORY = 'dev_project_status';

/** Project statuses in flow order (fallback for when the dropdowns haven't loaded). */
export const DEV_PROJECT_STATUSES = [
    'Project Created',
    'Requirement Verification',
    'Development Started',
    'Testing In Progress',
    'Rework In Progress',
    'Final Testing',
    'Ready for Deployment',
    'Deployed',
    'Project Closed',
    'On Hold',
    'Cancelled',
] as const;

/** Statuses that end a project: read only, not running. */
export const DEV_PROJECT_ENDED_STATUSES: readonly string[] = ['Project Closed', 'Cancelled'];
/** Waiting on Support to test a version ("Pending Testing"). */
export const DEV_PROJECT_TESTING_STATUSES: readonly string[] = ['Testing In Progress', 'Final Testing'];
/** Waiting on the developer ("Pending Developer Reply"). */
export const DEV_PROJECT_DEVELOPER_STATUSES: readonly string[] = ['Requirement Verification', 'Rework In Progress'];

export const ADVANCE_RECEIVED_OPTIONS = ['No', 'Yes'];

/** Starting options of the Tally Release dropdown (admins edit them in Dropdown Manager). */
export const TALLY_RELEASES: string[] = [
    'TallyPrime 7.1',
    'TallyPrime 7.0',
    'TallyPrime 6.2',
    'TallyPrime 6.1',
    'TallyPrime 6.0',
    'TallyPrime 5.1',
    'TallyPrime 5.0',
    'TallyPrime 4.1',
    'TallyPrime 4.0',
    'TallyPrime 3.0',
    'TallyPrime 2.1',
    'TallyPrime 2.0',
    'TallyPrime 1.1',
    'TallyPrime 1.0',
    'Tally.ERP 9',
];

/** Project Amount less the Advance Amount, to the paisa (`''` without a Project Amount), as the API works it out. */
export function balanceDue(projectAmount: string, advanceAmount: string): string {
    if (!projectAmount) return '';
    const paise = Math.round(Number(projectAmount) * 100) - Math.round(Number(advanceAmount || 0) * 100);
    return (paise / 100).toFixed(2);
}

/** The API payload of a form: file ids instead of files. */
export function toDevelopmentProjectPayload(values: DevelopmentProjectFormData): DevelopmentProjectPayload {
    return {
        ...values,
        requirements: values.requirements.map(({ id, text }) => ({ ...(id ? { id } : {}), text })),
        sampleDataFiles: values.sampleDataFiles.map((f) => f.id),
        lastRunningTdlFiles: values.lastRunningTdlFiles.map((f) => f.id),
        excelTemplateFiles: values.excelTemplateFiles.map((f) => f.id),
    };
}
