// ─── CRM User Directory Types ─────────────────────────────────────────────────

export type CrmUserDepartment = 'Sales' | 'Support' | 'Accounts' | 'IT' | 'Management';

export type CrmUserStatus = 'Active' | 'Inactive';

/** How pickers label a user (CRM-500): full admin role = admin; a Manager role or someone with reports = manager. */
export type UserRoleTier = 'admin' | 'manager' | 'team';

/** An employee in the CRM user directory (assignees, owners, sponsors). */
export interface CrmUser {
    id: string;
    name: string;
    username: string;
    department: CrmUserDepartment;
    role: string;
    email: string;
    status: CrmUserStatus;
    isGroupUser: boolean;
    onLeave: boolean;
    /** `/api/user-photos/<id>`; null (or absent) when the user has no profile photo. */
    photoUrl?: string | null;
    /**
     * The user's own out-of-office range (inclusive business days, `YYYY-MM-DD`), null when unset or ended. Whether
     * it applies today is decided on the client (`userAwayStatus`). Absent from older payloads.
     */
    outOfOffice?: { from: string; to: string; message: string | null } | null;
    /**
     * For the signed-in person (Admin › Assignment rules, SEC-07): whether they may pick this user as a record's
     * Assigned To, and whether their user pickers list this user. Absent from older payloads (= true).
     */
    assignable?: boolean;
    listed?: boolean;
    /** Admin / Manager / Team, for the role tag user pickers show (`UserRoleTag`). Absent from older payloads (= team). */
    roleTier?: UserRoleTier;
}

export const CRM_USER_DEPARTMENTS: CrmUserDepartment[] = ['Sales', 'Support', 'Accounts', 'IT', 'Management'];
