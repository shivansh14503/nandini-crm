'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Alert, Autocomplete, Box, Button, Checkbox, FormControlLabel, IconButton, InputAdornment, Radio, RadioGroup, Skeleton, Switch, TextField, Tooltip, Typography } from '@mui/material';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import PercentOutlinedIcon from '@mui/icons-material/PercentOutlined';
import { AppToast } from '@/components/common/AppToast';
import { keyedOption } from '@/components/common/keyedOption';
import { deleteIconButtonSx } from '@/components/settings/duplicate-rules/duplicateRulesUi';
import { errorMessage, inputSx, panelHeaderSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useLeaveGuard } from '@/components/settings/useLeaveGuard';
import { ROUTES } from '@/config/constants';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { DISCOUNT_POLICY_KEY, useDiscountPolicyOptions } from '@/hooks/queries/useDiscountPolicy';
import { APPROVALS_KEY } from '@/hooks/queries/useApprovals';
import { ApiClientError } from '@/services/apiClient';
import { useQueryClient } from '@tanstack/react-query';
import type { AdminSettingDto } from '@/types/adminSettings.types';
import {
    DISCOUNT_POLICY_ACTIONS,
    DISCOUNT_POLICY_MODULES,
    DISCOUNT_POLICY_SETTING_KEY,
    MAX_POLICY_ROLES,
    type DiscountLimits,
    type DiscountPolicy,
    type DiscountPolicyAction,
    type DiscountPolicyModule,
} from '@/types/discountPolicy.types';
import { moduleNavLabel } from '@/types/formConfig.types';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { AdminPageHeader } from '@/components/settings/AdminPageHeader';
import { SaveActions } from '@/components/common/SaveActions';

const LEAVE_MESSAGE = 'You have unsaved discount policy changes. Leave this page and lose them?';

const ACTION_CHOICES: Record<DiscountPolicyAction, { label: string; hint: string }> = {
    block: { label: "Don't allow the save", hint: 'The person sees which line or discount is over their limit and must lower it, or ask someone with a higher limit to enter it.' },
    approval: {
        label: 'Save it, then ask to send it for approval',
        hint: 'The record is saved. The person is asked to send it for approval (Admin › Automation › Approvals) or to change the discount: a quotation once it is saved, an opportunity only when it is changed to Closed Won (a built-in rule in Workflows › Opportunities). Nothing is sent until they click Send for approval; once sent, the record can’t be changed until it is decided. Until it is approved, what its approval process holds waits (a quotation’s PDF and emails, closing a deal as won).',
    },
};

const isConflict = (err: unknown) => err instanceof ApiClientError && (err.status === 409 || err.details?.code === 'SETTING_VERSION_CONFLICT');
const buttonSize = { minHeight: 40 } as const;
const hintSx = { fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.45 } as const;

/** A percentage as typed → the limit, null for "no limit", or undefined when it isn't 0 to 100 with at most 2 decimals. */
function percentOf(text: string): number | null | undefined {
    if (!text.trim()) return null;
    const n = Number(text);
    return Number.isFinite(n) && n >= 0 && n <= 100 && Math.round(n * 100) === n * 100 ? n : undefined;
}

function Section({ id, title, subtitle, children }: { id: string; title: string; subtitle: string; children: React.ReactNode }) {
    return (
        <Box component="section" aria-labelledby={id} sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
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

interface LimitsRowProps {
    /** Who the limits are for ("Everyone else", a role's name). */
    name: string;
    limits: DiscountLimits;
    disabled: boolean;
    onChange: (next: DiscountLimits) => void;
    onRemove?: () => void;
}

/** One set of limits: line %, lump sum % (empty: no limit) and whether below MSP is allowed. */
function LimitsRow({ name, limits, disabled, onChange, onRemove }: LimitsRowProps) {
    // The text as typed, so "12." or an out-of-range number can be shown with its error instead of being dropped.
    const [line, setLine] = useState(limits.lineDiscountPercent === null ? '' : String(limits.lineDiscountPercent));
    const [lump, setLump] = useState(limits.lumpSumPercent === null ? '' : String(limits.lumpSumPercent));
    const percentField = (label: string, text: string, setText: (v: string) => void, key: 'lineDiscountPercent' | 'lumpSumPercent') => {
        const bad = percentOf(text) === undefined;
        return (
            <TextField
                size="small"
                type="number"
                label={label}
                value={text}
                disabled={disabled}
                placeholder="No limit"
                error={bad}
                helperText={bad ? '0 to 100, at most 2 decimals.' : undefined}
                onChange={(e) => {
                    setText(e.target.value);
                    const parsed = percentOf(e.target.value);
                    if (parsed !== undefined) onChange({ ...limits, [key]: parsed });
                }}
                slotProps={{
                    htmlInput: { min: 0, max: 100, step: 'any', 'aria-label': `${label}, ${name}` },
                    input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
                    inputLabel: { shrink: true },
                }}
                sx={{ ...inputSx, flex: '1 1 150px', minWidth: 0 }}
            />
        );
    };
    return (
        <Box
            component="li"
            sx={{
                listStyle: 'none',
                p: 1.25,
                borderRadius: '10px',
                border: '1px solid var(--mui-palette-border-main)',
                backgroundColor: 'var(--mui-palette-background-paper)',
                display: 'flex',
                gap: 1.25,
                flexWrap: 'wrap',
                alignItems: 'flex-start',
                minWidth: 0,
            }}
        >
            <Typography sx={{ flex: '1 1 160px', minWidth: 0, pt: 1, fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{name}</Typography>
            {percentField('Line item discount', line, setLine, 'lineDiscountPercent')}
            {percentField('Lump Sum Discount', lump, setLump, 'lumpSumPercent')}
            <FormControlLabel
                disabled={disabled}
                sx={{ m: 0, minHeight: 40, flex: '0 0 auto' }}
                control={<Checkbox size="small" checked={limits.belowMsp} onChange={(e) => onChange({ ...limits, belowMsp: e.target.checked })} />}
                label={<Typography sx={{ fontSize: '0.84rem' }}>May sell below MSP</Typography>}
            />
            {onRemove && (
                <Tooltip title="Remove role">
                    <IconButton aria-label={`Remove ${name}`} sx={deleteIconButtonSx} disabled={disabled} onClick={onRemove}>
                        <DeleteOutlineRoundedIcon fontSize="small" />
                    </IconButton>
                </Tooltip>
            )}
        </Box>
    );
}

/**
 * Admin › Sales setup › Discount policy (SAL-03, Jira CRM-424): the highest discount each role may give on a line item
 * and as a Lump Sum Discount, whether it may sell below a product's MSP, the modules it covers and what happens over
 * the limit (the save is refused, or the record is saved and needs approval, which its editor is asked to send it for). One company setting, off by default.
 */
export function DiscountPolicyView() {
    const queryClient = useQueryClient();
    const { query, save } = useAdminSetting<DiscountPolicy>(DISCOUNT_POLICY_SETTING_KEY);
    const options = useDiscountPolicyOptions();
    const [draft, setDraft] = useState<DiscountPolicy | null>(null);
    const [conflict, setConflict] = useState(false);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });

    // Take the server copy on first load and after every save ("adjust state while rendering").
    // `round` remounts the limit rows, which hold the percentages as typed.
    const [syncedFrom, setSyncedFrom] = useState<AdminSettingDto<DiscountPolicy> | undefined>(undefined);
    const [round, setRound] = useState(0);
    if (query.data && query.data !== syncedFrom) {
        setSyncedFrom(query.data);
        setDraft(structuredClone(query.data.value));
        setRound(round + 1);
        setConflict(false);
    }

    const saved = query.data?.value ?? null;
    const dirty = Boolean(draft && saved && JSON.stringify(draft) !== JSON.stringify(saved));
    const pending = save.isPending;
    useLeaveGuard(dirty, LEAVE_MESSAGE);

    if (query.isPending || (!draft && !query.isError)) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} aria-busy="true">
                <Skeleton variant="rounded" height={84} sx={{ borderRadius: '12px' }} />
                <Skeleton variant="rounded" height={260} sx={{ borderRadius: '12px' }} />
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
                {errorMessage(query.error, 'Could not load the discount policy.')}
            </Alert>
        );
    }

    const roles = options.data?.roles ?? [];
    const roleName = (id: number) => roles.find((r) => r.id === id)?.name ?? (options.data ? 'Deleted role' : '…');
    const freeRoles = roles.filter((r) => !draft.roles.some((row) => row.roleId === r.id));
    const set = (patch: Partial<DiscountPolicy>) => setDraft({ ...draft, ...patch });
    const toggleModule = (module: DiscountPolicyModule, on: boolean) => set({ modules: DISCOUNT_POLICY_MODULES.filter((m) => (m === module ? on : draft.modules.includes(m))) });
    const modulesIssue = draft.modules.length === 0 ? 'Pick at least one module.' : null;
    const approvalsOff = draft.action === 'approval' && options.data && !options.data.approvalsEnabled;

    const onSave = async () => {
        try {
            await save.mutateAsync(draft);
            // The hint on the forms follows the policy, and a policy that sends for approval may have made its process.
            void queryClient.invalidateQueries({ queryKey: DISCOUNT_POLICY_KEY });
            void queryClient.invalidateQueries({ queryKey: APPROVALS_KEY });
            setToast({ open: true, message: 'Discount policy saved. It applies to the next quotation or opportunity anyone saves.', severity: 'success' });
        } catch (err) {
            if (isConflict(err)) setConflict(true);
            setToast({ open: true, message: errorMessage(err, 'Could not save the discount policy.'), severity: 'error' });
        }
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <AdminPageHeader
                icon={<PercentOutlinedIcon />}
                title="Discount policy"
                description={
                    <>
                        How much discount each role may give on line items and as a Lump Sum Discount, and who may sell below a product&apos;s MSP. A
                        product can set its own line limit, or none, with its Maximum Discount.
                    </>
                }
                actions={
                    <SaveActions
                        onCancel={() => setSyncedFrom(undefined)}
                        cancelDisabled={!dirty}
                        onSave={() => void onSave()}
                        saving={pending}
                        saveDisabled={!dirty || Boolean(modulesIssue)}
                    />
                }
            />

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
                    Someone else changed the discount policy while you were editing. Reload to see their version (your changes here are dropped).
                </Alert>
            )}
            {options.isError && <Alert severity="error">{errorMessage(options.error, 'Could not load the roles.')}</Alert>}

            <Section id="discount-policy-switch" title="Policy" subtitle="Off: any discount can be saved, as before.">
                <FormControlLabel
                    disabled={pending}
                    sx={{ m: 0, minHeight: 40, gap: 1 }}
                    control={<Switch checked={draft.enabled} onChange={(e) => set({ enabled: e.target.checked })} />}
                    label={<Typography sx={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>{draft.enabled ? 'The discount policy is on' : 'The discount policy is off'}</Typography>}
                />
                <Box>
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-700)' }}>Applies to</Typography>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2 }}>
                        {DISCOUNT_POLICY_MODULES.map((module) => (
                            <FormControlLabel
                                key={module}
                                disabled={pending}
                                sx={{ m: 0, minHeight: 40 }}
                                control={<Checkbox size="small" checked={draft.modules.includes(module)} onChange={(e) => toggleModule(module, e.target.checked)} />}
                                label={<Typography sx={{ fontSize: '0.84rem' }}>{moduleNavLabel(module)}</Typography>}
                            />
                        ))}
                    </Box>
                    {modulesIssue && <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-error-main)' }}>{modulesIssue}</Typography>}
                </Box>
            </Section>

            <Section id="discount-policy-action" title="When a save goes over the limit" subtitle="The limits of the person saving count, whoever owns the record.">
                <RadioGroup aria-labelledby="discount-policy-action" value={draft.action} onChange={(e) => set({ action: e.target.value as DiscountPolicyAction })} sx={{ gap: 0.5 }}>
                    {DISCOUNT_POLICY_ACTIONS.map((action) => (
                        <FormControlLabel
                            key={action}
                            value={action}
                            disabled={pending}
                            control={<Radio size="small" />}
                            sx={{ m: 0, alignItems: 'flex-start', minHeight: 40, '& .MuiRadio-root': { mt: -0.5 } }}
                            label={
                                <Box sx={{ minWidth: 0 }}>
                                    <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>{ACTION_CHOICES[action].label}</Typography>
                                    <Typography sx={hintSx}>{ACTION_CHOICES[action].hint}</Typography>
                                </Box>
                            }
                        />
                    ))}
                </RadioGroup>
                {draft.action === 'approval' && (
                    <Alert severity={approvalsOff ? 'warning' : 'info'} sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                        {approvalsOff
                            ? 'Approvals are switched off, so saves over the limit are not allowed until you turn them on. '
                            : 'Saving makes an approval process named "Over the discount policy" for each module that has none: the manager of the person who saved approves. '}
                        <Box component={Link} href={ROUTES.ADMIN_APPROVALS} sx={{ color: 'var(--crm-text-blue-700)', fontWeight: 600 }}>
                            Open Approvals
                        </Box>{' '}
                        to {approvalsOff ? 'turn them on' : 'change who approves'}.
                    </Alert>
                )}
                <Typography sx={hintSx}>
                    Editing a record doesn&apos;t count a discount that was already on it: only what the save raises is checked. A new quotation starts from its
                    opportunity&apos;s discounts, and a revision from the version it revises.
                </Typography>
            </Section>

            <Section id="discount-policy-limits" title="Limits" subtitle="A percentage left empty means no limit. A role without a row of its own follows Everyone else.">
                <Box component="ul" sx={{ m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {draft.roles.map((row) => (
                        <LimitsRow
                            key={`${row.roleId}:${round}`}
                            name={roleName(row.roleId)}
                            limits={row}
                            disabled={pending}
                            onChange={(next) => set({ roles: draft.roles.map((r) => (r.roleId === row.roleId ? { ...next, roleId: row.roleId } : r)) })}
                            onRemove={() => set({ roles: draft.roles.filter((r) => r.roleId !== row.roleId) })}
                        />
                    ))}
                    <LimitsRow key={`everyone:${round}`} name="Everyone else" limits={draft.everyone} disabled={pending} onChange={(everyone) => set({ everyone })} />
                </Box>
                <Autocomplete
                    size="small"
                    options={freeRoles}
                    value={null}
                    blurOnSelect
                    disabled={pending || draft.roles.length >= MAX_POLICY_ROLES || freeRoles.length === 0}
                    getOptionLabel={(r) => r.name}
                    isOptionEqualToValue={(a, b) => a.id === b.id}
                    renderOption={(props, r) => keyedOption(props, r.id, r.name)}
                    onChange={(_, role) => role && set({ roles: [...draft.roles, { roleId: role.id, ...draft.everyone }] })}
                    renderInput={(params) => <TextField {...params} label="Add a role with its own limits" sx={inputSx} />}
                    sx={{ width: '100%', maxWidth: 360 }}
                />
                <Typography sx={hintSx}>
                    Line item discount is a percentage of the line&apos;s Gross Amount; Lump Sum Discount is a percentage of the Total Taxable Amount. Below MSP
                    compares a line&apos;s rate after its discount with the product&apos;s MSP in the Product Catalog (products without an MSP are never below it).
                </Typography>
                <Alert severity="info" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    <Box component="span" sx={{ fontWeight: 700 }}>
                        Per-product limits.
                    </Box>{' '}
                    Each product in the Product Catalog has a Maximum Discount: <b>Follow the policy</b> (the default) uses the line limit above;{' '}
                    <b>No limit</b> means its lines are never checked, not even against its MSP; <b>Own limit</b> uses the product&apos;s Maximum Discount (%)
                    instead of the role&apos;s line limit, for every role. The Lump Sum Discount limit always comes from the rows above.{' '}
                    <Box component={Link} href={ROUTES.PRODUCTS} sx={{ color: 'var(--crm-text-blue-700)', fontWeight: 600 }}>
                        Open the Product Catalog
                    </Box>
                </Alert>
            </Section>

            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
