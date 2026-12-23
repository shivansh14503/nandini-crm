'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { useScreen } from '@/hooks/queries/useDashboardScreens';
import { ApiClientError } from '@/services/apiClient';
import type { ScreenInput } from '@/services/dashboard.service';
import type { DashboardFilters } from '@/types/dashboard.types';
import type { ScreenDtos, ScreenKey } from '@/types/dashboardScreens.types';
import { surface } from '../kit/dash';
import { FailNote } from '../kit/States';

export interface ScreenProps {
    /** The people and period the page is narrowed to; null while it isn't known yet whom the viewer may pick. */
    filters: DashboardFilters | null;
}

/** Why something couldn't be read: the server's own words when it refused, one plain line when it broke. */
export function failureText(error: unknown, otherwise: string): string {
    const status = error instanceof ApiClientError ? (error.status ?? 0) : 0;
    return status >= 400 && status < 500 ? (error as ApiClientError).message : otherwise;
}

export interface ScreenGateProps<K extends ScreenKey> {
    screen: K;
    /** What the screen is asked for; null = not yet. */
    input: ScreenInput | null;
    /** The shape of what is coming, while it is read for the first time. */
    ghost: ReactNode;
    /** For an account without a record to count: what will show here, and the button that starts it (an `EmptyNote`). */
    empty: ReactNode;
    /** `stale`: the numbers are still those of the people or period picked before. */
    children: (data: ScreenDtos[K], stale: boolean) => ReactNode;
}

/** Reads a screen once for everything on it, and shows what there is to show until there are numbers. */
export function ScreenGate<K extends ScreenKey>({ screen, input, ghost, empty, children }: ScreenGateProps<K>) {
    const { data, error, isPlaceholderData, refetch } = useScreen(screen, input);
    if (data) return data.empty ? <Box sx={{ ...surface, display: 'flex', minHeight: 320 }}>{empty}</Box> : children(data, isPlaceholderData);
    if (error) return <FailNote onRetry={() => void refetch()}>{failureText(error, 'Couldn’t read these numbers.')}</FailNote>;
    return ghost;
}
