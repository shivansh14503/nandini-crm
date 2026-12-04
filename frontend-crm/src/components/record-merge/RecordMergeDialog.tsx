'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
    Alert,
    Box,
    Button,
    Checkbox,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    IconButton,
    Skeleton,
    Step,
    StepLabel,
    Stepper,
    Switch,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import MergeTypeRoundedIcon from '@mui/icons-material/MergeTypeRounded';
import { useDuplicateConfirm } from '@/components/forms/useDuplicateConfirm';
import { errorMessage, primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useAfterMergeChange, useMergePreview } from '@/hooks/queries/useRecordMerge';
import { ApiClientError } from '@/services/apiClient';
import { notifyCrmUpdate } from '@/services/crmSync';
import { MERGE_STALE, apiErrorCode, recordMergeService } from '@/services/recordMerge.service';
import type { MergeModule, MergePreview, MergeRequest, MergeSide, PhoneSlot } from '@/types/recordMerge.types';
import { fmtCount } from '@/utils/formats';
import { finderNoun, outlinedActionSx } from './duplicateFinderUi';
import {
    CompareFields,
    EmailChoices,
    PhoneSlots,
    SurvivorPicker,
    buildMergeUnits,
    bySection,
    droppedNumbers,
    type MergeColumn,
    type MergeUnit,
} from './MergeCompare';
import { hintSx, recordName, sectionTitleSx } from './mergeUi';

/** An address list above this is refused (409 TOO_MANY_EMAILS). */
const MAX_EMAILS_PER_RECORD = 20;

const STEPS = ['Choose values', 'What moves', 'Confirm'] as const;

/** What the merge started: done in the request, or running in the background (poll it). */
export interface MergeOutcome {
    mergeId: string;
    status: 'done' | 'running';
    module: MergeModule;
    survivorId: string;
    loserId: string;
    survivorName: string;
    loserName: string;
}

export interface RecordMergeDialogProps {
    module: MergeModule;
    /** The two records, in the order their columns show. */
    ids: [string, string];
    /** The record kept by default; else the preview's suggestion (the converted lead, the one with more related records, the oldest). */
    initialSurvivorId?: string;
    /** Document Series: whether the module's record numbers show. */
    showNumber: boolean;
    onClose: () => void;
    onMerged: (outcome: MergeOutcome) => void;
}

/**
 * Compare & merge two records of one module (DAT-02 PR 3, Admin › Data › Duplicates only). A stepper: choose the
 * record to keep and, field by field, the values it ends up with (phones per slot, emails kept or left behind); see
 * what moves to it, with the blockers and warnings; confirm. On 409 DUPLICATE_WARNING (a third record holds a value
 * the kept record gets) it asks as a save does; on 409 MERGE_STALE it previews again and keeps the picks that still
 * apply. Full screen on phones; the compare table scrolls inside.
 */
export function RecordMergeDialog({ module, ids, initialSurvivorId, showNumber, onClose, onMerged }: RecordMergeDialogProps) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const stacked = useMediaQuery(theme.breakpoints.down('md'));
    const noun = finderNoun(module);

    const [survivorId, setSurvivorId] = useState<string>(initialSurvivorId && ids.includes(initialSurvivorId) ? initialSurvivorId : ids[0]);
    const loserId = ids[0] === survivorId ? ids[1] : ids[0];
    /** The survivor follows the preview's suggestion once, until the user picks one. */
    const autoChosen = useRef(Boolean(initialSurvivorId));
    const convertedSwap = useRef(false);

    const previewQuery = useMergePreview(module, survivorId, loserId);
    // The last preview stays on screen while a switch of the kept record previews again.
    const [shown, setShown] = useState<MergePreview | null>(null);
    const preview = previewQuery.data ?? shown;

    // Picks are kept by record id, not by side, so they survive a switch of the kept record and a re-preview.
    const [overrides, setOverrides] = useState<Record<string, string>>({});
    const [phoneOverrides, setPhoneOverrides] = useState<Record<PhoneSlot, string | null>>({});
    const [leaveOnLoserIds, setLeaveOnLoserIds] = useState<Set<string>>(new Set());
    const [primaryOverride, setPrimaryOverride] = useState<string | null>(null);
    const [renameNameLinks, setRenameNameLinks] = useState(true);
    const [showIdentical, setShowIdentical] = useState(false);
    const [step, setStep] = useState(0);
    const [notice, setNotice] = useState<string | null>(null);

    useEffect(() => {
        const data = previewQuery.data;
        if (!data) return;
        // Keeping the latest preview on screen while the next one loads.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setShown(data);
        // The preview defaults the converted lead (or the record with more related records) to kept: follow it once.
        const suggested = data.suggestedSurvivorId;
        if (!autoChosen.current && suggested && ids.includes(suggested) && suggested !== survivorId) {
            autoChosen.current = true;
            setSurvivorId(suggested);
            return;
        }
        autoChosen.current = true;
        // A converted lead can only be kept: swap the records once when the merged-away one is converted.
        if (!convertedSwap.current && data.blockers.some((b) => b.code === 'MERGE_CONVERTED_LOSER')) {
            convertedSwap.current = true;
            setSurvivorId(loserId);
            setNotice('The converted lead is kept: a converted lead can only be the record that stays.');
        }
    }, [previewQuery.data, ids, survivorId, loserId]);

    const sideOf = (recordId: string): MergeSide => (recordId === survivorId ? 'survivor' : 'loser');
    const columns: MergeColumn[] = useMemo(() => {
        if (!preview) return [];
        return ids.map((id) => {
            // While a switch previews again, `preview` may still be the previous pair's: match the dto by id.
            const dto = (preview.survivor.id === id ? preview.survivor : preview.loser) as Record<string, unknown>;
            return { id, dto, name: recordName(module, dto, showNumber), side: id === survivorId ? 'survivor' : 'loser' };
        });
    }, [preview, ids, module, showNumber, survivorId]);
    const survivorCol = columns.find((c) => c.side === 'survivor');
    const loserCol = columns.find((c) => c.side === 'loser');
    // A preview of the other pairing is still on screen: hold every choice until the new one answers.
    const current = Boolean(preview && preview.survivor.id === survivorId);

    const units = useMemo(() => (preview ? buildMergeUnits(preview) : []), [preview]);
    const pickOf = (unit: MergeUnit): MergeSide => {
        const chosen = overrides[unit.key];
        if (chosen && unit.pickable && ids.includes(chosen)) return sideOf(chosen);
        return preview?.defaults[unit.key] ?? 'survivor';
    };
    const sections = useMemo(() => bySection(units.filter((u) => showIdentical || u.differs)), [units, showIdentical]);
    const identicalCount = units.filter((u) => !u.differs).length;

    // Phones: the user's slot picks that are still options, else the preview's defaults.
    // Contact Mobile must stay filled (the server says so too; this is the fallback when it sends no `required`).
    const phones = useMemo(() => {
        const p = preview?.phones;
        return p ? { ...p, required: p.required ?? (module === 'contacts' ? p.slots.filter((s) => s === 'mobile') : []) } : undefined;
    }, [preview, module]);
    const phoneValues: Record<PhoneSlot, string | null> = useMemo(() => {
        const values: Record<PhoneSlot, string | null> = {};
        if (!phones) return values;
        const options = new Set(phones.options.map((o) => o.value));
        for (const slot of phones.slots) {
            const picked = phoneOverrides[slot];
            values[slot] = slot in phoneOverrides && (picked === null || options.has(picked as string)) ? picked : (phones.defaults[slot] ?? null);
        }
        return values;
    }, [phones, phoneOverrides]);
    const dropped = droppedNumbers(phones, phoneValues);
    const missingRequired = (phones?.required ?? []).filter((slot) => !phoneValues[slot]);
    const duplicateSlot = phones ? new Set(phones.slots.map((s) => phoneValues[s]).filter(Boolean)).size !== phones.slots.filter((s) => phoneValues[s]).length : false;

    // Emails: the final list is the kept record's rows plus the merged record's rows kept that don't collide.
    const emails = useMemo(() => preview?.emails ?? [], [preview]);
    const leaveOnLoser = useMemo(() => new Set(emails.filter((e) => e.from === 'loser' && leaveOnLoserIds.has(e.id)).map((e) => e.id)), [emails, leaveOnLoserIds]);
    const finalIds = useMemo(
        () => new Set(emails.filter((e) => e.from === 'survivor' || (!leaveOnLoser.has(e.id) && !e.collidesWith)).map((e) => e.id)),
        [emails, leaveOnLoser]
    );
    const primaryId =
        primaryOverride && finalIds.has(primaryOverride)
            ? primaryOverride
            : (emails.find((e) => e.from === 'survivor' && e.isPrimary)?.id ?? emails.find((e) => finalIds.has(e.id))?.id ?? null);
    const tooManyEmails = finalIds.size > MAX_EMAILS_PER_RECORD;

    const blockers = preview?.blockers ?? [];
    // PHONE_DROPPED warnings describe the default slots; the dialog lists the numbers its current slots drop instead.
    const warnings = (preview?.warnings ?? []).filter((w) => w.code !== 'PHONE_DROPPED');
    const related = (preview?.related ?? []).filter((r) => r.count > 0);
    const choiceProblem = tooManyEmails
        ? `The kept record would hold ${fmtCount(finalIds.size)} emails; ${MAX_EMAILS_PER_RECORD} at most. Untick some of the merged record’s emails to leave them behind.`
        : missingRequired.length > 0
          ? 'Pick a number for every required phone.'
          : duplicateSlot
            ? 'A number can only be in one phone slot.'
            : null;

    const { dialog: duplicateDialog, saveWithDuplicateConfirm } = useDuplicateConfirm();
    const afterChange = useAfterMergeChange();

    const buildRequest = (p: MergePreview): MergeRequest => {
        // The preview's defaults cover every pickable key (groups without a shown field included); the shown units override.
        const picks: Record<string, MergeSide> = { ...p.defaults };
        for (const unit of units) if (unit.pickable) picks[unit.key] = pickOf(unit);
        return {
            module,
            survivorId,
            loserId,
            picks,
            ...(phones ? { phones: phoneValues } : {}),
            emails: {
                ...(leaveOnLoser.size > 0 ? { leaveOnLoser: [...leaveOnLoser] } : {}),
                ...(primaryId ? { primaryId } : {}),
            },
            ...(module === 'organizations' ? { renameNameLinks } : {}),
            versions: p.versions,
        };
    };

    const merge = useMutation({
        mutationFn: (p: MergePreview) => saveWithDuplicateConfirm((duplicateAck) => recordMergeService.merge(buildRequest(p), { duplicateAck })),
        onSuccess: (result, p) => {
            // Undefined: the user went back from the duplicate warning; nothing was merged.
            if (!result) return;
            if (result.status === 'done' && result.survivor) notifyCrmUpdate(`/api/${module}`, survivorId, result.survivor);
            afterChange(module, [survivorId, loserId], p.related);
            onMerged({
                mergeId: result.mergeId,
                status: result.status === 'done' ? 'done' : 'running',
                module,
                survivorId,
                loserId,
                survivorName: survivorCol?.name ?? '',
                loserName: loserCol?.name ?? '',
            });
        },
        onError: (err) => {
            const code = apiErrorCode(err);
            if (code === MERGE_STALE) {
                setNotice('One of the records was changed since you opened this comparison. It has been refreshed with the latest values; check your choices again.');
                setStep(0);
                merge.reset();
                void previewQuery.refetch();
            } else if (code === 'TOO_MANY_EMAILS') {
                setStep(0);
            }
        },
    });
    const mergeErrorCode = merge.isError ? apiErrorCode(merge.error) : undefined;
    const busy = merge.isPending;
    const loading = !preview || (previewQuery.isFetching && !current);

    const keep = (id: string) => {
        if (id === survivorId) return;
        autoChosen.current = true;
        setNotice(null);
        merge.reset();
        setSurvivorId(id);
    };
    const pick = (unit: MergeUnit, recordId: string) => setOverrides((prev) => ({ ...prev, [unit.key]: recordId }));
    const toggleKeepEmail = (id: string) =>
        setLeaveOnLoserIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    const ownerOf = (dto: Record<string, unknown>) => (typeof dto.assignedTo === 'string' ? dto.assignedTo : '');
    const survivorName = survivorCol?.name ?? `the kept ${noun}`;
    const loserName = loserCol?.name ?? `the other ${noun}`;

    return (
        <Dialog
            open
            onClose={busy ? undefined : onClose}
            fullScreen={phone}
            maxWidth="lg"
            fullWidth
            aria-labelledby="record-merge-title"
            slotProps={{ paper: { sx: { borderRadius: phone ? 0 : '12px', backgroundColor: 'var(--mui-palette-background-paper)', backgroundImage: 'none' } } }}
        >
            <DialogTitle id="record-merge-title" sx={{ display: 'flex', alignItems: 'center', gap: 1, pr: 1, fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>
                <MergeTypeRoundedIcon sx={{ color: 'var(--crm-text-blue-600)' }} />
                <Box component="span" sx={{ flex: 1, minWidth: 0 }}>
                    Compare &amp; merge {noun}s
                </Box>
                <IconButton
                    aria-label="Close"
                    onClick={onClose}
                    disabled={busy}
                    sx={{
                        width: 40,
                        height: 40,
                        color: 'var(--mui-palette-text-secondary)',
                        '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
                    }}
                >
                    <CloseRoundedIcon fontSize="small" />
                </IconButton>
            </DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2, px: { xs: 1.5, sm: 3 }, minWidth: 0 }}>
                <Stepper
                    activeStep={step}
                    alternativeLabel={phone}
                    sx={{ '& .MuiStepLabel-label': { fontSize: { xs: '0.7rem', sm: '0.8rem' } }, '& .MuiStepIcon-root.Mui-active, & .MuiStepIcon-root.Mui-completed': { color: 'var(--crm-fill-blue-600)' } }}
                >
                    {STEPS.map((label) => (
                        <Step key={label}>
                            <StepLabel>{label}</StepLabel>
                        </Step>
                    ))}
                </Stepper>

                {notice && (
                    <Alert severity="info" onClose={() => setNotice(null)} sx={{ fontSize: '0.8rem' }}>
                        {notice}
                    </Alert>
                )}

                {previewQuery.isError && !preview ? (
                    <Alert
                        severity="error"
                        sx={{ fontSize: '0.8rem', alignItems: 'center' }}
                        action={
                            <Button size="small" variant="outlined" sx={outlinedActionSx} onClick={() => void previewQuery.refetch()} disabled={previewQuery.isFetching}>
                                Try again
                            </Button>
                        }
                    >
                        {errorMessage(previewQuery.error, 'Could not compare these records.')}
                    </Alert>
                ) : !preview ? (
                    <Box aria-busy="true" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        <Skeleton variant="rounded" height={110} sx={{ borderRadius: '10px' }} />
                        {[0, 1, 2, 3, 4].map((i) => (
                            <Skeleton key={i} height={36} />
                        ))}
                    </Box>
                ) : (
                    <>
                        {previewQuery.isError && (
                            <Alert severity="error" sx={{ fontSize: '0.8rem' }}>
                                {errorMessage(previewQuery.error, 'Could not compare these records.')}
                            </Alert>
                        )}
                        {blockers.length > 0 && current && (
                            <Alert severity="error" sx={{ fontSize: '0.8rem' }}>
                                These records can&apos;t be merged:
                                <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
                                    {blockers.map((b) => (
                                        <li key={`${b.code}-${b.field ?? ''}`}>{b.message}</li>
                                    ))}
                                </Box>
                            </Alert>
                        )}

                        {step === 0 && (
                            <>
                                <SurvivorPicker columns={columns} disabled={busy || loading} onKeep={keep} ownerOf={ownerOf} />

                                <Box component="section" aria-label="Fields" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                        <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                                            <Typography component="h3" sx={sectionTitleSx}>
                                                Fields
                                            </Typography>
                                            <Typography sx={hintSx}>Click the value the kept record should have. An address is picked whole.</Typography>
                                        </Box>
                                        {identicalCount > 0 && (
                                            <FormControlLabel
                                                sx={{ m: 0, minHeight: 40, '& .MuiFormControlLabel-label': { fontSize: '0.8rem', color: 'var(--crm-slate-700)' } }}
                                                control={<Switch size="small" checked={showIdentical} onChange={(e) => setShowIdentical(e.target.checked)} />}
                                                label={`Show identical fields (${fmtCount(identicalCount)})`}
                                            />
                                        )}
                                    </Box>
                                    <Box sx={{ opacity: loading ? 0.6 : 1, transition: 'opacity 0.15s ease' }}>
                                        <CompareFields sections={sections} columns={columns} pickOf={pickOf} onPick={pick} disabled={busy || loading} stacked={stacked} />
                                    </Box>
                                </Box>

                                {phones && phones.slots.length > 0 && (
                                    <Box component="section" aria-label="Phones" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                        <Box>
                                            <Typography component="h3" sx={sectionTitleSx}>
                                                Phones
                                            </Typography>
                                            <Typography sx={hintSx}>Pick the number for each phone of the kept record from the numbers of both records.</Typography>
                                        </Box>
                                        <PhoneSlots
                                            phones={phones}
                                            values={phoneValues}
                                            disabled={busy || loading}
                                            onChange={(slot, value) => setPhoneOverrides((prev) => ({ ...prev, [slot]: value }))}
                                        />
                                        {dropped.length > 0 && (
                                            <Alert severity="warning" sx={{ fontSize: '0.8rem' }}>
                                                Will be dropped: {dropped.join(', ')}. It stays readable in the merge details.
                                            </Alert>
                                        )}
                                    </Box>
                                )}

                                {emails.length > 0 && (
                                    <Box component="section" aria-label="Emails" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                        <Box>
                                            <Typography component="h3" sx={sectionTitleSx}>
                                                Emails
                                            </Typography>
                                            <Typography sx={hintSx}>
                                                The kept record keeps its emails. Untick one of the other record&apos;s to leave it behind ({MAX_EMAILS_PER_RECORD} emails at
                                                most).
                                            </Typography>
                                        </Box>
                                        <EmailChoices
                                            emails={emails}
                                            leaveOnLoser={leaveOnLoser}
                                            primaryId={primaryId}
                                            finalIds={finalIds}
                                            disabled={busy || loading}
                                            onToggleKeep={toggleKeepEmail}
                                            onPrimary={setPrimaryOverride}
                                        />
                                    </Box>
                                )}

                                {choiceProblem && (
                                    <Alert severity="error" sx={{ fontSize: '0.8rem' }}>
                                        {choiceProblem}
                                    </Alert>
                                )}
                            </>
                        )}

                        {step === 1 && (
                            <>
                                <Box component="section" aria-label="What moves" sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                    <Typography component="h3" sx={sectionTitleSx}>
                                        Moves to {survivorName}
                                    </Typography>
                                    {related.length === 0 ? (
                                        <Typography sx={hintSx}>{loserName} has no related records to move.</Typography>
                                    ) : (
                                        <Box
                                            component="ul"
                                            sx={{ m: 0, p: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' }, gap: 1 }}
                                        >
                                            {related.map((r) => (
                                                <Box
                                                    component="li"
                                                    key={r.relation}
                                                    sx={{
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: 1,
                                                        px: 1.25,
                                                        py: 1,
                                                        borderRadius: '8px',
                                                        border: '1px solid var(--mui-palette-border-main)',
                                                        backgroundColor: 'var(--mui-palette-background-subtle)',
                                                        minWidth: 0,
                                                    }}
                                                >
                                                    <Typography sx={{ flex: 1, minWidth: 0, fontSize: '0.8rem', color: 'var(--crm-slate-700)', overflowWrap: 'anywhere' }}>{r.label}</Typography>
                                                    <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{fmtCount(r.count)}</Typography>
                                                </Box>
                                            ))}
                                        </Box>
                                    )}
                                    <Typography sx={hintSx}>
                                        Every linked record moves, including ones you can&apos;t open and closed ones. Moved records keep their own values; only their
                                        link and the name they show change.
                                    </Typography>
                                    {preview.mode === 'job' && (
                                        <Alert severity="info" sx={{ fontSize: '0.8rem' }}>
                                            About {fmtCount(preview.estimatedRows)} rows change, so the related records move in the background. {loserName} is hidden at once;
                                            you can follow the progress in the merge history.
                                        </Alert>
                                    )}
                                </Box>

                                {module === 'organizations' && (
                                    <FormControlLabel
                                        sx={{ m: 0, alignItems: 'flex-start', '& .MuiFormControlLabel-label': { fontSize: '0.8rem', color: 'var(--crm-slate-700)', pt: 1 } }}
                                        control={<Checkbox size="small" checked={renameNameLinks} disabled={busy} onChange={(e) => setRenameNameLinks(e.target.checked)} />}
                                        label={`Also rename leads (and partner company names on leads and opportunities) that name ${loserName} by its name only`}
                                    />
                                )}

                                {(warnings.length > 0 || dropped.length > 0) && (
                                    <Alert severity="warning" sx={{ fontSize: '0.8rem' }}>
                                        <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                                            {warnings.map((w) => (
                                                <li key={`${w.code}-${w.field ?? ''}-${w.message}`}>{w.message}</li>
                                            ))}
                                            {dropped.length > 0 && <li>Will be dropped: {dropped.join(', ')}</li>}
                                        </Box>
                                    </Alert>
                                )}
                            </>
                        )}

                        {step === 2 && (
                            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                                <Typography sx={{ fontSize: '0.88rem', color: 'var(--crm-slate-900)', lineHeight: 1.6 }}>
                                    <strong>{loserName}</strong> will be hidden and merged into <strong>{survivorName}</strong>. You can undo this from the merge history.
                                </Typography>
                                <Typography sx={hintSx}>
                                    {(() => {
                                        const taken = units.filter((u) => u.pickable && pickOf(u) === 'loser').length;
                                        return taken > 0
                                            ? `${fmtCount(taken)} ${taken === 1 ? 'field takes' : 'fields take'} the value of ${loserName}; the rest keep the value of ${survivorName}.`
                                            : `${survivorName} keeps all its values.`;
                                    })()}{' '}
                                    {related.length > 0 ? `${fmtCount(related.reduce((n, r) => n + r.count, 0))} related records move.` : ''}
                                </Typography>
                                <OldLinkHint noun={noun} />
                            </Box>
                        )}

                        {merge.isError && mergeErrorCode !== MERGE_STALE && <MergeError error={merge.error} />}
                    </>
                )}
            </DialogContent>
            <DialogActions sx={{ px: { xs: 1.5, sm: 3 }, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={step === 0 ? onClose : () => setStep(step - 1)} disabled={busy} sx={outlinedActionSx}>
                    {step === 0 ? 'Cancel' : 'Back'}
                </Button>
                {step < 2 ? (
                    <Button
                        variant="contained"
                        onClick={() => {
                            merge.reset();
                            setStep(step + 1);
                        }}
                        disabled={!preview || loading || !current || busy || (step === 0 && Boolean(choiceProblem))}
                        sx={{ ...primaryButtonSx, minHeight: 40 }}
                    >
                        Next
                    </Button>
                ) : (
                    <Button
                        variant="contained"
                        onClick={() => preview && merge.mutate(preview)}
                        disabled={!preview || loading || !current || busy || blockers.length > 0 || Boolean(choiceProblem)}
                        startIcon={busy ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : <MergeTypeRoundedIcon />}
                        sx={{ ...primaryButtonSx, minHeight: 40 }}
                    >
                        Merge into {survivorName}
                    </Button>
                )}
            </DialogActions>
            {duplicateDialog}
        </Dialog>
    );
}

/** Links and bookmarks to the merged-away record keep working. */
function OldLinkHint({ noun }: { noun: string }) {
    return (
        <Typography sx={hintSx}>
            Links and bookmarks to the merged-away {noun} open the kept one from now on. Its own audit history stays, and the merge is logged on both records.
        </Typography>
    );
}

/** The API's message, with the blockers (400 MERGE_NOT_ALLOWED) or field errors listed under it. */
function MergeError({ error }: { error: unknown }) {
    const list = error instanceof ApiClientError ? (error.details?.errors ?? []) : [];
    return (
        <Alert severity="error" sx={{ fontSize: '0.8rem' }}>
            {errorMessage(error, 'Could not merge these records.')}
            {list.length > 0 && (
                <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
                    {list.map((e, i) => (
                        <li key={i}>{e.message}</li>
                    ))}
                </Box>
            )}
        </Alert>
    );
}
