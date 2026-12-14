/** Mirrors backend-crm/src/modules/user-admin/userAdmin.routes.ts (/api/admin/users, admin roles only). */
import type { ApiResponse } from '../types/api.types';
import type { User } from '../types/auth.types';
import type {
    AdminUserDto,
    AdminUserListParams,
    AdminUserListResponse,
    AdminUsersMeta,
    AdminUserStatusResult,
    AdminUserUnlockResult,
    AdminUserUpdateResult,
    CreateAdminUserPayload,
    CreateAdminUserResult,
    DeactivateResult,
    LeaverTransferBody,
    SendInviteResult,
    UpdateAdminUserPayload,
    UserImportBody,
    UserImportCheck,
    UserImportCommit,
    UserDetailsDto,
    UserRecordsDto,
} from '../types/userAdmin.types';
import { USER_IMPORT_COMMIT_TIMEOUT_MS } from '../types/userAdmin.types';
import type { MassActionDto } from '../types/massActions.types';
import { apiClient } from './apiClient';
import { notifyCrmUpdate } from './crmSync';
import { MASTER_DATA_SYNC_ENTITY } from './masterData.service';
import { SECURITY_GROUP_ADMIN_ENDPOINT } from './securityGroup.service';

/**
 * Also the sync entity: `notifyCrmUpdate('/api/admin/users')` maps to the `users` query keys (and the audit log) in
 * every open tab.
 */
export const USER_ADMIN_ENDPOINT = '/api/admin/users';
const BASE = USER_ADMIN_ENDPOINT;
const enc = (id: number) => encodeURIComponent(String(id));

/** A user write changes the users list and the user directory behind every owner / assignee picker. */
const broadcast = () => {
    notifyCrmUpdate(BASE);
    notifyCrmUpdate(MASTER_DATA_SYNC_ENTITY);
};

export const userAdminService = {
    async list(params: AdminUserListParams): Promise<AdminUserListResponse> {
        return apiClient.get<AdminUserListResponse>(BASE, { params: { ...params } });
    },
    async meta(): Promise<AdminUsersMeta> {
        return (await apiClient.get<ApiResponse<AdminUsersMeta>>(`${BASE}/meta`)).data;
    },
    async get(id: number): Promise<AdminUserDto> {
        return (await apiClient.get<ApiResponse<AdminUserDto>>(`${BASE}/${enc(id)}`)).data;
    },
    async create(payload: CreateAdminUserPayload): Promise<CreateAdminUserResult> {
        const res = await apiClient.post<ApiResponse<CreateAdminUserResult>>(BASE, payload);
        broadcast();
        return res.data;
    },
    /**
     * Bulk add from a sheet (POST /import): `dryRun: true` checks the rows without saving; `dryRun: false` adds the
     * ready rows of one batch (at most 10) and emails each new user an invite, so it gets a longer timeout
     * (`USER_IMPORT_COMMIT_TIMEOUT_MS`) than the app's default.
     */
    async importUsers<D extends boolean>(body: UserImportBody & { dryRun: D }): Promise<D extends true ? UserImportCheck : UserImportCommit> {
        const longWait = !body.dryRun && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function';
        const res = await apiClient.post<ApiResponse<D extends true ? UserImportCheck : UserImportCommit>>(
            `${BASE}/import`,
            body,
            longWait ? { signal: AbortSignal.timeout(USER_IMPORT_COMMIT_TIMEOUT_MS) } : undefined,
        );
        if (!body.dryRun) broadcast();
        return res.data;
    },
    /** A role change also signs the user out everywhere, so the new role applies at once. */
    async update(id: number, payload: UpdateAdminUserPayload): Promise<AdminUserUpdateResult> {
        const res = await apiClient.patch<ApiResponse<AdminUserUpdateResult>>(`${BASE}/${enc(id)}`, payload);
        broadcast();
        return res.data;
    },
    /**
     * Signs the user out everywhere; they can't sign in until activated again. With `transfer` it also starts moving
     * their records in the background (a bad owner is refused before anyone is deactivated; a run that can't start
     * after the deactivation comes back as `transferError`).
     */
    async deactivate(id: number, transfer?: LeaverTransferBody): Promise<DeactivateResult> {
        const res = await apiClient.post<ApiResponse<DeactivateResult>>(`${BASE}/${enc(id)}/deactivate`, transfer ? { transfer } : undefined);
        broadcast();
        return { ...res.data, transfer: res.data.transfer ?? null, transferError: res.data.transferError ?? null };
    },
    /** Deletes a deactivated user who owns no records, for good (CRM-465). Records and history keep the username. */
    async remove(id: number): Promise<{ id: number; username: string }> {
        const res = await apiClient.delete<ApiResponse<{ id: number; username: string }>>(`${BASE}/${enc(id)}`);
        broadcast();
        return res.data;
    },
    /** Replaces the user's security groups (PUT /:id/security-groups); answers the refreshed user. */
    async setSecurityGroups(id: number, groupIds: number[]): Promise<AdminUserDto> {
        const res = await apiClient.put<ApiResponse<AdminUserDto>>(`${BASE}/${enc(id)}/security-groups`, { groupIds });
        broadcast();
        notifyCrmUpdate(SECURITY_GROUP_ADMIN_ENDPOINT);
        return res.data;
    },
    /** Everything Admin › Users › Details shows (read-only; any Users admin, also for users they can't manage). */
    async details(id: number): Promise<UserDetailsDto> {
        return (await apiClient.get<ApiResponse<UserDetailsDto>>(`${BASE}/${enc(id)}/details`)).data;
    },
    /** What the user owns per module (all / open), and the latest transfer of their records. */
    async records(id: number): Promise<UserRecordsDto> {
        return (await apiClient.get<ApiResponse<UserRecordsDto>>(`${BASE}/${enc(id)}/records`)).data;
    },
    /** Starts moving an inactive user's records to new owners (202): one background run. */
    async startTransfer(id: number, body: LeaverTransferBody): Promise<MassActionDto> {
        const res = await apiClient.post<ApiResponse<MassActionDto>>(`${BASE}/${enc(id)}/transfer`, body);
        notifyCrmUpdate(BASE);
        return res.data;
    },
    /** The latest transfer of the user's records with its details (404 when there was none). */
    async transfer(id: number): Promise<MassActionDto> {
        return (await apiClient.get<ApiResponse<MassActionDto>>(`${BASE}/${enc(id)}/transfer`)).data;
    },
    /** Asks the running transfer to stop after the record in hand. */
    async cancelTransfer(id: number): Promise<MassActionDto> {
        return (await apiClient.post<ApiResponse<MassActionDto>>(`${BASE}/${enc(id)}/transfer/cancel`)).data;
    },
    async activate(id: number): Promise<AdminUserStatusResult> {
        const res = await apiClient.post<ApiResponse<AdminUserStatusResult>>(`${BASE}/${enc(id)}/activate`);
        broadcast();
        return res.data;
    },
    /** Ends a lock after too many wrong passwords and resets the count, so the user can sign in at once. */
    async unlock(id: number): Promise<AdminUserUnlockResult> {
        const res = await apiClient.post<ApiResponse<AdminUserUnlockResult>>(`${BASE}/${enc(id)}/unlock`);
        broadcast();
        return res.data;
    },
    /**
     * Emails a new one-time set-password link (72 h) and stops the older ones: the invite again for an Invited user,
     * a password reset link otherwise. Rejects with the reason when the email can't be sent (INVITE_EMAIL_FAILED,
     * MAIL_DISABLED).
     */
    async sendInvite(id: number): Promise<SendInviteResult> {
        const res = await apiClient.post<ApiResponse<SendInviteResult>>(`${BASE}/${enc(id)}/send-invite`);
        broadcast();
        return res.data;
    },
    /**
     * "Sign in as" (SEC-11c): POST /:id/impersonate → { success, data: the user as /me with `impersonator` set }, and
     * this browser's session cookie becomes theirs (an hour at most). Use AuthContext's `startImpersonation`, which also
     * resets the cached data and tells the other tabs. 400 VALIDATION_ERROR (own account, deactivated, Invited, own
     * session about to end); 403 IMPERSONATION_FORBIDDEN while already signed in as someone; 403 when they can't be
     * managed; 429 after 10 in 10 minutes; 503 SERVICE_UNAVAILABLE when the session store is down.
     */
    async impersonate(id: number): Promise<User> {
        const res = await apiClient.post<ApiResponse<User>>(`${BASE}/${enc(id)}/impersonate`);
        return res.data;
    },
};
