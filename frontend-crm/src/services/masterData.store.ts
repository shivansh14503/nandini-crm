import type { CrmUser } from '../types/user.types';
import type { UserPickerPool } from '../types/lookup.types';
import type { NatureOfCallItem } from '../types/ticket.types';
import type { FormConfigsPayload } from '../types/formConfig.types';

/**
 * Master data loaded from `/api/lookups/*` after sign-in (`loadMasterData`, shared through `useMasterData`).
 * The synchronous getters below serve validation schemas and formatters that can't use hooks; components
 * call `useMasterData()` so they re-render when the data arrives. Dependency-free on purpose.
 */
export interface MasterData {
    users: CrmUser[];
    natureOfCalls: NatureOfCallItem[];
}

const EMPTY: MasterData = { users: [], natureOfCalls: [] };

let masters: MasterData = EMPTY;

/** Empty lists until `loadMasterData()` has run. */
export const getMasterData = (): MasterData => masters;

export function setMasterData(data: MasterData): void {
    masters = data;
}

export function clearMasterData(): void {
    masters = EMPTY;
}

/** The user directory (`/api/lookups/users`, inactive users included so old assignments still resolve). */
export const getCrmUsers = (): CrmUser[] => masters.users;

/** Nature of Call master (`/api/lookups/nature-of-calls`). */
export const getNatureOfCalls = (): NatureOfCallItem[] => masters.natureOfCalls;

/**
 * Whether the signed-in person's user pickers list `user` (Admin › Assignment rules: "pickers list only people in my
 * security groups"). Names elsewhere always come from the whole directory (`findCrmUser`).
 */
export const isListedUser = (user: CrmUser): boolean => user.listed !== false;

/** Whether the signed-in person may pick `user` as a record's Assigned To (the rules the API enforces), and it is listed. */
export const isAssignableUser = (user: CrmUser): boolean => user.assignable !== false && isListedUser(user);

/** Active users the pickers list (attendees, calendars); "Assigned to" pickers narrow further (`getAssignableUserNames`). */
export const getActiveUsers = (): CrmUser[] => masters.users.filter((x) => x.status === 'Active' && isListedUser(x));

/** Active, non-group user display names (full name, falling back to username) for assignee autocomplete. */
export function getAssignableUserNames(): string[] {
    return masters.users.filter((x) => x.status === 'Active' && !x.isGroupUser && isAssignableUser(x)).map((x) => x.name || x.username);
}

/** Active, non-group user names the pickers list, for user fields that aren't an assignment (Lead Given By, Prepared For). */
export function getPickerUserNames(): string[] {
    return masters.users.filter((x) => x.status === 'Active' && !x.isGroupUser && isListedUser(x)).map((x) => x.name || x.username);
}

/** Resolves a stored username (or name) to the user's full name; unknown values are shown as-is. */
export function formatCrmUserDisplay(value: string | undefined): string {
    return findCrmUser(value)?.name || value || '';
}

/** Active, non-group usernames: autocomplete suggestions for assignee fields. */
export function getAssignableUsernames(): string[] {
    return masters.users.filter((x) => x.status === 'Active' && !x.isGroupUser && isAssignableUser(x)).map((x) => x.username);
}

const userKey = (value: string | undefined) => (value || '').replace(/\s*\(You\)\s*$/i, '').trim().toLowerCase();
const isUserNamed = (user: CrmUser, key: string) => user.username.toLowerCase() === key || user.name.toLowerCase() === key;

/** Finds a user by username or display name (tolerates legacy suffixes like "name (You)"). */
export function findCrmUser(value: string | undefined): CrmUser | undefined {
    const v = userKey(value);
    if (!v) return undefined;
    return masters.users.find((x) => isUserNamed(x, v));
}

/**
 * `findCrmUser` for text typed into a user picker: only someone that picker offers (`pool`: 'assign' = whom the
 * signed-in person may assign records to, 'people' = whom their pickers list) resolves, so a typed name never selects a
 * user the API would refuse. `held` is the user the field already holds (a record's current assignee): it still
 * resolves, so retyping it keeps it.
 */
export function findPickerUser(value: string | undefined, pool: UserPickerPool, held?: string): CrmUser | undefined {
    const v = userKey(value);
    if (!v) return undefined;
    const offered = pool === 'assign' ? isAssignableUser : isListedUser;
    const found = masters.users.find((x) => offered(x) && isUserNamed(x, v));
    if (found) return found;
    const kept = findCrmUser(held);
    return kept && isUserNamed(kept, v) ? kept : undefined;
}

// ── Form & dropdown configuration (/api/form-configs) ─────────────────────────
// Loaded by useFormConfigs(); the synchronous getter lets form resolvers apply admin rules (required custom
// fields, …) at validation time without hooks. null until the first load (forms then use built-in defaults).

let formConfigs: FormConfigsPayload | null = null;

export const getFormConfigs = (): FormConfigsPayload | null => formConfigs;

export function setFormConfigs(data: FormConfigsPayload | null): void {
    formConfigs = data;
}
