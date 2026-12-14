'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    Step,
    StepLabel,
    Stepper,
} from '@mui/material';
import { DEFAULT_IMPORT_DUPLICATE_MODE, importMappingSnapshot, importService, type ImportDuplicateMode, type ImportMatchBy, type ImportPreview } from '@/services/import.service';
import { importTracker, isImportFinished, useTrackedImport, type ImportSourceFile } from '@/services/importTracker';
import { ImportProgressPanel } from './ImportProgressPanel';
import { FileUploadDropzone } from './FileUploadDropzone';
import { ColumnMappingStep } from './ColumnMappingStep';
import { ImportModePanel } from './ImportModePanel';
import { IMPORT_MATCH_KEYS, matchFieldKey, matchKeyLabel, updateModeConfig, type ImportMode } from './importMode';
import { usePermissions } from '@/hooks/usePermissions';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { hasAdminArea } from '@/utils/adminRoles';
import { importMappingsKey, useImportMappingMutations, useImportMappings } from '@/hooks/queries/useImportMappings';
import { importMappingsService, type ImportMappingOptions, type SavedImportMapping } from '@/services/importMappings.service';
import { chooseMapping, headersKeyOf, mappedOnly, savedMapping, type AppliedMapping, type ChosenMapping } from './importMapping';
import { SavedMappingBar } from './SavedMappingBar';
import { SaveMappingDialog, type SaveMappingDialogMode } from './SaveMappingDialog';
import type { PermissionModule } from '@/utils/permissions';
import { ImportPreviewStep } from './ImportPreviewStep';
import { ImportPreviewChecking, ImportUpdatePreview, mergedPreviewRows, previewCounts } from './ImportUpdatePreview';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { autoMapColumns, downloadSampleTemplate, mapAndValidateRows } from './importConfigs';
import { buildImportConfig } from './importFields';
import { parseFile } from './parseFile';
import { CloseFullscreenRounded, HistoryRounded } from '@mui/icons-material';
import { actionButtonSx } from '@/components/settings/import-history/importHistoryUi';
import { OwnImportsDialog } from './OwnImportsDialog';
import { IMPORT_DUPLICATE_MODULE, IMPORT_STEPS, type ColumnMapping, type ParsedFile } from './types';
import { minimizeBtnSx } from './ImportProgressPanel';
import type { DataImportModalProps } from './DataImportModal';

const primaryBtnSx = {
    background: 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)',
    color: '#fff',
    textTransform: 'none',
    fontWeight: 700,
    borderRadius: '8px',
    px: 2.5,
    boxShadow: 'none',
    '&:hover': { background: 'linear-gradient(135deg, var(--crm-fill-blue-800) 0%, var(--crm-fill-blue-700) 100%)', boxShadow: 'none' },
    '&.Mui-disabled': { background: 'var(--crm-slate-300)', color: '#fff' },
} as const;

const textBtnSx = { textTransform: 'none', fontWeight: 600, color: 'var(--crm-slate-600)' } as const;

const cancelImportBtnSx = {
    ...textBtnSx,
    border: '1px solid transparent',
    '&:hover': {
        color: 'var(--mui-palette-error-main)',
        backgroundColor: 'var(--mui-palette-error-soft)',
        borderColor: 'var(--mui-palette-error-softBorder)',
    },
} as const;

/** The import wizard itself, loaded on demand by `DataImportModal` and mounted fresh each time it opens. */
export function DataImportWizard({ open, entity, onClose, onImported }: DataImportModalProps) {
    // Every field of the module's creation form (Form Builder configuration), custom fields included.
    const formConfigs = useFormConfigs();
    const baseConfig = useMemo(() => buildImportConfig(entity, formConfigs), [entity, formConfigs]);
    // Update mode (DAT-04 PR B): the keys this module offers that its form has (a record number always can be).
    const permissions = usePermissions();
    // The Admin › Roles module each import fills has the import entity's key.
    const permissionModule = entity as PermissionModule;
    const canEdit = permissions.can(permissionModule, 'edit');
    const canCreate = permissions.can(permissionModule, 'create');
    const matchKeys = useMemo(
        () => IMPORT_MATCH_KEYS[entity].filter((by) => by === 'number' || baseConfig.fields.some((f) => f.key === matchFieldKey(entity, by))),
        [entity, baseConfig]
    );
    const [mode, setMode] = useState<ImportMode>(canCreate || matchKeys.length === 0 ? 'add' : 'update');
    const [matchBy, setMatchBy] = useState<ImportMatchBy>(matchKeys[0] ?? 'number');
    const [addUnmatched, setAddUnmatched] = useState(false);
    const updating = mode === 'update' && matchKeys.length > 0;
    const config = useMemo(
        () => (updating ? updateModeConfig(baseConfig, entity, matchBy, addUnmatched) : baseConfig),
        [updating, baseConfig, entity, matchBy, addUnmatched]
    );
    // Saved column mappings (DAT-04 PR E): the user's and the shared ones, and where the file's mapping came from.
    const { user } = useAuth();
    const queryClient = useQueryClient();
    const canImport = permissions.can(permissionModule, 'import');
    const mappingsQuery = useImportMappings(entity, canImport);
    const mappingMutations = useImportMappingMutations(entity);
    const savedMappings = mappingsQuery.data?.items ?? [];
    const [applied, setApplied] = useState<AppliedMapping>({ kind: 'auto' });
    const [mappingNotes, setMappingNotes] = useState<{ missingColumns: string[]; droppedFields: number }>({ missingColumns: [], droppedFields: 0 });
    const [mappingDialog, setMappingDialog] = useState<{ mode: SaveMappingDialogMode; target?: SavedImportMapping } | null>(null);
    const [mappingError, setMappingError] = useState<string | null>(null);
    const [mappingBusy, setMappingBusy] = useState(false);
    const [step, setStep] = useState(0);
    const [parsed, setParsed] = useState<ParsedFile | null>(null);
    const [mapping, setMapping] = useState<ColumnMapping>({});
    /** Modules with duplicate rules only: what happens to a row that matches a Warn rule (DAT-01). */
    const hasDuplicateRules = Boolean(IMPORT_DUPLICATE_MODULE[entity]);
    const [duplicateMode, setDuplicateMode] = useState<ImportDuplicateMode>(DEFAULT_IMPORT_DUPLICATE_MODE);
    const [parsing, setParsing] = useState(false);
    const [starting, setStarting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    /** Set once the backend accepted the rows; the app-wide import tracker polls it from there. */
    const [importId, setImportId] = useState<string | null>(null);
    const tracked = useTrackedImport(importId);
    /** Update mode (DAT-04 PR C): the server's preview of what each row would do; `failed` falls back to the client checks. */
    const [preview, setPreview] = useState<{ state: 'idle' | 'loading' | 'failed' } | { state: 'ready'; data: ImportPreview }>({ state: 'idle' });
    const previewAbort = useRef<AbortController | null>(null);
    useEffect(() => () => previewAbort.current?.abort(), []);
    /** An update import started without a preview is confirmed first. */
    const [confirmBlind, setConfirmBlind] = useState(false);
    // "Your imports" (CRM-475): the user's own imports of this module, with Undo.
    const [ownImportsOpen, setOwnImportsOpen] = useState(false);
    const finished = tracked ? isImportFinished(tracked) : false;
    const running = Boolean(tracked) && !finished;

    // Closing the wizard (Close, "Run in background", Esc, a click outside) hands a running import to the background
    // card; the tracker keeps polling and refreshes the list when it ends.
    useEffect(() => () => {
        if (importId) importTracker.release(importId);
    }, [importId]);

    // Tell the page exactly once, when the result arrives while the wizard is open (the tracker refreshes the list).
    const reported = useRef(false);
    useEffect(() => {
        if (!tracked || !finished || reported.current) return;
        if (tracked.phase !== 'completed' && tracked.phase !== 'cancelled') return;
        reported.current = true;
        if (tracked.created + tracked.updated > 0) onImported?.(tracked.created + tracked.updated);
    }, [tracked, finished, onImported]);

    const mappedRows = useMemo(
        () => (parsed ? mapAndValidateRows(config, parsed, mapping) : []),
        [config, parsed, mapping]
    );
    const validRows = useMemo(() => mappedRows.filter((r) => r.errors.length === 0), [mappedRows]);

    // The key of an update import must be mapped even when "Also add rows" leaves it optional per row.
    const missingRequired = config.fields.filter((f) => (f.required || (updating && f.key === matchFieldKey(entity, matchBy))) && !mapping[f.key]);

    /**
     * Changes the mode, key or "Also add" choice; a field the new choice adds (the record number column) is matched to
     * the file's columns not mapped yet.
     */
    const changeMode = (next: { mode?: ImportMode; by?: ImportMatchBy; add?: boolean }) => {
        const nextMode = next.mode ?? mode;
        const nextBy = next.by ?? matchBy;
        const nextAdd = next.add ?? addUnmatched;
        setMode(nextMode);
        setMatchBy(nextBy);
        setAddUnmatched(nextAdd);
        if (!parsed) return;
        const nextConfig = nextMode === 'update' && matchKeys.length > 0 ? updateModeConfig(baseConfig, entity, nextBy, nextAdd) : baseConfig;
        setMapping((prev) => {
            const used = new Set(Object.values(prev).filter(Boolean));
            const filled = { ...prev };
            for (const [key, header] of Object.entries(autoMapColumns(nextConfig, parsed.headers))) {
                if (!filled[key] && header && !used.has(header)) {
                    filled[key] = header;
                    used.add(header);
                }
            }
            return filled;
        });
    };

    /** A saved mapping's options as this user can use them (update mode needs Edit and a key, adding rows needs Create). */
    const resolveOptions = (options: ImportMappingOptions | null) => {
        const nextMode: ImportMode =
            options?.mode === 'update' && canEdit && matchKeys.length > 0 ? 'update' : options?.mode === 'add' && canCreate ? 'add' : updating ? 'update' : 'add';
        const by = options?.matchBy && matchKeys.includes(options.matchBy) ? options.matchBy : matchBy;
        const add = options?.addUnmatched !== undefined && (canCreate || !options.addUnmatched) ? options.addUnmatched : addUnmatched;
        return { mode: nextMode, by, add, onWarn: options?.onWarn };
    };
    const configFor = (options: ImportMappingOptions | null) => {
        const o = resolveOptions(options);
        return o.mode === 'update' ? updateModeConfig(baseConfig, entity, o.by, o.add) : baseConfig;
    };

    /** Puts a chosen mapping (and the choices saved with it) on the wizard. */
    const applyChosen = (chosen: ChosenMapping) => {
        if (chosen.options) {
            const o = resolveOptions(chosen.options);
            setMode(o.mode);
            setMatchBy(o.by);
            setAddUnmatched(o.add);
            if (o.onWarn && hasDuplicateRules) setDuplicateMode(o.onWarn);
        }
        setMapping(chosen.mapping);
        setApplied(chosen.applied);
        setMappingNotes({ missingColumns: chosen.missingColumns, droppedFields: chosen.droppedFields });
    };

    /** "Column mapping" picker: a saved mapping, or automatic matching (the import's choices stay). */
    const pickMapping = (id: string) => {
        if (!parsed || id === 'recent') return;
        const saved = savedMappings.find((m) => m.id === id);
        if (saved) return applyChosen(savedMapping(configFor, parsed.headers, saved));
        applyChosen({ mapping: autoMapColumns(config, parsed.headers), missingColumns: [], droppedFields: 0, applied: { kind: 'auto' }, options: null });
    };

    /** What a saved mapping keeps: the mapped columns, the file's headers and this import's choices. */
    const mappingPayload = () => {
        const snapshot = importMappingSnapshot(parsed?.headers ?? [], mappedOnly(mapping));
        const options: ImportMappingOptions = updating ? { mode: 'update', matchBy, addUnmatched } : { mode: 'add', ...(hasDuplicateRules ? { onWarn: duplicateMode } : {}) };
        return { headers: snapshot.headers, mapping: snapshot.mapping, options };
    };

    const runMapping = async (fn: () => Promise<void>) => {
        setMappingBusy(true);
        setMappingError(null);
        try {
            await fn();
            setMappingDialog(null);
        } catch (err) {
            setMappingError(err instanceof Error ? err.message : 'The mapping could not be saved.');
        } finally {
            setMappingBusy(false);
        }
    };

    const submitMappingDialog = ({ name, shared }: { name: string; shared: boolean }) => {
        const target = mappingDialog?.target;
        if (mappingDialog?.mode === 'create') {
            return void runMapping(async () => {
                const created = await mappingMutations.create.mutateAsync({ name, shared, ...mappingPayload() });
                setApplied({ kind: 'saved', id: created.id, name: created.name, shared: created.shared });
                setMappingNotes({ missingColumns: [], droppedFields: 0 });
            });
        }
        if (!target) return;
        if (mappingDialog?.mode === 'rename') {
            return void runMapping(async () => {
                const updated = await mappingMutations.update.mutateAsync({ id: target.id, name, shared, updatedAt: target.updatedAt });
                setApplied({ kind: 'saved', id: updated.id, name: updated.name, shared: updated.shared });
            });
        }
        void runMapping(async () => {
            await mappingMutations.remove.mutateAsync(target.id);
            setApplied({ kind: 'auto' });
            setMappingNotes({ missingColumns: [], droppedFields: 0 });
        });
    };

    /** The owner's "Update with current columns": the saved mapping takes this file's mapping and choices. */
    const updateSavedMapping = (target: SavedImportMapping) =>
        void runMapping(async () => {
            await mappingMutations.update.mutateAsync({ id: target.id, updatedAt: target.updatedAt, ...mappingPayload() });
            setMappingNotes({ missingColumns: [], droppedFields: 0 });
        });

    const handleFile = async (file: File) => {
        setError(null);
        setParsing(true);
        try {
            const result = await parseFile(file);
            // A file seen before gets its saved mapping, or the user's last one for the same columns (PR E).
            const [headersKey, list] = await Promise.all([
                headersKeyOf(result.headers),
                canImport
                    ? queryClient.fetchQuery({ queryKey: importMappingsKey(entity), queryFn: () => importMappingsService.list(entity), staleTime: 30_000 }).catch(() => undefined)
                    : Promise.resolve(undefined),
            ]);
            setParsed(result);
            applyChosen(chooseMapping(configFor, result.headers, headersKey, list));
            setStep(1);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not read this file.');
        } finally {
            setParsing(false);
        }
    };

    /** Back from the preview: a preview still loading is dropped. */
    const stopPreview = () => {
        previewAbort.current?.abort();
        previewAbort.current = null;
        setPreview({ state: 'idle' });
    };

    /** The preview step; an update import asks the server what each valid row would do. */
    const showPreview = async () => {
        setError(null);
        setStep(2);
        stopPreview();
        if (!updating || validRows.length === 0) return;
        const controller = new AbortController();
        previewAbort.current = controller;
        setPreview({ state: 'loading' });
        try {
            const rows = validRows.map(({ rowNumber, values }) => ({ rowNumber, values }));
            const data = await importService.preview(entity, rows, { by: matchBy, addUnmatched }, controller.signal);
            if (!controller.signal.aborted) setPreview({ state: 'ready', data });
        } catch {
            if (!controller.signal.aborted) setPreview({ state: 'failed' });
        } finally {
            if (previewAbort.current === controller) previewAbort.current = null;
        }
    };

    const previewReady = updating && preview.state === 'ready' ? preview.data : null;
    const previewTotals = useMemo(() => (previewReady ? previewCounts(mergedPreviewRows(mappedRows, previewReady)) : null), [previewReady, mappedRows]);

    /** The primary button: "Add 12 and update 340 leads" once the preview is in. */
    const importLabel = (() => {
        const rowsText = `${validRows.length} Row${validRows.length === 1 ? '' : 's'}`;
        if (!updating) return `Import ${validRows.length} Record${validRows.length === 1 ? '' : 's'}`;
        if (!previewTotals) return `Update ${config.plural} from ${rowsText}`;
        const parts = [previewTotals.create ? `add ${previewTotals.create}` : '', previewTotals.update ? `update ${previewTotals.update}` : ''].filter(Boolean);
        if (parts.length === 0) return `Import ${rowsText}`;
        const text = `${parts.join(' and ')} ${config.plural.toLowerCase()}`;
        return text.charAt(0).toUpperCase() + text.slice(1);
    })();

    const handleImport = async () => {
        if (validRows.length === 0) return;
        if (updating && preview.state === 'failed' && !confirmBlind) {
            setConfirmBlind(true);
            return;
        }
        setConfirmBlind(false);
        setStarting(true);
        setError(null);
        try {
            const rows = validRows.map(({ rowNumber, values }) => ({ rowNumber, values }));
            const started = await importService.start(entity, rows, {
                fileName: parsed?.fileName,
                ...(updating ? { match: { by: matchBy, addUnmatched } } : hasDuplicateRules ? { duplicates: { onWarn: duplicateMode } } : {}),
                // Kept on the import's history row: Admin › Data › Import history shows it (DAT-04).
                ...(parsed ? importMappingSnapshot(parsed.headers, mapping) : {}),
                ...(applied.kind === 'saved' ? { mappingId: applied.id } : {}),
            });
            const skipped = mappedRows.filter((r) => r.errors.length > 0).map(({ rowNumber, errors }) => ({ rowNumber, errors }));
            const source: ImportSourceFile | undefined = parsed
                ? { fileName: parsed.fileName, headers: parsed.headers, rowsByNumber: new Map(parsed.rows.map((row, idx) => [idx + 2, row])) }
                : undefined;
            const init = { importId: started.importId, entity, plural: config.plural, skipped, source, updating };
            if (started.status === 'completed') importTracker.trackCompleted(init, started.result);
            else importTracker.track({ ...init, total: started.total });
            setImportId(started.importId);
            setStep(3);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Import failed. Please try again.');
        } finally {
            setStarting(false);
        }
    };

    return (
        <Dialog
            open={open}
            onClose={starting ? undefined : onClose}
            fullWidth
            maxWidth="md"
            slotProps={{ paper: { sx: { borderRadius: '14px', boxShadow: '0 20px 50px rgba(15,23,42,0.18)' } } }}
        >
            <DialogTitle sx={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--crm-slate-900)', pb: 1, display: 'flex', alignItems: 'center', gap: 1 }}>
                <Box component="span" sx={{ flex: 1, minWidth: 0 }}>
                    Import {config.plural}
                </Box>
                {/* The user's own imports of this module, to undo one later (CRM-475). */}
                <Button
                    size="small"
                    variant="outlined"
                    startIcon={<HistoryRounded fontSize="small" />}
                    onClick={() => setOwnImportsOpen(true)}
                    sx={{ ...actionButtonSx, minHeight: 32, flexShrink: 0 }}
                >
                    Your imports
                </Button>
                {step === 3 && running && (
                    // Same as "Run in background": the import shrinks to the corner card, which can expand it again.
                    <IconButton aria-label="Minimize" title="Minimize (run in background)" size="small" onClick={onClose} sx={minimizeBtnSx}>
                        <CloseFullscreenRounded fontSize="small" />
                    </IconButton>
                )}
            </DialogTitle>
            <DialogContent sx={{ pt: 1 }}>
                <Stepper activeStep={step} sx={{ mb: 3, mt: 1 }}>
                    {IMPORT_STEPS.map((label) => (
                        <Step key={label}>
                            <StepLabel>{label}</StepLabel>
                        </Step>
                    ))}
                </Stepper>

                {step === 0 && (
                    <FileUploadDropzone
                        loading={parsing}
                        error={error}
                        entityPlural={config.plural}
                        onFileSelected={handleFile}
                        onDownloadTemplate={() => downloadSampleTemplate(config)}
                    />
                )}

                {step === 1 && parsed && (
                    <>
                        <ImportModePanel
                            entity={entity}
                            plural={config.plural}
                            mode={updating ? 'update' : 'add'}
                            onModeChange={(m) => changeMode({ mode: m })}
                            keys={matchKeys}
                            matchBy={matchBy}
                            onMatchByChange={(by) => changeMode({ by })}
                            addUnmatched={addUnmatched}
                            onAddUnmatchedChange={(add) => changeMode({ add })}
                            updateDisabledReason={canEdit ? undefined : `You need Edit rights on ${config.plural} to update them`}
                            addDisabledReason={canCreate ? undefined : `You need Create rights on ${config.plural} to add rows that match no record`}
                            {...(hasDuplicateRules ? { duplicateMode, onDuplicateModeChange: setDuplicateMode } : {})}
                        />
                        <SavedMappingBar
                            mappings={savedMappings}
                            applied={applied}
                            missingColumns={mappingNotes.missingColumns}
                            droppedFields={mappingNotes.droppedFields}
                            onPick={pickMapping}
                            onSave={() => {
                                setMappingError(null);
                                setMappingDialog({ mode: 'create' });
                            }}
                            onRename={(m) => {
                                setMappingError(null);
                                setMappingDialog({ mode: 'rename', target: m });
                            }}
                            onUpdate={updateSavedMapping}
                            onDelete={(m) => {
                                setMappingError(null);
                                setMappingDialog({ mode: 'delete', target: m });
                            }}
                            busy={mappingBusy}
                        />
                        {mappingError && !mappingDialog && (
                            <Alert severity="error" sx={{ mb: 2, fontSize: '0.8rem' }} onClose={() => setMappingError(null)}>
                                {mappingError}
                            </Alert>
                        )}
                        <ColumnMappingStep config={config} parsed={parsed} mapping={mapping} onChange={setMapping} />
                        {mappingDialog && (
                            <SaveMappingDialog
                                mode={mappingDialog.mode}
                                initialName={mappingDialog.target?.name}
                                initialShared={mappingDialog.target?.shared}
                                canShare={hasAdminArea(user, 'data')}
                                plural={config.plural}
                                busy={mappingBusy}
                                error={mappingError}
                                onClose={() => setMappingDialog(null)}
                                onSubmit={submitMappingDialog}
                            />
                        )}
                    </>
                )}

                {step === 2 && parsed && (
                    <Box>
                        {updating && preview.state === 'loading' ? (
                            <ImportPreviewChecking count={validRows.length} plural={config.plural} />
                        ) : previewReady ? (
                            <ImportUpdatePreview rows={mappedRows} preview={previewReady} plural={config.plural} />
                        ) : (
                            <ImportPreviewStep config={config} rows={mappedRows} />
                        )}
                        {updating && preview.state === 'failed' && (
                            <Alert
                                severity="warning"
                                sx={{ mt: 2, fontSize: '0.8rem' }}
                                action={
                                    <Button size="small" onClick={() => void showPreview()} sx={{ ...textBtnSx, color: 'inherit' }}>
                                        Try again
                                    </Button>
                                }
                            >
                                {`The rows couldn't be checked against your ${config.plural.toLowerCase()} now. Matches are checked while importing.`}
                            </Alert>
                        )}
                        {updating && preview.state !== 'loading' && (
                            <Alert severity="info" sx={{ mt: 2, fontSize: '0.8rem' }}>
                                {`Each row updates the ${config.plural.toLowerCase()} its ${matchKeyLabel(entity, matchBy)} matches. You can undo this import for 30 days (Your imports, at the top of this window).`}
                            </Alert>
                        )}
                        {validRows.length === 0 && (
                            <Alert severity="warning" sx={{ mt: 2, fontSize: '0.8rem' }}>
                                No valid rows to import. Fix the errors listed above in the file and upload it again, or go back and adjust the column mapping.
                            </Alert>
                        )}
                        {error && (
                            <Alert severity="error" sx={{ mt: 2, fontSize: '0.8rem' }}>
                                {error}
                            </Alert>
                        )}
                    </Box>
                )}

                {step === 3 && tracked && <ImportProgressPanel item={tracked} />}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid var(--mui-palette-border-main)' }}>
                <Button onClick={onClose} disabled={starting} sx={textBtnSx}>
                    {step === 3 ? (running ? 'Run in background' : 'Close') : 'Cancel'}
                </Button>
                <Box sx={{ flex: 1 }} />
                {step === 3 && running && tracked && (
                    <Button onClick={() => void importTracker.cancel(tracked.importId)} disabled={tracked.cancelling} sx={cancelImportBtnSx}>
                        {tracked.cancelling ? 'Cancelling…' : 'Cancel import'}
                    </Button>
                )}
                {step > 0 && step < 3 && (
                    <Button
                        onClick={() => {
                            if (step === 2) stopPreview();
                            setStep(step - 1);
                        }}
                        disabled={starting}
                        sx={textBtnSx}
                    >
                        Back
                    </Button>
                )}
                {step === 1 && (
                    <Button
                        variant="contained"
                        disabled={missingRequired.length > 0}
                        onClick={() => void showPreview()}
                        sx={primaryBtnSx}
                    >
                        {missingRequired.length > 0 ? `Map ${missingRequired[0].label} to continue` : 'Next'}
                    </Button>
                )}
                {step === 2 && (
                    <Button
                        variant="contained"
                        disabled={starting || validRows.length === 0 || (updating && preview.state === 'loading')}
                        onClick={handleImport}
                        startIcon={starting ? <CircularProgress size={16} color="inherit" /> : undefined}
                        sx={primaryBtnSx}
                    >
                        {starting ? 'Uploading…' : updating && preview.state === 'loading' ? 'Checking…' : importLabel}
                    </Button>
                )}
            </DialogActions>
            <Dialog open={confirmBlind} onClose={() => setConfirmBlind(false)} maxWidth="xs" fullWidth slotProps={{ paper: { sx: { borderRadius: '14px', m: 2, width: 'calc(100% - 32px)' } } }}>
                <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>Update without a preview?</DialogTitle>
                <DialogContent sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-700)' }}>
                    {`The rows couldn't be checked first. Each row will update the ${config.plural.toLowerCase()} its ${matchKeyLabel(entity, matchBy)} matches; rows that match none or several are reported when the import ends. You can undo it for 30 days from Your imports.`}
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button onClick={() => setConfirmBlind(false)} sx={textBtnSx}>
                        Cancel
                    </Button>
                    <Button variant="contained" onClick={() => void handleImport()} sx={primaryBtnSx}>
                        Start import
                    </Button>
                </DialogActions>
            </Dialog>
            {ownImportsOpen && <OwnImportsDialog open entity={entity} plural={config.plural} onClose={() => setOwnImportsOpen(false)} />}
        </Dialog>
    );
}
