'use client';

import { useState } from 'react';
import { Box } from '@mui/material';
import { useDashboardMutations } from '@/hooks/queries/useDashboards';
import { useReportShareRoles } from '@/hooks/queries/useReports';
import type { DashboardDto } from '@/types/dashboard.types';
import { dash, type, type Sx } from '../../kit/dash';
import { plural } from '../../kit/numbers';
import { useDesk } from '../../records/desk';
import { failureText } from '../../screens/ScreenGate';
import { saidName } from './DetailsFields';
import { DialogFrame } from './DialogFrame';

export interface ConfirmProps {
    dashboard: DashboardDto;
    onClose: () => void;
}

const NARROW = 420;
const textSx: Sx = { ...type.body, color: dash.ink2, overflowWrap: 'anywhere' };

/** Drops the viewer's own arrangement of a role dashboard. */
export function ResetDialog({ dashboard, onClose }: ConfirmProps) {
    const desk = useDesk();
    const { resetLayout } = useDashboardMutations();
    const [error, setError] = useState<string | null>(null);
    const reset = async () => {
        setError(null);
        try {
            await resetLayout.mutateAsync(dashboard.id);
            desk.say('Back to your role’s default');
            onClose();
        } catch (failure) {
            setError(failureText(failure, 'Couldn’t reset it. Try again.'));
        }
    };
    return (
        <DialogFrame title="Reset to your role’s default?" action="Reset" doing="Resetting…" confirm busy={resetLayout.isPending} width={NARROW} error={error} onSubmit={() => void reset()} onClose={onClose}>
            <Box sx={textSx}>Your own version of “{dashboard.name}” goes, and your role’s comes back.</Box>
        </DialogFrame>
    );
}

/** Deletes a dashboard: for a role dashboard, says who loses it. */
export function DeleteDialog({ dashboard, onClose, onDeleted }: ConfirmProps & { onDeleted: () => void }) {
    const desk = useDesk();
    const { remove } = useDashboardMutations();
    const [error, setError] = useState<string | null>(null);
    const shared = dashboard.scope === 'role' && dashboard.roleIds.length > 0;
    const { data } = useReportShareRoles(shared);
    // A role that was deleted since loses nothing.
    const names = data?.filter((role) => dashboard.roleIds.includes(role.id)).map((role) => role.name);
    const count = names?.length ?? dashboard.roleIds.length;

    const drop = async () => {
        setError(null);
        try {
            await remove.mutateAsync(dashboard.id);
            desk.say(`Deleted: ${saidName(dashboard.name)}`);
            onDeleted();
        } catch (failure) {
            setError(failureText(failure, 'Couldn’t delete it. Try again.'));
        }
    };
    return (
        <DialogFrame title={`Delete “${dashboard.name}”?`} action="Delete" doing="Deleting…" confirm danger busy={remove.isPending} width={NARROW} error={error} onSubmit={() => void drop()} onClose={onClose}>
            <Box sx={{ ...textSx, display: 'grid', gap: '6px' }}>
                {shared && count > 0 && (
                    <Box>
                        <Box component="strong" sx={{ fontWeight: 600, color: dash.ink }}>
                            {plural(count, 'role')} {count === 1 ? 'loses' : 'lose'} it
                        </Box>
                        {names?.length ? `: ${names.join(', ')}.` : '.'}
                    </Box>
                )}
                <Box>You can’t get it back. The reports it shows stay.</Box>
            </Box>
        </DialogFrame>
    );
}
