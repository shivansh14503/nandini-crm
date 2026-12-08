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
    /** Number of the version that delivered the line (Delivered / Done). */
    deliveredInVersion?: number;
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

export interface DevelopmentProject extends DevelopmentProjectFormData, Record<ClosingFileKey, RecordFile[]> {
    id: string;
    /** e.g. "DP-0001", or the admin series. Always shown. */
    projectNumber: string;
    /** Option of the `dev_project_status` dropdown (system options set by the project's actions). */
    status: string;
    /** Project Amount less the Advance Amount; `''` without a Project Amount. */
    balanceDue: string;
    requirements: (DevelopmentProjectRequirement & { id: string; status: RequirementStatus })[];
    /** Why the project is On Hold or Cancelled (`''` otherwise). */
    statusReason: string;
    /** `YYYY-MM-DD` the final version went live (`''` until Mark deployed). */
    deployedOn: string;
    deploymentNotes: string;
    /** Close Project (step 5): `YYYY-MM-DD` or `''`; kept after Reopen, so closing again starts from them. */
    closureDate: string;
    finalCustomizationList: string;
    finalRemarks: string;
    /** Why the project was last reopened (`''` when never). */
    reopenReason: string;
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

// ─── The version loop (step 3) ────────────────────────────────────────────────

/** A version's test result: Waiting for Support, Passed, Issues found, or Replaced by a newer version first. */
export type VersionResult = 'Waiting' | 'Passed' | 'Issues found' | 'Replaced';
export const TEST_RESULTS = ['Passed', 'Issues found'] as const;
export type TestResult = (typeof TEST_RESULTS)[number];

/** A version's file fields (the Send version dialog), in order. */
export const VERSION_FILE_FIELDS = [
    { key: 'tcpFiles', label: 'TCP File', hint: 'The compiled TDL to test (required)' },
    { key: 'screenshotFiles', label: 'Screenshots', hint: 'What this version looks like' },
    { key: 'documentFiles', label: 'Documentation', hint: 'Notes or a manual for this version' },
] as const;
export type VersionFileKey = (typeof VERSION_FILE_FIELDS)[number]['key'];

/** One delivery from the developer and its test result. */
export type DevelopmentProjectVersion = {
    id: string;
    versionNumber: number;
    comment: string;
    isFinal: boolean;
    result: VersionResult;
    testNotes: string;
    testedBy: string;
    testedAt: string;
    testFiles: RecordFile[];
    /** Requirement line ids this version delivered. */
    deliveredRequirementIds: string[];
    createdBy: string;
    createdAt: string;
} & Record<VersionFileKey, RecordFile[]>;

/** A message on the Discussion tab; a question stays unanswered until someone else replies to it. */
export interface DevelopmentProjectComment {
    id: string;
    body: string;
    isQuestion: boolean;
    replyToId: string;
    answeredBy: string;
    answeredAt: string;
    createdBy: string;
    createdAt: string;
}

/** Statuses before development starts (Start development is offered). */
export const DEV_PROJECT_BEFORE_DEVELOPMENT: readonly string[] = ['Project Created', 'Requirement Verification'];

/** Who the project waits on, by status (the drawer header's "Waiting on"). */
export function devProjectWaitingOn(status: string): 'Developer' | 'Support' | '' {
    if (['Project Created', 'Requirement Verification', 'Development Started', 'Rework In Progress'].includes(status)) return 'Developer';
    if (['Testing In Progress', 'Final Testing', 'Ready for Deployment', 'Deployed'].includes(status)) return 'Support';
    return '';
}

// ─── Closing (step 5) ─────────────────────────────────────────────────────────

/** Close Project's files, all mandatory, in order (backend CLOSING_FILE_FIELDS). */
export const CLOSING_FILE_FIELDS = [
    { key: 'userManualFiles', label: 'User Manual', hint: 'How the customer uses the customization' },
    { key: 'finalTcpFiles', label: 'Final TCP', hint: 'The TCP running at the customer' },
    { key: 'finalSampleDataFiles', label: 'Final Sample Data', hint: 'The data the final version was tested on' },
] as const;
export type ClosingFileKey = (typeof CLOSING_FILE_FIELDS)[number]['key'];

/** A project closes from Deployed and reopens to Rework In Progress (owner's answers Q16, Q17). */
export const DEV_PROJECT_CLOSE_FROM = 'Deployed';

// ─── Timeline (step 5) ────────────────────────────────────────────────────────

export type DevProjectTimelineKind =
    | 'created'
    | 'edited'
    | 'requirements'
    | 'developer'
    | 'status'
    | 'started'
    | 'hold'
    | 'resumed'
    | 'cancelled'
    | 'deployed'
    | 'closed'
    | 'reopened'
    | 'deleted'
    | 'restored'
    | 'undone'
    | 'version_sent'
    | 'tested'
    | 'message';

/** One step on the Timeline tab (backend devProject.timeline.ts). Empty values are `''` or `[]`. */
export interface DevProjectTimelineEntry {
    id: string;
    kind: DevProjectTimelineKind;
    /** ISO time and username of who did it. */
    at: string;
    by: string;
    /** The reason, comment, testing notes, remarks or message. */
    text: string;
    /** Status or developer before / after; `to` is `'reply'` on a reply message. */
    from: string;
    to: string;
    /** `YYYY-MM-DD`: Deployed On or the Closure Date. */
    day: string;
    /** edited / undone: changed field keys. */
    fields: string[];
    /** requirements: lines added and removed (both empty: reordered). */
    added: string[];
    removed: string[];
    versionNumber: number | null;
    isFinal: boolean;
    result: string;
    isQuestion: boolean;
    /** Files to open (versions and test results). */
    files: RecordFile[];
    /** Files known by name only (the closing's, from the history). */
    fileNames: string[];
}
