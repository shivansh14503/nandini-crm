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
import { DEFAULT_IMPORT_DUPLICATE_MODE, importMappingSnapshot, importService, type ImportDuplicateMode, type ImportMatchBy } from '@/services/import.service';
import { importTracker, isImportFinished, useTrackedImport, type ImportSourceFile } from '@/services/importTracker';
import { ImportProgressPanel } from './ImportProgressPanel';
import { FileUploadDropzone } from './FileUploadDropzone';
import { ColumnMappingStep } from './ColumnMappingStep';
import { ImportModePanel } from './ImportModePanel';
import { IMPORT_MATCH_KEYS, matchFieldKey, matchKeyLabel, updateModeConfig, type ImportMode } from './importMode';
import { usePermissions } from '@/hooks/usePermissions';
import type { PermissionModule } from '@/utils/permissions';
import { ImportPreviewStep } from './ImportPreviewStep';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { autoMapColumns, downloadSampleTemplate, mapAndValidateRows } from './importConfigs';
import { buildImportConfig } from './importFields';
import { parseFile } from './parseFile';
import { CloseFullscreenRounded } from '@mui/icons-material';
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

/** The Admin › Roles module each import fills. */
const PERMISSION_MODULE: Record<string, PermissionModule> = { 'partner-companies': 'partnerCompanies' };
const permissionModuleOf = (entity: string) => PERMISSION_MODULE[entity] ?? (entity as PermissionModule);

/** The import wizard itself, loaded on demand by `DataImportModal` and mounted fresh each time it opens. */
export function DataImportWizard({ open, entity, onClose, onImported }: DataImportModalProps) {
    // Every field of the module's creation form (Form Builder configuration), custom fields included.
    const formConfigs = useFormConfigs();
    const baseConfig = useMemo(() => buildImportConfig(entity, formConfigs), [entity, formConfigs]);
    // Update mode (DAT-04 PR B): the keys this module offers that its form has (a record number always can be).
    const permissions = usePermissions();
    const permissionModule = permissionModuleOf(entity);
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

    const handleFile = async (file: File) => {
        setError(null);
        setParsing(true);
        try {
            const result = await parseFile(file);
            setParsed(result);
            setMapping(autoMapColumns(config, result.headers));
            setStep(1);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not read this file.');
        } finally {
            setParsing(false);
        }
    };

    const handleImport = async () => {
        if (validRows.length === 0) return;
        setStarting(true);
        setError(null);
        try {
            const rows = validRows.map(({ rowNumber, values }) => ({ rowNumber, values }));
            const started = await importService.start(entity, rows, {
                fileName: parsed?.fileName,
                ...(updating ? { match: { by: matchBy, addUnmatched } } : hasDuplicateRules ? { duplicates: { onWarn: duplicateMode } } : {}),
                // Kept on the import's history row: Admin › Data › Import history shows it (DAT-04).
                ...(parsed ? importMappingSnapshot(parsed.headers, mapping) : {}),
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
                        <ColumnMappingStep config={config} parsed={parsed} mapping={mapping} onChange={setMapping} />
                    </>
                )}

                {step === 2 && parsed && (
                    <Box>
                        <ImportPreviewStep config={config} rows={mappedRows} />
                        {updating && (
                            <Alert severity="info" sx={{ mt: 2, fontSize: '0.8rem' }}>
                                {`Each row updates the ${config.plural.toLowerCase()} its ${matchKeyLabel(entity, matchBy)} matches; the matches are checked while importing. Data admins can undo this import from Import history for 30 days.`}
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
                    <Button onClick={() => setStep(step - 1)} disabled={starting} sx={textBtnSx}>
                        Back
                    </Button>
                )}
                {step === 1 && (
                    <Button
                        variant="contained"
                        disabled={missingRequired.length > 0}
                        onClick={() => setStep(2)}
                        sx={primaryBtnSx}
                    >
                        {missingRequired.length > 0 ? `Map ${missingRequired[0].label} to continue` : 'Next'}
                    </Button>
                )}
                {step === 2 && (
                    <Button
                        variant="contained"
                        disabled={starting || validRows.length === 0}
                        onClick={handleImport}
                        startIcon={starting ? <CircularProgress size={16} color="inherit" /> : undefined}
                        sx={primaryBtnSx}
                    >
                        {starting
                            ? 'Uploading…'
                            : updating
                              ? `Update ${config.plural} from ${validRows.length} Row${validRows.length === 1 ? '' : 's'}`
                              : `Import ${validRows.length} Record${validRows.length === 1 ? '' : 's'}`}
                    </Button>
                )}
            </DialogActions>
        </Dialog>
    );
}
