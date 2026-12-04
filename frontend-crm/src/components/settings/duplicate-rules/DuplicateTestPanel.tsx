'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Box, Button, CircularProgress, TextField, Typography } from '@mui/material';
import ScienceOutlinedIcon from '@mui/icons-material/ScienceOutlined';
import { ExistingRecordMatches } from '@/components/forms/ExistingRecordMatches';
import { errorMessage, inputSx, primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { FIELD_CATALOG } from '@/lib/duplicates/catalog';
import type { DupAction, DuplicateRule, DupModule } from '@/lib/duplicates/rules';
import { duplicateService } from '@/services/duplicate.service';
import type { DuplicateMatch, DuplicateRulesTestResult } from '@/types/duplicates.types';

export interface DuplicateTestPanelProps {
    module: DupModule;
    /** The draft rule list of the module (tested as it would be saved). */
    rules: DuplicateRule[];
    /** Only these fields (e.g. the rule being edited); default: every field rules can be on. */
    fields?: string[];
    /** Unique prefix for the inputs' ids. */
    idPrefix: string;
}

const ACTION_TITLES: Record<DupAction, string> = { block: 'Blocks the save', warn: 'Warns before saving', allow: 'Similar' };
const ACTION_ORDER: DupAction[] = ['block', 'warn', 'allow'];

/** Email fields take several addresses, separated by commas or spaces. */
const valueFor = (kind: string, raw: string): string | string[] =>
    kind === 'email'
        ? raw
              .split(/[\s,;]+/)
              .map((v) => v.trim())
              .filter(Boolean)
        : raw.trim();

/**
 * "Test a value" (Admin › Duplicate Rules, DAT-01): type values, see what a save would find under the draft rules
 * (POST /api/admin/duplicate-rules/test), with each value as the rules compare it, e.g.
 * "Mobile +91 98450 12345 → +919845012345 · 2 matches".
 */
export function DuplicateTestPanel({ module, rules, fields, idPrefix }: DuplicateTestPanelProps) {
    const catalog = FIELD_CATALOG[module];
    const shown = useMemo(() => (fields ?? Object.keys(catalog)).filter((f) => catalog[f]), [fields, catalog]);
    const [values, setValues] = useState<Record<string, string>>({});
    const [result, setResult] = useState<{ sent: Record<string, string>; answer: DuplicateRulesTestResult } | null>(null);
    const [error, setError] = useState<unknown>(null);
    const [running, setRunning] = useState(false);

    const filled = shown.filter((f) => (values[f] ?? '').trim());

    const run = async () => {
        if (filled.length === 0) return;
        const sent = Object.fromEntries(filled.map((f) => [f, values[f]]));
        setRunning(true);
        setError(null);
        try {
            const answer = await duplicateService.testRules({
                module,
                values: Object.fromEntries(filled.map((f) => [f, valueFor(catalog[f].kind, values[f])])),
                rules,
            });
            setResult({ sent, answer });
        } catch (err) {
            setResult(null);
            setError(err);
        } finally {
            setRunning(false);
        }
    };

    const byField = useMemo(() => {
        const out: Record<string, DuplicateMatch[]> = {};
        for (const match of result?.answer.matches ?? []) (out[match.field] ??= []).push(match);
        return out;
    }, [result]);

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <Box
                component="form"
                onSubmit={(e) => {
                    e.preventDefault();
                    void run();
                }}
                sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5, alignItems: 'start' }}
            >
                {shown.map((field) => (
                    <TextField
                        key={field}
                        id={`${idPrefix}-${field}`}
                        size="small"
                        label={catalog[field].label}
                        value={values[field] ?? ''}
                        onChange={(e) => setValues((prev) => ({ ...prev, [field]: e.target.value }))}
                        placeholder={catalog[field].kind === 'email' ? 'One or more addresses' : undefined}
                        sx={inputSx}
                        slotProps={{ htmlInput: { maxLength: catalog[field].kind === 'email' ? 3300 : 320 } }}
                    />
                ))}
                <Box sx={{ gridColumn: '1 / -1', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                    <Button
                        type="submit"
                        variant="contained"
                        disabled={running || filled.length === 0}
                        startIcon={running ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : <ScienceOutlinedIcon />}
                        sx={{ ...primaryButtonSx, minHeight: 40 }}
                    >
                        Test
                    </Button>
                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', flex: '1 1 220px' }}>
                        Uses the rules as shown here, saved or not. Records you can&apos;t open are counted but not named.
                    </Typography>
                </Box>
            </Box>

            {Boolean(error) && (
                <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    {errorMessage(error, 'Could not test the rules.')}
                </Alert>
            )}

            {result && (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }} aria-live="polite">
                    {Object.keys(result.sent).map((field) => {
                        const matches = byField[field] ?? [];
                        const normalised = result.answer.normalised[field] ?? [];
                        return (
                            <Box key={field} sx={{ minWidth: 0 }}>
                                <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-900)', wordBreak: 'break-word' }}>
                                    <Box component="span" sx={{ fontWeight: 700 }}>
                                        {catalog[field].label}
                                    </Box>{' '}
                                    {result.sent[field].trim()} → {normalised.length > 0 ? normalised.join(', ') : 'not a value the rules can compare'}
                                    {' · '}
                                    {matches.length === 0 ? 'no matches' : `${matches.length} ${matches.length === 1 ? 'match' : 'matches'}`}
                                </Typography>
                                {ACTION_ORDER.map((action) => {
                                    const group = matches.filter((m) => m.action === action);
                                    return group.length > 0 ? <ExistingRecordMatches key={action} matches={group} title={ACTION_TITLES[action]} showMatchedOn /> : null;
                                })}
                            </Box>
                        );
                    })}
                </Box>
            )}
        </Box>
    );
}
