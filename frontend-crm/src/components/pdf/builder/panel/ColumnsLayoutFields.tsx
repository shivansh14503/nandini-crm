'use client';

import React from 'react';
import { Box, Tooltip } from '@mui/material';
import { SECTION_PRESETS, type Column } from '@/lib/pdf-document';
import { useBuilder, useBuilderEnv } from '../state/builderState';
import { setColumnWidths } from '../state/docOps';
import { Field, NumberInput } from './controls';

/** How many columns and how wide: the layout presets and the widths of a section's columns, or of a Columns block's (`ownerId`). */
export function ColumnsLayoutFields({ ownerId, columns }: { ownerId: string; columns: readonly Column[] }) {
    const { edit } = useBuilder();
    const { readOnly } = useBuilderEnv();
    const widths = columns.map((c) => c.widthPct);
    const key = widths.map((w) => Math.round(w)).join('-');
    return (
        <>
            <Field label="Layout">
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 0.75 }}>
                    {SECTION_PRESETS.map((preset) => {
                        const active = preset.widths.map((w) => Math.round(w)).join('-') === key;
                        return (
                            <Tooltip key={preset.key} title={preset.label} arrow>
                                <Box
                                    component="button"
                                    type="button"
                                    disabled={readOnly}
                                    aria-label={preset.label}
                                    aria-pressed={active}
                                    onClick={() => edit((d) => setColumnWidths(d, ownerId, preset.widths))}
                                    sx={{ display: 'flex', gap: '2px', p: 0.75, height: 30, borderRadius: '6px', border: `1px solid ${active ? 'var(--mui-palette-primary-main)' : 'var(--mui-palette-border-strong)'}`, backgroundColor: active ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-paper)', cursor: 'pointer' }}
                                >
                                    {preset.widths.map((w, i) => (
                                        <Box key={i} sx={{ flex: w, backgroundColor: active ? 'var(--crm-blue-300)' : 'var(--crm-slate-200)', borderRadius: '2px' }} />
                                    ))}
                                </Box>
                            </Tooltip>
                        );
                    })}
                </Box>
            </Field>
            <Field label="Widths (%)" hint="Or drag the bars between columns on the page.">
                <Box sx={{ display: 'flex', gap: 0.5 }}>
                    {columns.map((c, i) => (
                        <NumberInput
                            key={c.id}
                            value={Math.round(c.widthPct * 100) / 100}
                            onChange={(v) => {
                                if (v === undefined) return;
                                const next = [...widths];
                                next[i] = v;
                                edit((d) => setColumnWidths(d, ownerId, next), { coalesceKey: `widths:${ownerId}` });
                            }}
                            min={5}
                            max={95}
                            disabled={readOnly}
                            ariaLabel={`Column ${i + 1} width (%)`}
                        />
                    ))}
                </Box>
            </Field>
        </>
    );
}
