import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { businessHoursService } from '@/services/businessHours.service';
import { BUSINESS_HOURS_SETTING_KEY, type BusinessHoursSettings } from '@/types/businessHours.types';
import { useAdminSetting } from './useAdminSetting';

/** The `company.businessHours` company setting (ORG-02). */
export const useBusinessHoursSetting = () => useAdminSetting<BusinessHoursSettings>(BUSINESS_HOURS_SETTING_KEY);

/** How `hours` work out (open now, next opening, the next 14 days); null hours = not ready (invalid on screen). */
export function useBusinessHoursPreview(hours: BusinessHoursSettings | null) {
    return useQuery({
        queryKey: ['business-hours', 'preview', hours],
        queryFn: () => businessHoursService.preview(hours ?? undefined),
        enabled: hours !== null,
        placeholderData: keepPreviousData,
        staleTime: 30_000,
    });
}
