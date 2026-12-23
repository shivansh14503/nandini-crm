'use client';

import { useRef, useState } from 'react';
import { Box } from '@mui/material';
import { useDashboardMutations, useSavedDashboard } from '@/hooks/queries/useDashboards';
import { ApiClientError } from '@/services/apiClient';
import type { DashboardDto, DashboardUpdateInput } from '@/types/dashboard.types';
import { useDesk } from '../../records/desk';
import { failureText } from '../../screens/ScreenGate';
import { DescriptionField, detailsOf, formSx, NameField, OpensOnField, RolesField, saidName, type Details } from './DetailsFields';
import { DialogFrame } from './DialogFrame';

const sameRoles = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((id) => b.includes(id));

/** Only what differs from the dashboard as it was read. */
function changesOf(typed: Partial<Details>, dashboard: DashboardDto): Omit<DashboardUpdateInput, 'updatedAt'> {
    const name = typed.name?.trim();
    const description = typed.description?.trim();
    return {
        ...(name && name !== dashboard.name ? { name } : {}),
        ...(description !== undefined && description !== (dashboard.description ?? '') ? { description: description || null } : {}),
        ...(typed.defaultPeriod !== undefined && typed.defaultPeriod !== dashboard.defaultPeriod ? { defaultPeriod: typed.defaultPeriod } : {}),
        ...(typed.roleIds && !sameRoles(typed.roleIds, dashboard.roleIds) ? { roleIds: typed.roleIds } : {}),
    };
}

/**
 * Changes what a dashboard is called, what it is for, what it opens on and which roles see it. When somebody else changed
 * it in the meantime, their version is read under what was typed here, and only the fields typed in are saved over it.
 */
export function DetailsDialog({ dashboard, onClose }: { dashboard: DashboardDto; onClose: () => void }) {
    const desk = useDesk();
    const { update } = useDashboardMutations();
    const { refetch } = useSavedDashboard(dashboard.id);
    /** The dashboard as the viewer knows it. */
    const [known, setKnown] = useState(dashboard);
    const [typed, setTyped] = useState<Partial<Details>>({});
    const [missing, setMissing] = useState(false);
    const [reading, setReading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const nameField = useRef<HTMLInputElement>(null);

    const details = { ...detailsOf(known), ...typed };
    const changes = changesOf(typed, known);
    const nameless = !details.name.trim();
    const change = (next: Partial<Details>) => {
        setTyped((before) => ({ ...before, ...next }));
        if (next.name?.trim()) setMissing(false);
    };

    const save = async () => {
        if (nameless) {
            setMissing(true);
            nameField.current?.focus();
            return;
        }
        setError(null);
        try {
            const saved = await update.mutateAsync({ id: known.id, ...changes, updatedAt: known.updatedAt ?? '' });
            desk.say(`Saved: ${saidName(saved.name)}`);
            onClose();
        } catch (failure) {
            if (!(failure instanceof ApiClientError && failure.status === 409)) {
                setError(failureText(failure, 'Couldn’t save it. Try again.'));
                return;
            }
            setReading(true);
            const { data } = await refetch();
            setReading(false);
            const theirs = data && data.updatedAt !== known.updatedAt ? data : null;
            if (theirs) setKnown(theirs);
            setError(theirs ? 'Somebody else just changed this dashboard. Save again to put your changes on top of theirs.' : failureText(failure, ''));
        }
    };

    return (
        <DialogFrame
            title="Dashboard details"
            action="Save changes"
            doing="Saving…"
            busy={update.isPending || reading}
            idle={!nameless && !Object.keys(changes).length}
            typed={nameless || Object.keys(changes).length > 0}
            error={error}
            onSubmit={() => void save()}
            onClose={onClose}
        >
            <Box sx={formSx}>
                <NameField ref={nameField} value={details.name} onChange={(name) => change({ name })} missing={missing} patient />
                {known.scope === 'role' && <RolesField value={details.roleIds} onChange={(roleIds) => change({ roleIds })} />}
                <OpensOnField value={details.defaultPeriod} onChange={(defaultPeriod) => change({ defaultPeriod })} />
                <DescriptionField value={details.description} onChange={(description) => change({ description })} />
            </Box>
        </DialogFrame>
    );
}
