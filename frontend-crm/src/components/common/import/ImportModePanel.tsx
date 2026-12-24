'use client';

import React from 'react';
import { Box, ButtonBase, Checkbox, FormControlLabel, MenuItem, Typography } from '@mui/material';
import { Select } from '@/components/common/Select';
import { AddCircleOutlineRounded, EditNoteRounded } from '@mui/icons-material';
import type { ImportMatchBy } from '@/services/import.service';
import { ImportDuplicateModeSelect } from './ImportDuplicateModeSelect';
import { matchKeyLabel, type ImportMode } from './importMode';
import type { ImportDuplicateMode } from '@/services/import.service';
import type { ImportEntityType } from './types';

const KEY_LABEL_ID = 'import-match-key-label';

interface ImportModePanelProps {
    entity: ImportEntityType;
    plural: string;
    mode: ImportMode;
    onModeChange: (mode: ImportMode) => void;
    /** The keys this module offers that its form has (none: update mode isn't offered). */
    keys: readonly ImportMatchBy[];
    matchBy: ImportMatchBy;
    onMatchByChange: (by: ImportMatchBy) => void;
    addUnmatched: boolean;
    onAddUnmatchedChange: (on: boolean) => void;
    /** Why update mode can't be picked (no Edit right), shown on its card. */
    updateDisabledReason?: string;
    /** Why "Also add rows" can't be ticked (no Create right). */
    addDisabledReason?: string;
    /** Modules with duplicate rules: the Add mode's duplicate choice. */
    duplicateMode?: ImportDuplicateMode;
    onDuplicateModeChange?: (mode: ImportDuplicateMode) => void;
}

function ModeCard({ selected, disabled, title, text, icon, onClick }: { selected: boolean; disabled?: boolean; title: string; text: string; icon: React.ReactNode; onClick: () => void }) {
    return (
        <ButtonBase
            onClick={onClick}
            disabled={disabled}
            role="radio"
            aria-checked={selected}
            sx={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 1.25,
                textAlign: 'left',
                minHeight: 40,
                minWidth: 0,
                px: 1.5,
                py: 1.25,
                borderRadius: '10px',
                border: '1px solid',
                borderColor: selected ? 'var(--mui-palette-primary-softBorder)' : 'var(--mui-palette-border-main)',
                backgroundColor: selected ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-paper)',
                opacity: disabled ? 0.6 : 1,
                transition: 'all 0.15s ease',
                '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)' },
                '&.Mui-focusVisible': { boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
            }}
        >
            <Box sx={{ color: selected ? 'var(--crm-text-blue-700)' : 'var(--mui-palette-text-secondary)', display: 'flex', pt: 0.25 }}>{icon}</Box>
            <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: selected ? 'var(--crm-text-blue-900)' : 'var(--crm-slate-900)' }}>{title}</Typography>
                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{text}</Typography>
            </Box>
        </ButtonBase>
    );
}

/**
 * The import's mode (DAT-04 PR B), above the column mapping: add new records (with the duplicate choice of DAT-01), or
 * update existing records found by a key, optionally adding the rows that match none.
 */
export function ImportModePanel(props: ImportModePanelProps) {
    const { entity, plural, mode, keys, matchBy, addUnmatched } = props;
    const noun = plural.toLowerCase();
    const keyLabel = matchKeyLabel(entity, matchBy);
    const canUpdate = keys.length > 0;

    return (
        <Box
            sx={{
                px: 2,
                py: 1.5,
                mb: 2,
                border: '1px solid var(--mui-palette-border-main)',
                borderRadius: '10px',
                backgroundColor: 'var(--mui-palette-background-subtle)',
                minWidth: 0,
            }}
        >
            {canUpdate && (
                <>
                    <Typography id="import-mode-label" sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', mb: 1 }}>
                        What should this import do?
                    </Typography>
                    <Box role="radiogroup" aria-labelledby="import-mode-label" sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 1, mb: 1.5 }}>
                        <ModeCard
                            selected={mode === 'add'}
                            title="Add new records"
                            text={`Every row becomes a new ${noun.replace(/s$/, '')}.`}
                            icon={<AddCircleOutlineRounded fontSize="small" />}
                            onClick={() => props.onModeChange('add')}
                        />
                        <ModeCard
                            selected={mode === 'update'}
                            disabled={Boolean(props.updateDisabledReason)}
                            title="Update existing records"
                            text={props.updateDisabledReason ?? `Rows change the ${noun} they match. Blank cells keep the current value.`}
                            icon={<EditNoteRounded fontSize="small" />}
                            onClick={() => props.onModeChange('update')}
                        />
                    </Box>
                </>
            )}

            {mode === 'add' && props.duplicateMode && props.onDuplicateModeChange && (
                <ImportDuplicateModeSelect value={props.duplicateMode} onChange={props.onDuplicateModeChange} embedded />
            )}

            {mode === 'update' && (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                    <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: { xs: 'stretch', sm: 'center' }, gap: { xs: 0.75, sm: 2 } }}>
                        <Typography id={KEY_LABEL_ID} sx={{ flex: 1, minWidth: 0, fontSize: '0.82rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>
                            Find each record by
                        </Typography>
                        <Select
                            size="small"
                            value={matchBy}
                            labelId={KEY_LABEL_ID}
                            onChange={(e) => props.onMatchByChange(e.target.value as ImportMatchBy)}
                            sx={{ width: { xs: '100%', sm: 260 }, maxWidth: '100%', flexShrink: 0, fontSize: '0.82rem', backgroundColor: 'var(--mui-palette-background-paper)' }}
                        >
                            {keys.map((by) => (
                                <MenuItem key={by} value={by} sx={{ fontSize: '0.82rem' }}>
                                    {matchKeyLabel(entity, by)}
                                </MenuItem>
                            ))}
                        </Select>
                    </Box>
                    <FormControlLabel
                        control={<Checkbox size="small" checked={addUnmatched} disabled={Boolean(props.addDisabledReason)} onChange={(e) => props.onAddUnmatchedChange(e.target.checked)} />}
                        label={props.addDisabledReason ?? 'Also add rows that match no record'}
                        sx={{ ml: -0.75, '& .MuiFormControlLabel-label': { fontSize: '0.8rem', color: 'var(--crm-slate-700)' } }}
                    />
                    <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                        {`Rows whose ${keyLabel} matches one of your ${noun} update it. Blank cells keep the current value. `}
                        {addUnmatched
                            ? `Rows with no match are added as new ${noun}; rows that look like an existing record are skipped.`
                            : 'Rows with no match are skipped.'}
                        {matchBy === 'number' ? '' : ` A ${keyLabel} shared by several ${noun} fails the row: use the record number instead.`}
                    </Typography>
                </Box>
            )}
        </Box>
    );
}
