import { useQuery } from '@tanstack/react-query';
import { recordPickersService } from '@/services/recordPickers.service';
import { DEFAULT_RECORD_PICKER_SETTINGS } from '@/types/recordPickers.types';

export const RECORD_PICKER_SETTINGS_KEY = ['record-pickers', 'settings'] as const;

/**
 * What every form's record picker shows (CRM-496; Admin › Customization › Record Pickers): Recently viewed on or off and
 * Records shown. `data` holds the built-in settings until the answer arrives; wait for `isFetched` before loading rows.
 */
export function useRecordPickerSettings() {
    const query = useQuery({ queryKey: RECORD_PICKER_SETTINGS_KEY, queryFn: () => recordPickersService.settings(), staleTime: 5 * 60_000 });
    return { ...query, data: query.data ?? DEFAULT_RECORD_PICKER_SETTINGS, isFetched: query.isFetched };
}
