/**
 * Development Projects (Jira CRM-306): the statuses, requirement line statuses and file categories. Pure.
 * Mirrored in frontend-crm/src/types/developmentProject.types.ts.
 */

/** Project number prefix (Admin › Document Series; DP-0001 until a series is set). */
export const DEV_PROJECT_CODE_PREFIX = 'DP';

/**
 * The Admin › Users Department of developers: the Developer picker lists the active users in it (every active user
 * while nobody is).
 */
export const DEVELOPER_DEPARTMENT = 'Development';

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
