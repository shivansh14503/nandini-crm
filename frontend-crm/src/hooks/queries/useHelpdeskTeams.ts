import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { helpdeskTeamService } from '@/services/helpdeskTeam.service';
import type { HelpdeskTeamPayload, HelpdeskTeamsAdmin } from '@/types/helpdeskTeam.types';

export const HELPDESK_TEAMS_KEY = ['helpdesk-teams'] as const;
const ADMIN_KEY = [...HELPDESK_TEAMS_KEY, 'admin'] as const;

/** Admin › Service setup › Helpdesk Teams: every team with its members and ticket counts. */
export function useHelpdeskTeamsAdmin() {
    return useQuery({ queryKey: ADMIN_KEY, queryFn: () => helpdeskTeamService.adminList(), staleTime: 15_000 });
}

/** Helpdesk Team options of the ticket form and the signed-in user's own teams ("Unassigned in my teams"). */
export function useHelpdeskTeamOptions(enabled = true) {
    return useQuery({ queryKey: [...HELPDESK_TEAMS_KEY, 'options'], queryFn: () => helpdeskTeamService.options(), staleTime: 60_000, enabled });
}

/** Team writes answer with the fresh admin list, and re-read the signed-in user's teams (the admin may be in one). */
function useTeamMutation<TArgs>(fn: (args: TArgs) => Promise<HelpdeskTeamsAdmin>) {
    const queryClient = useQueryClient();
    const { refreshUser } = useAuth();
    return useMutation({
        mutationFn: fn,
        onSuccess: (data) => {
            void refreshUser();
            queryClient.setQueryData(ADMIN_KEY, data);
            void queryClient.invalidateQueries({ queryKey: HELPDESK_TEAMS_KEY });
        },
    });
}

export const useSaveHelpdeskTeam = () => useTeamMutation(({ id, payload }: { id: number; payload: HelpdeskTeamPayload }) => helpdeskTeamService.save(id, payload));
export const useRemoveHelpdeskTeam = () => useTeamMutation((id: number) => helpdeskTeamService.remove(id));
