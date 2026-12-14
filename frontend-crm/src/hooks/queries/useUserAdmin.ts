import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { ApiClientError } from '@/services/apiClient';
import { userAdminService } from '@/services/userAdmin.service';
import { isMassActionActive, type MassActionDto } from '@/types/massActions.types';
import type { AdminUserListParams, CreateAdminUserPayload, LeaverTransferBody, UpdateAdminUserPayload, UserImportBody } from '@/types/userAdmin.types';
import { queryKeys } from './queryKeys';
import { MASS_ACTIONS_KEY } from './useMassActions';
import { MASTER_DATA_QUERY_KEY } from './useMasterData';
import { PROFILE_QUERY_KEY } from './useProfile';
import { SECURITY_GROUPS_QUERY_KEY } from './useSecurityGroups';

/** Admin › Users: one page of users. */
export function useAdminUsers(params: AdminUserListParams) {
    return useQuery({
        queryKey: queryKeys.users.adminList(params),
        queryFn: () => userAdminService.list(params),
        placeholderData: keepPreviousData,
        staleTime: 15 * 1000,
    });
}

/** Roles, departments and managers in use (filters and the user form), plus the company email domains. */
export function useAdminUsersMeta() {
    return useQuery({ queryKey: queryKeys.users.adminMeta(), queryFn: () => userAdminService.meta(), staleTime: 30 * 1000 });
}

/**
 * User writes refresh the users list and meta, the user directory (pickers, owner columns) and the People table of
 * Admin › Integrations (emails). A write to the admin's own account also re-reads the signed-in user, so the
 * navbar and My Profile show the new name or role.
 */
function useUserAdminMutation<TArgs, TResult>(
    fn: (args: TArgs) => Promise<TResult>,
    affectedId: (args: TArgs) => number | null,
    /** More queries the write changes (security groups, mass update runs). */
    alsoInvalidate: readonly QueryKey[] = [],
    /** The write can change the signed-in admin's own access (their teammates) whoever it targets. */
    alwaysRefreshSelf = false,
) {
    const queryClient = useQueryClient();
    const { user, refreshUser } = useAuth();
    return useMutation({
        mutationFn: fn,
        onSuccess: async (_result, args) => {
            void queryClient.invalidateQueries({ queryKey: MASTER_DATA_QUERY_KEY, refetchType: 'all' });
            void queryClient.invalidateQueries({ queryKey: queryKeys.integrations.people() });
            for (const queryKey of alsoInvalidate) void queryClient.invalidateQueries({ queryKey });
            const self = Boolean(user) && affectedId(args) === user?.id;
            if (self || alwaysRefreshSelf) void refreshUser();
            if (self) void queryClient.invalidateQueries({ queryKey: PROFILE_QUERY_KEY });
            await queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
        },
    });
}

export const useCreateAdminUser = () => useUserAdminMutation((payload: CreateAdminUserPayload) => userAdminService.create(payload), () => null);

/** One batch of a bulk add from a sheet (the check is a plain query: it saves nothing). */
export const useImportAdminUsers = () =>
    useUserAdminMutation((body: UserImportBody & { dryRun: false }) => userAdminService.importUsers(body), () => null);

export const useUpdateAdminUser = () =>
    useUserAdminMutation(
        ({ id, payload }: { id: number; payload: UpdateAdminUserPayload }) => userAdminService.update(id, payload),
        ({ id }) => id,
    );

/** Pass the id alone, or `{ id, transfer }` to also move their records (one background run). */
type DeactivateArgs = number | { id: number; transfer?: LeaverTransferBody };
const deactivateId = (args: DeactivateArgs) => (typeof args === 'number' ? args : args.id);

export const useDeactivateAdminUser = () =>
    useUserAdminMutation(
        (args: DeactivateArgs) => userAdminService.deactivate(deactivateId(args), typeof args === 'number' ? undefined : args.transfer),
        deactivateId,
        [MASS_ACTIONS_KEY],
    );

export const useActivateAdminUser = () => useUserAdminMutation((id: number) => userAdminService.activate(id), (id) => id);

export const useDeleteAdminUser = () => useUserAdminMutation((id: number) => userAdminService.remove(id), () => null, [MASS_ACTIONS_KEY]);

export const useUnlockAdminUser = () => useUserAdminMutation((id: number) => userAdminService.unlock(id), (id) => id);

export const useSendAdminUserInvite = () => useUserAdminMutation((id: number) => userAdminService.sendInvite(id), (id) => id);

/**
 * Replaces the user's security groups; also refreshes Admin › Security Groups (members) and re-reads the signed-in
 * admin (their teammates change when someone joins or leaves one of their groups), as every group write does.
 */
export const useSetUserSecurityGroups = () =>
    useUserAdminMutation(
        ({ id, groupIds }: { id: number; groupIds: number[] }) => userAdminService.setSecurityGroups(id, groupIds),
        ({ id }) => id,
        [SECURITY_GROUPS_QUERY_KEY],
        true,
    );

// ─── Leaver record transfer (SEC-11a) ─────────────────────────────────────────
// Under `users.all`, so user writes refresh them too.

const recordsKey = (id: number | null) => [...queryKeys.users.all, 'admin', 'records', id] as const;
const transferKey = (id: number | null) => [...queryKeys.users.all, 'admin', 'transfer', id] as const;

/** A transfer's progress is polled this often while it is queued or running. */
export const USER_TRANSFER_POLL_MS = 2000;

/** No access any more, or no transfer: polling stops (a failed refresh mid-deploy keeps polling). */
const gone = (q: { state: { error: unknown } }) =>
    q.state.error instanceof ApiClientError && (q.state.error.status === 403 || q.state.error.status === 404);

/** Admin › Users › Details: everything about one user (under `users.all`, so user writes refresh it). */
export function useUserDetails(id: number | null) {
    return useQuery({
        queryKey: [...queryKeys.users.all, 'admin', 'details', id] as const,
        queryFn: () => userAdminService.details(id!),
        enabled: id !== null,
        staleTime: 10 * 1000,
    });
}

/** What the user owns per module (all / open) and their latest transfer. */
export function useUserRecords(id: number | null, enabled = true) {
    return useQuery({
        queryKey: recordsKey(id),
        queryFn: () => userAdminService.records(id!),
        enabled: enabled && id !== null,
        staleTime: 10 * 1000,
    });
}

/** The user's latest record transfer with its details; polled every 2 s while it runs. A 404 (none yet) is not retried. */
export function useUserTransfer(id: number | null, enabled = true) {
    return useQuery({
        queryKey: transferKey(id),
        queryFn: () => userAdminService.transfer(id!),
        enabled: enabled && id !== null,
        retry: (count, err) => !(err instanceof ApiClientError && (err.status === 403 || err.status === 404)) && count < 2,
        refetchInterval: (q) => (gone(q) || (q.state.data && !isMassActionActive(q.state.data)) ? false : USER_TRANSFER_POLL_MS),
    });
}

/** Starts moving an inactive user's records. */
export function useStartUserTransfer() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, body }: { id: number; body: LeaverTransferBody }) => userAdminService.startTransfer(id, body),
        onSuccess: (run, { id }) => {
            queryClient.setQueryData(transferKey(id), run);
            void queryClient.invalidateQueries({ queryKey: recordsKey(id) });
        },
        onSettled: () => queryClient.invalidateQueries({ queryKey: [...MASS_ACTIONS_KEY, 'list'] }),
    });
}

/** Asks the user's running transfer to stop. */
export function useCancelUserTransfer() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (id: number) => userAdminService.cancelTransfer(id),
        onSuccess: (run: MassActionDto, id) => {
            // Keep the details the poll already has; the cancel answer may carry none.
            queryClient.setQueryData<MassActionDto>(transferKey(id), (old) => ({ ...run, details: run.details?.length ? run.details : (old?.details ?? []) }));
        },
        onSettled: () => queryClient.invalidateQueries({ queryKey: [...MASS_ACTIONS_KEY, 'list'] }),
    });
}
