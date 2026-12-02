/** Admin › Assignment rules (SEC-07): the company setting `security.assignmentRules` (backend modules/assignment). */
export type AssignTo = 'anyone' | 'myGroups' | 'myReports';

export interface AssignmentPolicy {
    /** Who a person may pick as a record's Assigned To, besides themselves. */
    assignTo: AssignTo;
    /** User pickers list only people in the same security groups. */
    pickersMyGroupsOnly: boolean;
}

export const ASSIGNMENT_RULES_SETTING_KEY = 'security.assignmentRules';
