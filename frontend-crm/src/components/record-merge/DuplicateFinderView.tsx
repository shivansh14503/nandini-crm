'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, FormControl, FormHelperText, InputLabel, MenuItem, Skeleton, Typography } from '@mui/material';
import { Select } from '@/components/common/Select';
import JoinInnerOutlinedIcon from '@mui/icons-material/JoinInnerOutlined';
import { AppToast } from '@/components/common/AppToast';
import { EmptyState, PillTabs, errorMessage, inputSx } from '@/components/settings/form-customization/builderUi';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { usePermissions } from '@/hooks/usePermissions';
import { queryKeys } from '@/hooks/queries/queryKeys';
import { DUPLICATE_FINDER_KEY, useDismissDuplicates, useDuplicateGroups, useFinderRules } from '@/hooks/queries/useDuplicateFinder';
import { FINDER_MODULES, type DuplicateGroup, type DuplicateGroupMember, type FinderModule, type FinderRule } from '@/types/duplicates.types';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { ConfirmDismissDialog } from './ConfirmDismissDialog';
import { DuplicateGroupCard } from './DuplicateGroupCard';
import { FINDER_MODULE_LABEL, FINDER_MODULE_SERIES, finderNoun, finderRuleDescription, outlinedActionSx } from './duplicateFinderUi';
import { FinderRecordDrawer } from './FinderRecordDrawer';
import { PickMergePairDialog } from './PickMergePairDialog';
import { RecordMergeDialog, type MergeOutcome } from './RecordMergeDialog';

type Toast = { open: boolean; message: string; severity: 'success' | 'error' | 'info' };

/**
 * Duplicate finder (DAT-02 PR 1, Jira CRM-260), Admin › Data › Duplicates only (owner decision: nothing on forms,
 * record drawers or lists): groups of records of one module (Leads / Contacts / Organizations tabs) that share a
 * value under one duplicate rule (mobile, email, GST Number, PAN, company name), oldest record first. Every group is
 * listed; records the admin can't open are counted, not shown. "Not duplicates" hides a group for everyone; "Ignore
 * this value" hides every group of a placeholder value. "Compare & merge" (PR 3) merges two records of a group (a
 * larger group asks which two first); the result offers Undo and opens the kept record.
 *
 * `onMerged` hands the merge's outcome to the Duplicates page, which shows its result snackbar (and, for a background
 * merge, refreshes the screens when it ends) above the module and tab switches.
 */
export function DuplicateFinderView({ onMerged }: { onMerged: (outcome: MergeOutcome) => void }) {
    useDisplayFormats(); // dates and counts follow an admin's format change
    const [module, setModule] = useState<FinderModule>('leads');

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <PillTabs
                items={FINDER_MODULES.map((m) => ({ key: m, label: FINDER_MODULE_LABEL[m] }))}
                value={module}
                onChange={setModule}
                sx={{ p: 0.5, borderRadius: '10px', backgroundColor: 'var(--mui-palette-background-subtle)', border: '1px solid var(--mui-palette-border-main)' }}
            />
            {/* Keyed: each module keeps its own rule choice and groups. */}
            <ModuleFinder key={module} module={module} onMerged={onMerged} />
        </Box>
    );
}

function ModuleFinder({ module, onMerged }: { module: FinderModule; onMerged: (outcome: MergeOutcome) => void }) {
    const showRecordNumber = useShowRecordNumber();
    const showNumber = showRecordNumber(FINDER_MODULE_SERIES[module]);
    // A merge also needs the module's Edit permission (and edit access to both records, checked by the API).
    const { can } = usePermissions();
    const canEditModule = can(module, 'edit');
    const rulesQuery = useFinderRules(module);
    const rules = useMemo(() => rulesQuery.data?.rules ?? [], [rulesQuery.data]);
    const [pickedRuleId, setPickedRuleId] = useState<string | null>(null);
    const ruleId = pickedRuleId && rules.some((r) => r.id === pickedRuleId && r.supported) ? pickedRuleId : (rules.find((r) => r.supported)?.id ?? null);
    const rule = rules.find((r) => r.id === ruleId) ?? null;
    const groupsQuery = useDuplicateGroups(module, ruleId);
    const dismiss = useDismissDuplicates();
    const [confirm, setConfirm] = useState<{ kind: 'pair'; group: DuplicateGroup; ids: string[] } | { kind: 'value'; group: DuplicateGroup } | null>(null);
    const [openRecord, setOpenRecord] = useState<{ module: FinderModule; id: string } | null>(null);
    const [toast, setToast] = useState<Toast>({ open: false, message: '', severity: 'success' });
    // Compare & merge: a larger group first asks which two; the dialog compares them; the result offers Undo.
    const [pairPick, setPairPick] = useState<DuplicateGroupMember[] | null>(null);
    const [mergePair, setMergePair] = useState<[string, string] | null>(null);
    const queryClient = useQueryClient();
    const noun = finderNoun(module);

    // A member opened from a loaded page may have been deleted or merged since (or the request failed): say so, close
    // it, and refresh the groups. Its cached null / error is cleared on the next click (`openMember`), so that refetches.
    const onRecordUnavailable = useCallback(
        (gone: boolean) => {
            setOpenRecord(null);
            setToast({
                open: true,
                severity: gone ? 'info' : 'error',
                message: gone ? `This ${noun} was deleted or merged; the list has been refreshed.` : 'Could not open this record. Please try again.',
            });
            if (gone) void queryClient.invalidateQueries({ queryKey: DUPLICATE_FINDER_KEY });
        },
        [queryClient, noun],
    );
    const openMember = (id: string) => {
        const key = queryKeys[module].detail(id);
        const state = queryClient.getQueryState(key);
        if (state && (state.data === null || state.status === 'error')) queryClient.removeQueries({ queryKey: key, exact: true });
        setOpenRecord({ module, id });
    };

    const pages = groupsQuery.data?.pages ?? [];
    const groups = pages.flatMap((p) => p.groups);
    const hiddenByDismissal = pages.reduce((sum, p) => sum + p.hiddenByDismissal, 0);
    const view = pages[0]?.view ?? 'admin';
    const hasPhoneRules = rules.some((r) => r.method === 'phone');
    // "Same company name" groups read stored name keys: organizations saved before them only group after the backfill.
    const companyNameRule = (rulesQuery.data?.nameKeyBackfillPending ?? 0) > 0 ? rules.find((r) => r.method === 'companyName' && r.supported) : undefined;
    const hasFuzzyRule = rules.some((r) => r.method === 'fuzzyName');

    const runDismiss = () => {
        if (!confirm || !rule) return;
        const body =
            confirm.kind === 'pair'
                ? ({ module, kind: 'pair', ids: confirm.ids, ruleId: rule.id } as const)
                : ({ module, kind: 'value', ruleId: rule.id, value: confirm.group.key } as const);
        // The server hides a group only when every pair of all its members is marked (hidden members included), so drop
        // it from the screen only then; otherwise the rule's pages refetch and the group stays as it truly is.
        const coversGroup =
            confirm.kind === 'value' || (!confirm.group.oversized && confirm.group.hiddenCount === 0 && confirm.ids.length === confirm.group.size);
        dismiss.mutate(
            { body, ruleId: rule.id, groupKey: coversGroup ? confirm.group.key : undefined },
            {
                onSuccess: () => {
                    setConfirm(null);
                    setToast({
                        open: true,
                        severity: 'success',
                        message:
                            confirm.kind === 'value'
                                ? `"${confirm.group.key}" is ignored under ${rule.label}.`
                                : coversGroup
                                  ? 'Marked as not duplicates.'
                                  : "Marked as not duplicates. The group stays because it has records you can't open.",
                    });
                },
                onError: (err) => setToast({ open: true, severity: 'error', message: errorMessage(err, 'Could not save. Please try again.') }),
            },
        );
    };

    return (
        <Box component="section" aria-label={`${FINDER_MODULE_LABEL[module]} duplicates`} sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            {/* Toolbar: the rule */}
            <Box
                sx={{
                    p: { xs: 1.5, md: 2 },
                    borderRadius: '12px',
                    border: '1px solid var(--mui-palette-border-main)',
                    backgroundColor: 'var(--mui-palette-background-paper)',
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'flex-start',
                    gap: 1.5,
                }}
            >
                <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                    <Typography component="h2" sx={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--crm-slate-900)' }}>
                        {FINDER_MODULE_LABEL[module]} sharing a value
                    </Typography>
                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25, lineHeight: 1.5 }}>
                        {view === 'admin'
                            ? `Every group of ${noun}s that share a value under the rule you pick. Records you can't open are counted but not shown.`
                            : `Groups holding at least two ${noun}s you can open that share a value under the rule you pick.`}
                    </Typography>
                </Box>
                <RulePicker module={module} rules={rules} ruleId={ruleId} loading={rulesQuery.isPending} onChange={setPickedRuleId} />
            </Box>

            {/* Hints */}
            {hasPhoneRules && (rulesQuery.data?.phoneBackfillPending ?? 0) > 0 && (
                <Alert severity="info" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    Some numbers are not in international format yet, so they won&apos;t group. Run{' '}
                    <Box component="code" sx={{ fontFamily: 'monospace', overflowWrap: 'anywhere' }}>
                        npm run phones:normalize -- --apply
                    </Box>{' '}
                    on the server.
                </Alert>
            )}
            {companyNameRule && (
                <Alert severity="info" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    {companyNameRule.label}: some older organizations aren&apos;t in these groups yet. Run{' '}
                    <Box component="code" sx={{ fontFamily: 'monospace', overflowWrap: 'anywhere' }}>
                        npm run orgs:namekeys -- --apply
                    </Box>{' '}
                    on the server to add them.
                </Alert>
            )}
            {hasFuzzyRule && (
                <Alert severity="info" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    Similar names can&apos;t be grouped here. Those rules still check each {noun} when it is saved.
                </Alert>
            )}

            {/* Groups */}
            {rulesQuery.isError ? (
                <Alert
                    severity="error"
                    sx={{ borderRadius: '10px', alignItems: 'center' }}
                    action={
                        <Button size="small" variant="outlined" sx={outlinedActionSx} onClick={() => void rulesQuery.refetch()} disabled={rulesQuery.isFetching}>
                            Try again
                        </Button>
                    }
                >
                    {errorMessage(rulesQuery.error, 'Could not load the duplicate rules.')}
                </Alert>
            ) : rulesQuery.isPending || (ruleId && groupsQuery.isPending) ? (
                <Box aria-busy="true" sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5 }}>
                    {[0, 1, 2, 3].map((i) => (
                        <Skeleton key={i} variant="rounded" height={200} sx={{ borderRadius: '12px' }} />
                    ))}
                </Box>
            ) : !ruleId ? (
                <Box sx={{ borderRadius: '12px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)' }}>
                    <EmptyState
                        icon={<JoinInnerOutlinedIcon sx={{ fontSize: 40 }} />}
                        title="No rule can group records here"
                        description={`None of the ${noun} duplicate rules can group records. Add a mobile, email, GST Number or PAN rule under Admin › Duplicate Rules.`}
                    />
                </Box>
            ) : groupsQuery.isError ? (
                <Alert
                    severity="error"
                    sx={{ borderRadius: '10px', alignItems: 'center' }}
                    action={
                        <Button size="small" variant="outlined" sx={outlinedActionSx} onClick={() => void groupsQuery.refetch()} disabled={groupsQuery.isFetching}>
                            Try again
                        </Button>
                    }
                >
                    {errorMessage(groupsQuery.error, 'Could not load the duplicate groups.')}
                </Alert>
            ) : (
                <>
                    {groups.length === 0 ? (
                        <Box sx={{ borderRadius: '12px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)' }}>
                            <EmptyState
                                icon={<JoinInnerOutlinedIcon sx={{ fontSize: 40 }} />}
                                title={groupsQuery.hasNextPage ? 'No groups on this page' : 'No duplicates found'}
                                description={
                                    groupsQuery.hasNextPage
                                        ? 'The groups checked so far were all marked as not duplicates. Load more to keep looking.'
                                        : `No ${noun}s share a value under “${rule?.label ?? 'this rule'}”.`
                                }
                            />
                        </Box>
                    ) : (
                        <Box component="ul" sx={{ m: 0, p: 0, display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5 }}>
                            {groups.map((group) => (
                                <DuplicateGroupCard
                                    key={group.key}
                                    module={module}
                                    group={group}
                                    view={view}
                                    showNumber={showNumber}
                                    canEditModule={canEditModule}
                                    busy={dismiss.isPending}
                                    onOpenRecord={openMember}
                                    onNotDuplicates={(ids) => setConfirm({ kind: 'pair', group, ids })}
                                    onIgnoreValue={() => setConfirm({ kind: 'value', group })}
                                    onMerge={(ids) => {
                                        if (ids.length === 2) setMergePair([ids[0], ids[1]]);
                                        else setPairPick(group.members);
                                    }}
                                />
                            ))}
                        </Box>
                    )}
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                        {hiddenByDismissal > 0 && (
                            <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>
                                {fmtCount(hiddenByDismissal)} {hiddenByDismissal === 1 ? 'group' : 'groups'} hidden as not duplicates
                            </Typography>
                        )}
                        {groupsQuery.hasNextPage && (
                            <Button variant="outlined" onClick={() => void groupsQuery.fetchNextPage()} disabled={groupsQuery.isFetchingNextPage} sx={outlinedActionSx}>
                                {groupsQuery.isFetchingNextPage ? 'Loading…' : 'Load more'}
                            </Button>
                        )}
                    </Box>
                </>
            )}

            <ConfirmDismissDialog
                open={Boolean(confirm)}
                title={confirm?.kind === 'value' ? 'Ignore this value?' : 'Mark as not duplicates?'}
                confirmLabel={confirm?.kind === 'value' ? 'Ignore value' : 'Not duplicates'}
                busy={dismiss.isPending}
                onClose={() => setConfirm(null)}
                onConfirm={runDismiss}
            >
                {confirm?.kind === 'value' ? (
                    <>
                        <span>
                            Records sharing <strong>{confirm.group.key}</strong> stop showing as a group under “{rule?.label}” for everyone, now and later. Use it for
                            placeholder values such as a reception number.
                        </span>
                        <span>You can undo it from the Dismissed tab.</span>
                    </>
                ) : confirm ? (
                    <>
                        <span>
                            The {fmtCount(confirm.ids.length)} {noun}s you can open in this group stop showing as possible duplicates of each other, for everyone.
                        </span>
                        {confirm.group.hiddenCount > 0 && <span>Records you can&apos;t open stay in the group.</span>}
                        <span>You can undo it from the Dismissed tab.</span>
                    </>
                ) : null}
            </ConfirmDismissDialog>

            {pairPick && (
                <PickMergePairDialog
                    members={pairPick}
                    showNumber={showNumber}
                    onClose={() => setPairPick(null)}
                    onPick={(ids) => {
                        setPairPick(null);
                        setMergePair(ids);
                    }}
                />
            )}
            {mergePair && (
                <RecordMergeDialog
                    module={module}
                    ids={mergePair}
                    showNumber={showNumber}
                    onClose={() => setMergePair(null)}
                    onMerged={(outcome) => {
                        setMergePair(null);
                        onMerged(outcome);
                        // Merged in the request: open the kept record. A background merge shows its progress instead.
                        if (outcome.status === 'done') openMember(outcome.survivorId);
                    }}
                />
            )}
            <FinderRecordDrawer record={openRecord} onClose={() => setOpenRecord(null)} onUnavailable={onRecordUnavailable} />
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}

/** The rule `Select`: unsupported rules are listed disabled, with the reason under their label. */
function RulePicker({
    module,
    rules,
    ruleId,
    loading,
    onChange,
}: {
    module: FinderModule;
    rules: FinderRule[];
    ruleId: string | null;
    loading: boolean;
    onChange: (id: string) => void;
}) {
    const labelId = `duplicate-finder-rule-${module}`;
    const selected = rules.find((r) => r.id === ruleId);
    const description = selected ? finderRuleDescription(module, selected) : null;
    return (
        <FormControl size="small" sx={{ ...inputSx, width: { xs: '100%', sm: 320 }, flexShrink: 0 }} disabled={loading || rules.length === 0}>
            <InputLabel id={labelId}>Rule</InputLabel>
            <Select
                labelId={labelId}
                label="Rule"
                value={ruleId ?? ''}
                onChange={(e) => onChange(String(e.target.value))}
                renderValue={(value) => rules.find((r) => r.id === value)?.label ?? ''}
            >
                {rules.map((r) => (
                    <MenuItem key={r.id} value={r.id} disabled={!r.supported} sx={{ display: 'block', whiteSpace: 'normal', minHeight: 40 }}>
                        <Typography component="span" sx={{ display: 'block', fontSize: '0.84rem', color: 'var(--crm-slate-900)' }}>
                            {r.label}
                            {r.enabled === false ? ' (off)' : ''}
                        </Typography>
                        {!r.supported && r.reason && (
                            <Typography component="span" sx={{ display: 'block', fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>
                                {r.reason}
                            </Typography>
                        )}
                    </MenuItem>
                ))}
            </Select>
            {description && <FormHelperText sx={{ mx: 0, fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>{description}</FormHelperText>}
        </FormControl>
    );
}
