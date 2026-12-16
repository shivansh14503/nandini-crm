'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import { DEFAULT_PDF_INFO, fillInfoText, PDF_INFO_KEYS, type PdfInfoKey } from '@/lib/pdf-document';
import { FieldPickerButton } from '../common/FieldPicker';
import { useBuilder, useBuilderEnv } from '../state/builderState';
import { Field, PanelSection, TextInput } from './controls';

/** What an empty title prints (the server names the file; the builder has no record file to name). */
const FILE_NAME_TITLE = 'The PDF’s file name (Document Series › File names)';

const LABELS: Record<PdfInfoKey, { label: string; hint: string }> = {
    title: { label: 'Title', hint: 'Shown by PDF viewers in the tab and title bar, and by search tools' },
    author: { label: 'Author', hint: 'Usually your company' },
    subject: { label: 'Subject', hint: 'Optional' },
};

/**
 * Document settings › PDF properties (CRM-434): the title, author and subject written into each PDF, with `{field}`
 * placeholders. Empty = the module's default; an empty title is the record's file name (Admin › Document Series › File
 * names, CRM-578).
 */
export function PdfPropertiesSettings() {
    const { doc, edit } = useBuilder();
    const { module, registry, context, readOnly } = useBuilderEnv();
    const defaults: Partial<Record<PdfInfoKey, string>> = DEFAULT_PDF_INFO[module] ?? {};
    const fields = registry.fields.filter((f) => f.type !== 'image');
    const set = (key: PdfInfoKey, value: string) =>
        edit(
            (d) => {
                const info = { ...d.theme.pdfInfo };
                if (value) info[key] = value;
                else delete info[key];
                if (Object.keys(info).length) d.theme.pdfInfo = info;
                else delete d.theme.pdfInfo;
            },
            { coalesceKey: `pdfInfo:${key}` },
        );

    return (
        <PanelSection title="PDF properties">
            {PDF_INFO_KEYS.map((key) => {
                const own = doc.theme.pdfInfo?.[key] ?? '';
                const printed = fillInfoText(own || defaults[key] || '', context);
                const fileNameTitle = key === 'title' && !printed;
                return (
                    <Field key={key} label={LABELS[key].label} hint={LABELS[key].hint}>
                        <TextInput value={own} onChange={(v) => set(key, v)} placeholder={defaults[key] ?? (key === 'title' ? 'File name' : '')} disabled={readOnly} ariaLabel={`PDF ${key}`} maxLength={300} />
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, justifyContent: 'space-between', flexWrap: 'wrap' }}>
                            <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', minWidth: 0, flex: '1 1 140px', overflowWrap: 'anywhere' }}>
                                {printed ? `This preview: ${printed}` : fileNameTitle ? FILE_NAME_TITLE : 'Left out of this preview’s PDF'}
                            </Typography>
                            <FieldPickerButton fields={fields} variant="compact" disabled={readOnly} onPick={(f) => set(key, `${own || defaults[key] || ''}{${f.path}}`)} />
                        </Box>
                    </Field>
                );
            })}
            <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-muted)' }}>
                Fields go in braces, such as {'{customer.organizationName}'}. A Title block can also be a PDF bookmark (its settings).
            </Typography>
        </PanelSection>
    );
}
