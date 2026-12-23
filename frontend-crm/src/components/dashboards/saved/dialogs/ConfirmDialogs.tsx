'use client';

import { useState } from 'react';
import { Box } from '@mui/material';
import { useDashboardMutations } from '@/hooks/queries/useDashboards';
import { useReportShareRoles } from '@/hooks/queries/useReports';
import type { DashboardDto } from '@/types/dashboard.types';
import { dash, type, type Sx } from '../../kit/dash';
import { plural } from '../../kit/numbers';
import { useDesk } from '../../records/desk';
import { failureText } from '../../kit/failureText';
import { saidName } from './DetailsFields';
import { DialogFrame } from './DialogFrame';

export interface ConfirmProps {
    dashboard: DashboardDto;
    onClose: () => void;
}

const NARROW = 420;
const textSx: Sx = { ...type.body, color: dash.ink2, overflowWrap: 'anywhere' };

/** What a dashboard is reset to: what the admin made for the role, or what is built in. */
const RESETS = {
    role: { title: 'Reset to your role’s default?', text: (name: string) => `Your own version of “${name}” goes, and your role’s comes back.` },
    built: { title: 'Reset to the default?', text: (name: string) => `Your own version of “${name}” goes, and the one everybody starts with comes back.` },
} as const;

/** Drops the viewer's own version of a dashboard; `onReset` when it is gone. */
export function ResetDialog({ dashboard, onClose, onReset }: ConfirmProps & { onReset?: () => void }) {
    const desk = useDesk();
    const { resetLayout } = useDashboardMutations();
    const [error, setError] = useState<string | null>(null);
    const reset = async () => {
        setError(null);
        try {
            await resetLayout.mutateAsync(dashboard.id);
            desk.say(dashboard.scope === 'role' ? 'Back to your role’s default' : 'Back to the default');
            onReset?.();
            onClose();
        } catch (failure) {
            setError(failureText(failure, 'Couldn’t reset it. Try again.'));
        }
    };
    const { title, text } = dashboard.scope === 'role' ? RESETS.role : RESETS.built;
    return (
        <DialogFrame title={title} action="Reset" doing="Resetting…" confirm busy={resetLayout.isPending} width={NARROW} error={error} onSubmit={() => void reset()} onClose={onClose}>
            <Box sx={textSx}>{text(dashboard.name)}</Box>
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
