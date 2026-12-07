import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { connectorService } from '@/services/connector.service';
import type { Connector } from '@/types/connector.types';

/** Admin › Integrations hub (INT-07). */
export const CONNECTORS_KEY = ['connectors'] as const;

export function useConnectors() {
    return useQuery({ queryKey: CONNECTORS_KEY, queryFn: () => connectorService.list(), staleTime: 15_000, refetchInterval: 60_000 });
}

/** QuickEmailVerification set-up: each save puts the fresh card into the list. */
export function useQevMutations() {
    const queryClient = useQueryClient();
    const put = (next: Connector) => {
        queryClient.setQueryData<Connector[]>(CONNECTORS_KEY, (list) => list?.map((c) => (c.key === next.key ? next : c)));
        // Email Validation reads whether a key is set.
        void queryClient.invalidateQueries({ queryKey: ['email-validation'] });
    };
    return {
        save: useMutation({ mutationFn: (body: { enabled?: boolean; apiKey?: string }) => connectorService.saveQev(body), onSuccess: put }),
        removeKey: useMutation({ mutationFn: () => connectorService.removeQevKey(), onSuccess: put }),
        test: useMutation({ mutationFn: (apiKey?: string) => connectorService.testQev(apiKey) }),
    };
}
