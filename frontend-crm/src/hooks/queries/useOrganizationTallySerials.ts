import { useQuery } from '@tanstack/react-query';
import { recordLookupService, type TallySerialLookupItem } from '@/services/recordLookup.service';

const NO_SERIALS: TallySerialLookupItem[] = [];

/**
 * Every Tally serial linked to an organization (CRM-448 / CRM-569), for the Tally Serial No suggestions on line items,
 * contracts and development projects, and the organization page's Tally Serial No card. Nothing is asked without an
 * organization. `data` stays undefined while loading or when the caller may not see them.
 */
export function useOrganizationTallySerials(organizationId: string | null | undefined, enabled = true) {
    const { data, isFetching } = useQuery({
        queryKey: ['lookups', 'tally-serials', organizationId] as const,
        queryFn: ({ signal }) => recordLookupService.tallySerials(organizationId!, signal),
        enabled: enabled && Boolean(organizationId),
        staleTime: 30 * 1000,
    });
    return { data, serials: data ?? NO_SERIALS, loading: isFetching };
}
