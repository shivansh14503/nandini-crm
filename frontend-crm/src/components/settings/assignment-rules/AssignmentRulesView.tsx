'use client';

import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, FormControlLabel, Radio, RadioGroup, Skeleton, Switch, Typography } from '@mui/material';
import AssignmentIndOutlinedIcon from '@mui/icons-material/AssignmentIndOutlined';
import { useQueryClient } from '@tanstack/react-query';
import { AppToast } from '@/components/common/AppToast';
import { ConfirmDeleteDialog, errorMessage, panelHeaderSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useLeaveGuard } from '@/components/settings/useLeaveGuard';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { MASTER_DATA_QUERY_KEY, useMasterData } from '@/hooks/queries/useMasterData';
import { ApiClientError } from '@/services/apiClient';
import { findCrmUser } from '@/services/masterData.store';
import type { AdminSettingDto } from '@/types/adminSettings.types';
import { ASSIGNMENT_RULES_SETTING_KEY, type AssignmentPolicy, type AssignTo } from '@/types/assignmentRules.types';
import { fmtInstant } from '@/utils/formats';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

const LEAVE_MESSAGE = 'You have unsaved assignment rule changes. Leave this page and lose them?';

const ASSIGN_TO_CHOICES: { value: AssignTo; label: string; hint: string }[] = [
    { value: 'anyone', label: 'Anyone', hint: 'Any active user.' },
    {
        value: 'myGroups',
        label: 'People in their security groups',
        hint: 'Themselves and everyone who shares a security group with them, sub-groups included (Admin › Security Groups). Someone in no group can assign only to themselves.',
    },
    {
        value: 'myReports',
        label: 'The people who report to them',
        hint: 'Themselves and everyone below them in Reports to (Admin › Users), at any level. Someone nobody reports to can assign only to themselves.',
    },
];

const isConflict = (err: unknown) => err instanceof ApiClientError && (err.status === 409 || err.details?.code === 'SETTING_VERSION_CONFLICT');

const same = (a: AssignmentPolicy, b: AssignmentPolicy) => a.assignTo === b.assignTo && a.pickersMyGroupsOnly === b.pickersMyGroupsOnly;

const buttonSize = { minHeight: 40 } as const;
const hintSx = { fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.45 } as const;

function Section({ id, title, subtitle, children }: { id: string; title: string; subtitle: string; children: React.ReactNode }) {
    return (
        <Box component="section" aria-labelledby={id} sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0, scrollMarginTop: 16 }}>
            <Box sx={panelHeaderSx}>
                <Typography id={id} component="h2" sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                    {title}
                </Typography>
                <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>{subtitle}</Typography>
            </Box>
            <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 1.5 }}>{children}</Box>
        </Box>
    );
}

/**
 * Admin › Assignment rules (admin plan SEC-07): who people may assign records to (anyone, people in their security
 * groups, the people who report to them) and whether user pickers list only people in the same security groups. One
 * company setting (versioned: a save after another admin's answers 409); the API enforces it on every Assigned To.
 */
export function AssignmentRulesView() {
    const queryClient = useQueryClient();
    const { query, save, reset } = useAdminSetting<AssignmentPolicy>(ASSIGNMENT_RULES_SETTING_KEY);
    useMasterData();
    const [draft, setDraft] = useState<AssignmentPolicy | null>(null);
    const [conflict, setConflict] = useState(false);
    const [confirmReset, setConfirmReset] = useState(false);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });

    // Take the server copy on first load and after every save / reset ("adjust state while rendering").
    const [syncedFrom, setSyncedFrom] = useState<AdminSettingDto<AssignmentPolicy> | undefined>(undefined);
    if (query.data && query.data !== syncedFrom) {
        setSyncedFrom(query.data);
        setDraft({ ...query.data.value });
        setConflict(false);
    }

    const saved = query.data?.value ?? null;
    const dirty = Boolean(draft && saved && !same(draft, saved));
    const pending = save.isPending || reset.isPending;
    useLeaveGuard(dirty, LEAVE_MESSAGE);

    // Admin search links to a section (#assignment-rules-pickers): the sections exist only once the rules have loaded,
    // after the browser's own jump to the anchor, so scroll there then (and when the anchor changes on this page).
    const loaded = Boolean(draft);
    useEffect(() => {
        if (!loaded) return;
        const scrollToHash = () => {
            const id = decodeURIComponent(window.location.hash.slice(1));
            if (id) document.getElementById(id)?.closest('section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        };
        scrollToHash();
        window.addEventListener('hashchange', scrollToHash);
        return () => window.removeEventListener('hashchange', scrollToHash);
    }, [loaded]);

    if (query.isPending || (!draft && !query.isError)) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} aria-busy="true">
                <Skeleton variant="rounded" height={84} sx={{ borderRadius: '12px' }} />
                <Skeleton variant="rounded" height={260} sx={{ borderRadius: '12px' }} />
                <Skeleton variant="rounded" height={140} sx={{ borderRadius: '12px' }} />
            </Box>
        );
    }
    if (!draft || !query.data) {
        return (
            <Alert
                severity="error"
                sx={{ borderRadius: '10px', alignItems: 'center' }}
                action={
                    <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSize }} onClick={() => void query.refetch()} disabled={query.isFetching}>
                        Try again
                    </Button>
                }
            >
                {errorMessage(query.error, 'Could not load the assignment rules.')}
            </Alert>
        );
    }

    const setting = query.data;
    const changedBy = setting.updatedBy ? findCrmUser(setting.updatedBy)?.name || setting.updatedBy : null;
    const changedAt = fmtInstant(setting.updatedAt);

    // Everyone's pickers follow the rules: this tab's user list refreshes now, other people's when theirs next loads.
    const afterWrite = (message: string) => {
        void queryClient.invalidateQueries({ queryKey: MASTER_DATA_QUERY_KEY });
        setToast({ open: true, message, severity: 'success' });
    };

    const onSave = async () => {
        try {
            await save.mutateAsync(draft);
            afterWrite('Assignment rules saved. They apply to the next record anyone saves.');
        } catch (err) {
            if (isConflict(err)) setConflict(true);
            setToast({ open: true, message: errorMessage(err, 'Could not save the assignment rules.'), severity: 'error' });
        }
    };

    const onReset = async () => {
        try {
            await reset.mutateAsync();
            setConfirmReset(false);
            afterWrite('Back to the built-in rules: anyone can assign records to anyone.');
        } catch (err) {
            setConfirmReset(false);
            if (isConflict(err)) setConflict(true);
            setToast({ open: true, message: errorMessage(err, 'Could not reset the assignment rules.'), severity: 'error' });
        }
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2 }}>
                <Box
                    sx={{
                        width: 40,
                        height: 40,
                        borderRadius: '10px',
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        border: '1px solid var(--mui-palette-primary-softBorder)',
                        color: 'var(--crm-text-blue-600)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                    }}
                >
                    <AssignmentIndOutlinedIcon />
                </Box>
                <Box sx={{ flex: 1, minWidth: { xs: 0, sm: 220 }, flexBasis: { xs: 'calc(100% - 56px)', sm: 'auto' } }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        Assignment rules
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25 }}>
                        Who people can assign records to, and who the user pickers list.
                    </Typography>
                </Box>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, width: { xs: '100%', sm: 'auto' } }}>
                    <Button
                        variant="outlined"
                        sx={{ ...secondaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }}
                        disabled={!dirty || pending}
                        onClick={() => saved && setDraft({ ...saved })}
                    >
                        Cancel
                    </Button>
                    <Button variant="contained" sx={{ ...primaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }} disabled={!dirty || pending} onClick={onSave}>
                        {save.isPending ? 'Saving…' : 'Save changes'}
                    </Button>
                </Box>
            </Box>

            {conflict && (
                <Alert
                    severity="warning"
                    sx={{ borderRadius: '10px', fontSize: '0.8rem', alignItems: 'center' }}
                    action={
                        <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSize }} onClick={() => void query.refetch()} disabled={query.isFetching}>
                            Reload
                        </Button>
                    }
                >
                    Someone else changed the assignment rules while you were editing. Reload to see their version (your changes here are dropped).
                </Alert>
            )}

            {query.isError && (
                <Alert severity="warning" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    Could not refresh the assignment rules. Showing the last loaded ones.
                </Alert>
            )}

            {setting.isDefault ? (
                <Alert severity="info" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    Using the CRM&apos;s built-in rules: anyone can assign records to anyone. Change anything below and save to set your company&apos;s own.
                </Alert>
            ) : (
                <Alert severity="success" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    Last changed{changedBy ? ` by ${changedBy}` : ''}
                    {changedAt ? ` on ${changedAt}` : ''}.
                </Alert>
            )}

            <Section id="assignment-rules-assign-to" title="Who people can assign records to" subtitle="Applies to Assigned to (Contract Manager on contracts) in every module, imports included.">
                <RadioGroup
                    aria-labelledby="assignment-rules-assign-to"
                    value={draft.assignTo}
                    onChange={(e) => setDraft({ ...draft, assignTo: e.target.value as AssignTo })}
                    sx={{ gap: 0.5 }}
                >
                    {ASSIGN_TO_CHOICES.map((c) => (
                        <FormControlLabel
                            key={c.value}
                            value={c.value}
                            disabled={pending}
                            control={<Radio size="small" />}
                            sx={{ m: 0, alignItems: 'flex-start', minHeight: 40, '& .MuiRadio-root': { mt: -0.5 } }}
                            label={
                                <Box sx={{ minWidth: 0 }}>
                                    <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>{c.label}</Typography>
                                    <Typography sx={hintSx}>{c.hint}</Typography>
                                </Box>
                            }
                        />
                    ))}
                </RadioGroup>
                <Typography sx={hintSx}>
                    People can always assign a record to themselves, and an edit can keep a record&apos;s current assignee. Converting a lead keeps the
                    lead&apos;s assignee, and a quotation can keep its opportunity&apos;s. Admins (roles with the admin panel) can assign to anyone.
                </Typography>
            </Section>

            <Section id="assignment-rules-pickers" title="User pickers" subtitle="Who the lists of people offer: Assigned to, Lead Given By, filters, attendees and calendars.">
                <FormControlLabel
                    disabled={pending}
                    sx={{ m: 0, alignItems: 'flex-start', minHeight: 40, gap: 1, '& .MuiSwitch-root': { mt: -0.75 } }}
                    control={<Switch checked={draft.pickersMyGroupsOnly} onChange={(e) => setDraft({ ...draft, pickersMyGroupsOnly: e.target.checked })} />}
                    label={
                        <Box sx={{ minWidth: 0 }}>
                            <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>List only people in the same security groups</Typography>
                            <Typography sx={hintSx}>
                                Pickers offer only colleagues who share a security group with the person (sub-groups included). Names already on records
                                still show everywhere. Admins always see everyone.
                            </Typography>
                        </Box>
                    }
                />
            </Section>

            {!setting.isDefault && (
                <Box sx={{ ...surfaceSx, px: 2, py: 1.5, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
                    <Typography sx={{ flex: 1, minWidth: 200, fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                        Go back to the built-in rules: anyone can assign to anyone, and pickers list everyone.
                    </Typography>
                    <Button
                        variant="outlined"
                        sx={{
                            ...secondaryButtonSx,
                            ...buttonSize,
                            '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
                        }}
                        disabled={pending}
                        onClick={() => setConfirmReset(true)}
                    >
                        Reset to built-in rules
                    </Button>
                </Box>
            )}

            <ConfirmDeleteDialog
                open={confirmReset}
                title="Go back to the built-in rules?"
                confirmLabel={reset.isPending ? 'Resetting…' : 'Reset'}
                confirmDisabled={reset.isPending}
                onConfirm={onReset}
                onClose={() => setConfirmReset(false)}
            >
                Anyone can assign records to anyone again, and the user pickers list everyone.
            </ConfirmDeleteDialog>
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
