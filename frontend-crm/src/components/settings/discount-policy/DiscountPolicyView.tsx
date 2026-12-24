'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Alert, Box, Button, Checkbox, FormControlLabel, InputAdornment, Skeleton, Switch, TextField, Typography } from '@mui/material';
import PercentOutlinedIcon from '@mui/icons-material/PercentOutlined';
import { useQueryClient } from '@tanstack/react-query';
import { AppToast } from '@/components/common/AppToast';
import { SaveActions } from '@/components/common/SaveActions';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { AdminPageHeader } from '@/components/settings/AdminPageHeader';
import { errorMessage, inputSx, panelHeaderSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useLeaveGuard } from '@/components/settings/useLeaveGuard';
import { ROUTES } from '@/config/constants';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { APPROVALS_KEY } from '@/hooks/queries/useApprovals';
import { DISCOUNT_POLICY_KEY, useDiscountPolicyStatus } from '@/hooks/queries/useDiscountPolicy';
import { EXEMPT_FROM_DISCOUNT_POLICY, FOLLOW_DISCOUNT_POLICY, OWN_DISCOUNT_LIMIT } from '@/lib/line-items/discountBenefit';
import { ApiClientError } from '@/services/apiClient';
import type { AdminSettingDto } from '@/types/adminSettings.types';
import { DISCOUNT_POLICY_SETTING_KEY, type DiscountPolicy } from '@/types/discountPolicy.types';

const LEAVE_MESSAGE = 'You have unsaved discount policy changes. Leave this page and lose them?';

const isConflict = (err: unknown) => err instanceof ApiClientError && (err.status === 409 || err.details?.code === 'SETTING_VERSION_CONFLICT');
const buttonSize = { minHeight: 40 } as const;
const hintSx = { fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 } as const;
const labelSx = { fontSize: '0.85rem', fontWeight: 600, color: 'var(--crm-slate-900)' } as const;
const linkSx = { color: 'var(--crm-text-blue-700)', fontWeight: 600 } as const;
const alertSx = { borderRadius: '10px', fontSize: '0.8rem' } as const;

/** A percentage as typed: null when empty, undefined when it isn't 0 to 100 with at most 2 decimals. */
function percentOf(text: string): number | null | undefined {
    const typed = text.trim();
    if (!typed) return null;
    const n = Number(typed);
    return /^\d+(\.\d{1,2})?$/.test(typed) && n <= 100 ? n : undefined;
}
const percentText = (percent: number | null) => (percent === null ? '' : String(percent));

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

interface ChoiceProps {
    label: string;
    hint: string;
    checked: boolean;
    disabled: boolean;
    onChange: (checked: boolean) => void;
}

/** A tick box with what it does under its name. */
function Choice({ label, hint, checked, disabled, onChange }: ChoiceProps) {
    return (
        <FormControlLabel
            disabled={disabled}
            sx={{ m: 0, minHeight: 40, alignItems: 'flex-start', '& .MuiCheckbox-root': { mt: -0.75 } }}
            control={<Checkbox size="small" checked={checked} onChange={(e) => onChange(e.target.checked)} />}
            label={
                <Box sx={{ minWidth: 0 }}>
                    <Typography sx={labelSx}>{label}</Typography>
                    <Typography sx={hintSx}>{hint}</Typography>
                </Box>
            }
        />
    );
}

/**
 * Admin › Sales setup › Discount policy (Jira CRM-697): when an opportunity's discounts need approval. The permissible
 * discount of products without one of their own, which of the two checks run (each product, the combined benefit of the
 * deal) and what the benefit counts. One company setting, off by default; who approves is set in Approvals and when it
 * is asked in Workflows.
 */
export function DiscountPolicyView() {
    const queryClient = useQueryClient();
    const { query, save } = useAdminSetting<DiscountPolicy>(DISCOUNT_POLICY_SETTING_KEY);
    const status = useDiscountPolicyStatus();
    const [draft, setDraft] = useState<DiscountPolicy | null>(null);
    /** The default percentage as typed, so "12." or an out-of-range number shows with its error instead of being dropped. */
    const [typedPercent, setTypedPercent] = useState('');
    const [conflict, setConflict] = useState(false);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });

    // Take the server copy on first load and after every save ("adjust state while rendering").
    const [syncedFrom, setSyncedFrom] = useState<AdminSettingDto<DiscountPolicy> | undefined>(undefined);
    if (query.data && query.data !== syncedFrom) {
        setSyncedFrom(query.data);
        setDraft(query.data.value);
        setTypedPercent(percentText(query.data.value.defaultPercent));
        setConflict(false);
    }

    const saved = query.data?.value ?? null;
    const defaultPercent = percentOf(typedPercent);
    const dirty = Boolean(draft && saved && (defaultPercent !== saved.defaultPercent || JSON.stringify({ ...draft, defaultPercent: null }) !== JSON.stringify({ ...saved, defaultPercent: null })));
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
    if (!draft || !saved) {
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

    const set = (patch: Partial<DiscountPolicy>) => setDraft({ ...draft, ...patch });
    const percentIssue =
        defaultPercent === undefined ? 'Enter 0 to 100, with at most 2 decimals.' : draft.enabled && defaultPercent === null ? 'Enter it before you switch the policy on.' : null;
    const checksIssue = draft.enabled && !draft.checkProducts && !draft.checkCombined ? 'Pick at least one check, or switch the policy off.' : null;
    const approvalsOff = status.data?.approvalsEnabled === false;
    // Saving the policy as on makes the process when no process tests it; one that is switched off is left alone.
    const notAsked = saved.enabled && draft.enabled && status.data?.asked === false;

    const onSave = async () => {
        if (defaultPercent === undefined) return;
        try {
            await save.mutateAsync({ ...draft, defaultPercent });
            // The opportunity form follows the policy, and a policy that is switched on may have made its approval process.
            void queryClient.invalidateQueries({ queryKey: DISCOUNT_POLICY_KEY });
            void queryClient.invalidateQueries({ queryKey: APPROVALS_KEY });
            setToast({ open: true, message: 'Discount policy saved. It applies to the next opportunity anyone closes as won.', severity: 'success' });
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
                description="When an opportunity's discounts need approval before it can be Closed Won. The same for everyone; quotations aren't checked."
                actions={
                    <SaveActions
                        onCancel={() => setSyncedFrom(undefined)}
                        cancelDisabled={!dirty}
                        onSave={() => void onSave()}
                        saving={pending}
                        saveDisabled={!dirty || Boolean(percentIssue || checksIssue)}
                    />
                }
            />

            {conflict && (
                <Alert
                    severity="warning"
                    sx={{ ...alertSx, alignItems: 'center' }}
                    action={
                        <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSize }} onClick={() => void query.refetch()} disabled={query.isFetching}>
                            Reload
                        </Button>
                    }
                >
                    Someone else changed the discount policy while you were editing. Reload to see their version (your changes here are dropped).
                </Alert>
            )}

            <Section id="discount-policy-switch" title="Policy" subtitle="Off: no opportunity needs approval for its discounts.">
                <FormControlLabel
                    disabled={pending}
                    sx={{ m: 0, minHeight: 40, gap: 1 }}
                    control={<Switch checked={draft.enabled} onChange={(e) => set({ enabled: e.target.checked })} />}
                    label={<Typography sx={labelSx}>{draft.enabled ? 'The discount policy is on' : 'The discount policy is off'}</Typography>}
                />
                {draft.enabled && (approvalsOff || notAsked) && (
                    <Alert severity="warning" sx={alertSx}>
                        {approvalsOff
                            ? 'Approvals are switched off, so no discount is checked until you turn them on. '
                            : 'No approval process asks for the policy, so no discount is checked. Switch on a process for opportunities that tests “Over the Discount Policy” and holds Closed Won. '}
                        <Box component={Link} href={ROUTES.ADMIN_APPROVALS} sx={linkSx}>
                            Open Approvals
                        </Box>
                    </Alert>
                )}
            </Section>

            <Section id="discount-policy-percent" title="Permissible discount" subtitle="How much discount a product may have without approval.">
                <TextField
                    size="small"
                    type="number"
                    label="Default permissible discount"
                    value={typedPercent}
                    disabled={pending}
                    required={draft.enabled}
                    error={Boolean(percentIssue)}
                    helperText={percentIssue ?? 'Counts for every product without a limit of its own, and for products typed by hand.'}
                    onChange={(e) => setTypedPercent(e.target.value)}
                    slotProps={{
                        htmlInput: { min: 0, max: 100, step: 'any' },
                        input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
                        inputLabel: { shrink: true },
                    }}
                    sx={{ ...inputSx, width: '100%', maxWidth: 420 }}
                />
                <Typography sx={hintSx}>
                    A product can differ, with its Maximum Discount: <b>{FOLLOW_DISCOUNT_POLICY}</b> uses the percentage above, <b>{OWN_DISCOUNT_LIMIT}</b> uses the
                    product&apos;s own Maximum Discount (%), and <b>{EXEMPT_FROM_DISCOUNT_POLICY}</b> leaves it out of both checks and of every total below.{' '}
                    <Box component={Link} href={ROUTES.PRODUCTS} sx={linkSx}>
                        Open the Product Catalog
                    </Box>
                </Typography>
            </Section>

            <Section id="discount-policy-checks" title="What is checked" subtitle="Approval is needed when either check finds something over.">
                <Choice
                    label="Individual product discount"
                    hint="A product is over when its discount is more than its permissible discount."
                    checked={draft.checkProducts}
                    disabled={pending}
                    onChange={(checkProducts) => set({ checkProducts })}
                />
                <Choice
                    label="Combined opportunity benefit"
                    hint="The permissible limit is the permissible discount of every product, in rupees, added up. The deal is over when everything it gives away comes to more than that."
                    checked={draft.checkCombined}
                    disabled={pending}
                    onChange={(checkCombined) => set({ checkCombined })}
                />
                {checksIssue && <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-error-main)' }}>{checksIssue}</Typography>}
                <Box role="group" aria-labelledby="discount-policy-benefit" sx={{ pl: { xs: 1.5, sm: 4 }, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    <Typography id="discount-policy-benefit" sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-700)' }}>
                        Counted in the combined benefit, on top of the product discounts
                    </Typography>
                    <Choice
                        label="Commission"
                        hint="The opportunity's Commission Amount, while Commission is Yes."
                        checked={draft.countCommission}
                        disabled={pending || !draft.checkCombined}
                        onChange={(countCommission) => set({ countCommission })}
                    />
                    <Choice
                        label="Lump Sum Discount"
                        hint="The discount taken off the opportunity's Total Taxable Amount."
                        checked={draft.countLumpSum}
                        disabled={pending || !draft.checkCombined}
                        onChange={(countLumpSum) => set({ countLumpSum })}
                    />
                </Box>
            </Section>

            <Section id="discount-policy-approval" title="Approval" subtitle="Any discount can be saved; the approval is asked for when the deal is won.">
                <Typography sx={{ fontSize: '0.82rem', color: 'var(--crm-slate-900)', lineHeight: 1.6 }}>
                    <b>Who approves</b> is set in{' '}
                    <Box component={Link} href={ROUTES.ADMIN_APPROVALS} sx={linkSx}>
                        Approvals
                    </Box>
                    . When no process there tests the policy, saving it as on makes one named “Over the discount policy”: the manager of the person who closes the deal
                    approves, and an admin with no manager needs no approval.
                </Typography>
                <Typography sx={{ fontSize: '0.82rem', color: 'var(--crm-slate-900)', lineHeight: 1.6 }}>
                    <b>When it is asked</b> is set in{' '}
                    <Box component={Link} href={ROUTES.ADMIN_WORKFLOWS} sx={linkSx}>
                        Workflows
                    </Box>
                    : when an opportunity is changed to Closed Won, and when a sub-opportunity is marked as Closed Won, which checks the whole opportunity.
                </Typography>
            </Section>

            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
