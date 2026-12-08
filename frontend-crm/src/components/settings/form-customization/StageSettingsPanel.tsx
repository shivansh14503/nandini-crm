'use client';

import React, { useMemo } from 'react';
import { Autocomplete, Box, Button, InputAdornment, MenuItem, TextField, Typography } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import type { DropdownOptionDto, FormConfigsPayload, FormFieldDefinitionDto } from '@/types/formConfig.types';
import {
    compactStageSettings,
    FORECAST_LABELS,
    OPEN_FORECAST_CATEGORIES,
    OUTCOME_LABELS,
    readStageSettings,
    STAGE_FIELDS,
    STAGE_META_KEY,
    stageHasTransitions,
    type OpenForecastCategory,
    type ResolvedStage,
    type StageModule,
    type StageOutcome,
    type StageSettings,
} from '@/lib/stage-settings/stageSettings';
import { stageConfig } from '@/utils/stageSettings';
import { Badge, EmptyState, errorMessage, inputSx, panelHeaderSx, secondaryButtonSx, surfaceSx } from './builderUi';
import { useConfigDraftActions, useHasUnsavedChanges } from './useConfigDraft';

const labelSx = { display: 'block', fontSize: '0.72rem', fontWeight: 600, color: 'var(--crm-slate-700)', mb: 0.5 } as const;
const hintSx = { fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' } as const;

const OUTCOME_TONES: Record<StageOutcome, { color: string; bg: string; border: string }> = {
    open: { color: 'var(--crm-slate-600)', bg: 'var(--mui-palette-background-hover)', border: 'var(--mui-palette-border-main)' },
    won: { color: 'var(--mui-palette-success-main)', bg: 'var(--mui-palette-success-soft)', border: 'var(--mui-palette-success-softBorder)' },
    lost: { color: 'var(--mui-palette-error-main)', bg: 'var(--mui-palette-error-soft)', border: 'var(--mui-palette-error-softBorder)' },
    closed: { color: 'var(--crm-slate-600)', bg: 'var(--mui-palette-background-hover)', border: 'var(--mui-palette-border-main)' },
};

/** Where each module's closed stages come from, for the note above the list. */
const OUTCOME_SOURCE: Record<StageModule, string> = {
    leads: "Converted is won. A Status is lost when its “Closes the lead” switch is on (Rating Rules).",
    opportunities: 'Closed Won is won and Closed Lost is lost.',
    quotations: "Each option's automatic rule decides: Confirmed is won, Closed Lost is lost and Revised is closed.",
};

export interface StageSettingsPanelProps {
    module: StageModule;
    configs: FormConfigsPayload;
    canEdit: boolean;
    notify: (message: string, severity?: 'success' | 'error' | 'info' | 'warning') => void;
    /** Opens the Dropdowns view, where the stage options are added, renamed, reordered or deleted. */
    onManageOptions: () => void;
}

/**
 * Form Builder › Stage Settings (CUS-01): for each option of the module's stage dropdown (lead Status, Sales Stage,
 * Quote Stage), its win probability and forecast category, and on leads and opportunities the fields a record needs
 * to move into it and the stages it may move to next. Stored on the option's meta (`stage`); edits go into the page's
 * draft and are saved with "Save Changes". The forms and the API apply them (lib/stage-settings).
 */
export function StageSettingsPanel({ module, configs, canEdit, notify, onManageOptions }: StageSettingsPanelProps) {
    const draft = useConfigDraftActions();
    const { category, stages, entryFields } = useMemo(() => stageConfig(configs, module), [configs, module]);
    const optionsById = useMemo(() => new Map((category?.options ?? []).map((o) => [o.id, o])), [category]);
    const stageField = STAGE_FIELDS[module];
    const transitions = stageHasTransitions(module);

    const save = (option: DropdownOptionDto, patch: Partial<StageSettings>) => {
        try {
            const meta = { ...(option.meta ?? {}) };
            const next = compactStageSettings({ ...readStageSettings(option.meta), ...patch });
            if (next) meta[STAGE_META_KEY] = next;
            else delete meta[STAGE_META_KEY];
            draft.updateOption(option.id, { meta });
        } catch (err) {
            notify(errorMessage(err), 'error');
        }
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, px: 0.5 }}>
                <InfoOutlinedIcon sx={{ fontSize: 18, mt: 0.15, color: 'var(--mui-palette-text-muted)' }} />
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                    What each <strong>{stageField.label}</strong> means for forecasts: its win probability and forecast category. {OUTCOME_SOURCE[module]}{' '}
                    {transitions
                        ? 'You can also list the fields a record needs before it moves into a stage, and the stages it may move to next. The form and every save check them.'
                        : 'Quote Stage is set by the automatic stage rules, so it has no entry fields or next stages.'}
                </Typography>
            </Box>

            <Box sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography component="h2" sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                            {stageField.label} stages
                        </Typography>
                        <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                            In the order of the dropdown. Closed stages take a fixed probability and forecast category.
                        </Typography>
                    </Box>
                    <Button variant="outlined" size="small" startIcon={<ListAltOutlinedIcon sx={{ fontSize: 16 }} />} onClick={onManageOptions} sx={secondaryButtonSx}>
                        Manage options
                    </Button>
                </Box>

                {stages.length === 0 ? (
                    <EmptyState title={`No ${stageField.label} options`} description="Add the options in Dropdowns." />
                ) : (
                    <Box sx={{ p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                        {stages.map((stage) => {
                            const option = optionsById.get(stage.id);
                            if (!option) return null;
                            return (
                                <StageCard
                                    key={stage.id}
                                    stage={stage}
                                    option={option}
                                    stages={stages}
                                    entryFields={entryFields}
                                    transitions={transitions}
                                    canEdit={canEdit}
                                    onChange={(patch) => save(option, patch)}
                                />
                            );
                        })}
                    </Box>
                )}
            </Box>
        </Box>
    );
}

function StageCard({
    stage,
    option,
    stages,
    entryFields,
    transitions,
    canEdit,
    onChange,
}: {
    stage: ResolvedStage;
    option: DropdownOptionDto;
    stages: ResolvedStage[];
    entryFields: FormFieldDefinitionDto[];
    transitions: boolean;
    canEdit: boolean;
    onChange: (patch: Partial<StageSettings>) => void;
}) {
    const unsaved = useHasUnsavedChanges(option.id);
    const settings = readStageSettings(option.meta);
    const open = stage.outcome === 'open';
    const tone = OUTCOME_TONES[stage.outcome];
    // Entries that point at a removed field or stage stay listed (as their key) so they can be taken off.
    const fieldOptions = useMemo(() => {
        const keys = new Set(entryFields.map((f) => f.fieldKey));
        return [...entryFields.map((f) => ({ key: f.fieldKey, label: f.label })), ...settings.requiredFields.filter((k) => !keys.has(k)).map((k) => ({ key: k, label: `${k} (not on the form)` }))];
    }, [entryFields, settings.requiredFields]);
    const stageOptions = useMemo(() => {
        const ids = new Set(stages.map((s) => s.id));
        return [
            ...stages.filter((s) => s.id !== stage.id).map((s) => ({ id: s.id, label: s.label })),
            ...settings.nextStages.filter((id) => !ids.has(id)).map((id) => ({ id, label: 'Removed option' })),
        ];
    }, [stages, stage.id, settings.nextStages]);

    return (
        <Box
            component="section"
            aria-label={`${stage.label} stage settings`}
            sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', backgroundColor: 'var(--mui-palette-background-paper)', p: { xs: 1.5, md: 2 }, minWidth: 0 }}
        >
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mb: 1.5 }}>
                <Typography component="h3" sx={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere', minWidth: 0 }}>
                    {stage.label}
                </Typography>
                <Box
                    component="span"
                    sx={{
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        px: 1,
                        py: 0.25,
                        borderRadius: '999px',
                        color: tone.color,
                        backgroundColor: tone.bg,
                        border: `1px solid ${tone.border}`,
                        whiteSpace: 'nowrap',
                    }}
                >
                    {OUTCOME_LABELS[stage.outcome]}
                </Box>
                {unsaved && <Badge tone="unsaved">Unsaved</Badge>}
            </Box>

            <Box
                sx={{
                    display: 'grid',
                    gap: 1.5,
                    gridTemplateColumns: {
                        xs: 'minmax(0, 1fr)',
                        sm: 'repeat(2, minmax(0, 1fr))',
                        lg: transitions ? 'minmax(0, 0.7fr) minmax(0, 0.9fr) minmax(0, 1.7fr) minmax(0, 1.7fr)' : 'repeat(2, minmax(0, 1fr))',
                    },
                }}
            >
                <Box sx={{ minWidth: 0 }}>
                    <Typography component="label" htmlFor={`stage-probability-${stage.id}`} sx={labelSx}>
                        Probability
                    </Typography>
                    <TextField
                        id={`stage-probability-${stage.id}`}
                        type="number"
                        size="small"
                        fullWidth
                        disabled={!canEdit || !open}
                        value={stage.probability ?? ''}
                        placeholder="Not set"
                        onChange={(e) => {
                            const n = Math.round(Number(e.target.value));
                            onChange({ probability: e.target.value === '' || Number.isNaN(n) ? null : Math.min(100, Math.max(0, n)) });
                        }}
                        slotProps={{ htmlInput: { min: 0, max: 100, step: 1 }, input: { endAdornment: <InputAdornment position="end">%</InputAdornment> } }}
                        sx={inputSx}
                    />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <Typography component="label" htmlFor={`stage-forecast-${stage.id}`} sx={labelSx}>
                        Forecast category
                    </Typography>
                    <TextField
                        id={`stage-forecast-${stage.id}`}
                        select
                        size="small"
                        fullWidth
                        disabled={!canEdit || !open}
                        value={stage.forecast}
                        onChange={(e) => onChange({ forecast: e.target.value as OpenForecastCategory })}
                        sx={inputSx}
                    >
                        {(open ? OPEN_FORECAST_CATEGORIES : [stage.forecast]).map((c) => (
                            <MenuItem key={c} value={c} sx={{ fontSize: '0.85rem' }}>
                                {FORECAST_LABELS[c]}
                            </MenuItem>
                        ))}
                    </TextField>
                </Box>
                {transitions &&
                    (stage.systemSet ? (
                        <Typography sx={{ ...hintSx, gridColumn: { xs: 'auto', sm: '1 / -1', lg: 'span 2' }, alignSelf: 'center' }}>
                            Set only by the Convert action, so it takes no entry fields or next stages.
                        </Typography>
                    ) : (
                        <>
                            <Box sx={{ minWidth: 0 }}>
                                <Typography component="label" htmlFor={`stage-fields-${stage.id}`} sx={labelSx}>
                                    Required to enter
                                </Typography>
                                <Autocomplete
                                    id={`stage-fields-${stage.id}`}
                                    multiple
                                    size="small"
                                    disabled={!canEdit}
                                    options={fieldOptions}
                                    value={settings.requiredFields.map((k) => fieldOptions.find((f) => f.key === k) ?? { key: k, label: k })}
                                    getOptionLabel={(f) => f.label}
                                    isOptionEqualToValue={(a, b) => a.key === b.key}
                                    onChange={(_, next) => onChange({ requiredFields: next.map((f) => f.key) })}
                                    renderInput={(params) => <TextField {...params} placeholder={settings.requiredFields.length ? undefined : 'No extra fields'} sx={inputSx} />}
                                />
                            </Box>
                            <Box sx={{ minWidth: 0 }}>
                                <Typography component="label" htmlFor={`stage-next-${stage.id}`} sx={labelSx}>
                                    Can move to
                                </Typography>
                                <Autocomplete
                                    id={`stage-next-${stage.id}`}
                                    multiple
                                    size="small"
                                    disabled={!canEdit}
                                    options={stageOptions}
                                    value={settings.nextStages.map((id) => stageOptions.find((s) => s.id === id) ?? { id, label: 'Removed option' })}
                                    getOptionLabel={(s) => s.label}
                                    isOptionEqualToValue={(a, b) => a.id === b.id}
                                    onChange={(_, next) => onChange({ nextStages: next.map((s) => s.id) })}
                                    renderInput={(params) => <TextField {...params} placeholder={settings.nextStages.length ? undefined : 'Any stage'} sx={inputSx} />}
                                />
                            </Box>
                        </>
                    ))}
            </Box>
        </Box>
    );
}
