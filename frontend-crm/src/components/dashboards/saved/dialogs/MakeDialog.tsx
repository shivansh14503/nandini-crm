'use client';

import { useRef, useState } from 'react';
import { Box } from '@mui/material';
import { useAuth } from '@/context/AuthContext';
import { useDashboardMutations } from '@/hooks/queries/useDashboards';
import { toWidget, type DashboardDto } from '@/types/dashboard.types';
import { hasAdminArea } from '@/utils/adminRoles';
import { type } from '../../kit/dash';
import { plural } from '../../kit/numbers';
import { useDesk } from '../../records/desk';
import { failureText } from '../../screens/ScreenGate';
import { AudienceField, DescriptionField, formSx, NAME_MAX, NameField, OpensOnField, RolesField, saidName, type Details } from './DetailsFields';
import { DialogFrame } from './DialogFrame';

/** An empty dashboard, a copy of the open one, or the viewer's own copy of the built-in one, which can't be changed. */
export type MakeKind = 'new' | 'copy' | 'mine';

export interface MakeDialogProps {
    kind: MakeKind;
    /** What is copied; null for a new one. */
    source: DashboardDto | null;
    onClose: () => void;
    onMade: (id: string, arrange: boolean) => void;
}

const WORDS: Readonly<Record<MakeKind, { title: string; action: string }>> = {
    new: { title: 'New dashboard', action: 'Create' },
    copy: { title: 'Save a copy', action: 'Save copy' },
    mine: { title: 'Make it yours', action: 'Create and customize' },
};

/** A new dashboard opens on the running month, like the fixed screens; a copy keeps what its dashboard says about itself. */
function startOf(kind: MakeKind, source: DashboardDto | null): Details {
    const empty: Details = { name: '', scope: 'personal', roleIds: [], defaultPeriod: 'this_month', description: '' };
    if (!source) return empty;
    const { name, defaultPeriod, description } = source;
    // The built-in one's description is about itself: it isn't true of what the viewer makes of it.
    if (kind === 'mine') return { ...empty, name: `My ${name.charAt(0).toLowerCase()}${name.slice(1)}`, defaultPeriod };
    return { ...empty, name: `Copy of ${name}`.slice(0, NAME_MAX).trim(), defaultPeriod, description: description ?? '' };
}

/** Makes a dashboard. Only the name is needed, and Enter saves. */
export function MakeDialog({ kind, source, onClose, onMade }: MakeDialogProps) {
    const { user } = useAuth();
    const desk = useDesk();
    const { create } = useDashboardMutations();
    const [start] = useState(() => startOf(kind, source));
    const [details, setDetails] = useState(start);
    const [missing, setMissing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const nameField = useRef<HTMLInputElement>(null);

    // What is on screen is copied; a widget that isn't open to the viewer can't be.
    const shown = source?.widgets ?? [];
    const widgets = shown.filter((widget) => widget.report || widget.builtin).map(toWidget);
    const left = shown.length - widgets.length;
    const change = (next: Partial<Details>) => {
        setDetails((before) => ({ ...before, ...next }));
        if (next.name?.trim()) setMissing(false);
    };

    const save = async () => {
        const name = details.name.trim();
        if (!name) {
            setMissing(true);
            nameField.current?.focus();
            return;
        }
        setError(null);
        try {
            const { scope, roleIds, defaultPeriod, description } = details;
            const made = await create.mutateAsync({ name, description: description.trim() || null, scope, roleIds: scope === 'role' ? roleIds : [], widgets, defaultPeriod });
            desk.say(`Created: ${saidName(made.name)}`);
            onMade(made.id, kind !== 'copy');
        } catch (failure) {
            setError(failureText(failure, 'Couldn’t create it. Try again.'));
        }
    };

    const sharing = kind !== 'mine' && hasAdminArea(user, 'users');
    return (
        <DialogFrame title={WORDS[kind].title} action={WORDS[kind].action} doing="Creating…" busy={create.isPending} typed={details !== start} error={error} onSubmit={() => void save()} onClose={onClose}>
            <Box sx={formSx}>
                {kind === 'mine' && source && <Box sx={type.label}>“{source.name}” can’t be changed. This makes your own copy.</Box>}
                <NameField ref={nameField} value={details.name} onChange={(name) => change({ name })} missing={missing} suggested />
                {kind !== 'mine' && (
                    <>
                        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: sharing ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)' }, gap: '16px' }}>
                            {sharing && <AudienceField value={details.scope} onChange={(scope) => change({ scope })} />}
                            <OpensOnField value={details.defaultPeriod} onChange={(defaultPeriod) => change({ defaultPeriod })} />
                        </Box>
                        {details.scope === 'role' && <RolesField value={details.roleIds} onChange={(roleIds) => change({ roleIds })} />}
                        <DescriptionField value={details.description} onChange={(description) => change({ description })} />
                    </>
                )}
                {left > 0 && <Box sx={type.small}>{`${plural(left, 'widget')} ${left === 1 ? 'isn’t' : 'aren’t'} open to your role and ${left === 1 ? 'stays' : 'stay'} out.`}</Box>}
            </Box>
        </DialogFrame>
    );
}
