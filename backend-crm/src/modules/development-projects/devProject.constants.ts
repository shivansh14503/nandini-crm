/**
 * Development Projects (Jira CRM-306): the statuses, requirement line statuses and file categories. Pure.
 * Mirrored in frontend-crm/src/types/developmentProject.types.ts.
 */

/** Project number prefix (Admin › Document Series; DP-0001 until a series is set). */
export const DEV_PROJECT_CODE_PREFIX = 'DP';

/**
 * Project statuses in flow order (dev_project_status dropdown). Every one is a system option: the project's actions set
 * them (create, start development, send / test a version, mark deployed, close), never the form.
 */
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
export type DevProjectStatus = (typeof DEV_PROJECT_STATUSES)[number];

/** Status of a new project. */
export const DEV_PROJECT_START_STATUS: DevProjectStatus = 'Project Created';

/** Statuses that end a project: it no longer counts as running and its form is read-only. */
export const DEV_PROJECT_ENDED_STATUSES: readonly DevProjectStatus[] = ['Project Closed', 'Cancelled'];

/** Statuses waiting on Support to test a version ("Pending Testing"). */
export const DEV_PROJECT_TESTING_STATUSES: readonly DevProjectStatus[] = ['Testing In Progress', 'Final Testing'];

/** Statuses waiting on the developer ("Pending Developer Reply"). */
export const DEV_PROJECT_DEVELOPER_STATUSES: readonly DevProjectStatus[] = ['Requirement Verification', 'Rework In Progress'];

/** A requirement line: Open → Delivered (a version says it delivers it) → Done (Support passes that version). */
export const REQUIREMENT_STATUSES = ['Open', 'Delivered', 'Done'] as const;
export type RequirementStatus = (typeof REQUIREMENT_STATUSES)[number];

/** Starting options of the Tally Release dropdown (dev_project_tally_release); admins edit them in Dropdown Manager. */
export const TALLY_RELEASES = [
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
] as const;

/** Advance Received (dev_project_advance_received, fixed options). */
export const ADVANCE_RECEIVED_OPTIONS = ['No', 'Yes'] as const;

/**
 * The project form's file fields: the payload key (also the Form Builder field key) and the category stored on
 * DevelopmentProjectFile.
 */
export const PROJECT_FILE_FIELDS = [
    { key: 'sampleDataFiles', category: 'sample_data', label: 'Sample Data' },
    { key: 'lastRunningTdlFiles', category: 'last_running_tdl', label: 'Last Running TDLs' },
    { key: 'excelTemplateFiles', category: 'excel_template', label: 'Excel Template' },
] as const;
export type ProjectFileKey = (typeof PROJECT_FILE_FIELDS)[number]['key'];
export type ProjectFileCategory = (typeof PROJECT_FILE_FIELDS)[number]['category'];

/** Most files one file field of the form holds. */
export const MAX_FILES_PER_FIELD = 20;
/** Most requirement lines one project holds. */
export const MAX_REQUIREMENTS = 200;

// ── The version loop (step 3, CRM-309) ───────────────────────────────────────

/** A version's test result: Waiting for Support, Passed, Issues found, or Replaced by a newer version before its test. */
export const VERSION_RESULTS = ['Waiting', 'Passed', 'Issues found', 'Replaced'] as const;
export type VersionResult = (typeof VERSION_RESULTS)[number];

/** Results Support picks when testing a version. */
export const TEST_RESULTS = ['Passed', 'Issues found'] as const;
export type TestResult = (typeof TEST_RESULTS)[number];

/** A version's file fields (the Send version dialog) and their DevelopmentProjectFile categories. */
export const VERSION_FILE_FIELDS = [
    { key: 'tcpFiles', category: 'version_tcp', label: 'TCP File' },
    { key: 'screenshotFiles', category: 'version_screenshot', label: 'Screenshots' },
    { key: 'documentFiles', category: 'version_document', label: 'Documentation' },
] as const;
export type VersionFileKey = (typeof VERSION_FILE_FIELDS)[number]['key'];

/** Files Support attaches to a test result (error screenshots, updated sample data). */
export const TEST_FILE_CATEGORY = 'test_file';

/** Statuses from which the developer may start development (or ask a question that moves it to verification). */
export const DEV_PROJECT_BEFORE_DEVELOPMENT: readonly DevProjectStatus[] = ['Project Created', 'Requirement Verification'];

/** Statuses in which no action other than Resume (On Hold) or none at all (closed, cancelled) is open. */
export const DEV_PROJECT_PAUSED_STATUSES: readonly DevProjectStatus[] = ['On Hold', 'Project Closed', 'Cancelled'];

// ── Closing (step 5, CRM-311) ────────────────────────────────────────────────

/** Close Project's files, all mandatory, and their DevelopmentProjectFile categories. */
export const CLOSING_FILE_FIELDS = [
    { key: 'userManualFiles', category: 'close_user_manual', label: 'User Manual' },
    { key: 'finalTcpFiles', category: 'close_final_tcp', label: 'Final TCP' },
    { key: 'finalSampleDataFiles', category: 'close_final_sample_data', label: 'Final Sample Data' },
] as const;
export type ClosingFileKey = (typeof CLOSING_FILE_FIELDS)[number]['key'];

/** The status a project must have to be closed, and the status a reopened project goes back to (owner's answers Q16, Q17). */
export const DEV_PROJECT_CLOSE_FROM: DevProjectStatus = 'Deployed';
export const DEV_PROJECT_REOPEN_TO: DevProjectStatus = 'Rework In Progress';
