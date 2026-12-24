import { useMemo } from 'react';
import type { FilterCondition } from '@/components/common/TableFilter/types';
import { useBusinessToday } from '@/utils/userAvailability';
import { addDays } from '@/utils/zonedTime';
import { ACTIVITY_WINDOWS, type ActivityWindow } from './activityTime';

/**
 * A load window as the `window` Filter condition the activities list engine reads (business days, inclusive):
 * activities whose time overlaps it, and notes written in it. Shared by the Activities list and the Admin › List
 * Scorecards preview, so both count the same activities. It moves on with the business day on a page left open.
 */
export function useActivityWindowCondition(window: ActivityWindow = ACTIVITY_WINDOWS[0]): FilterCondition {
    const today = useBusinessToday();
    return useMemo<FilterCondition>(
        () => ({ op: 'between', value: addDays(today, -window.back), value2: addDays(today, window.ahead) }),
        [today, window]
    );
}
