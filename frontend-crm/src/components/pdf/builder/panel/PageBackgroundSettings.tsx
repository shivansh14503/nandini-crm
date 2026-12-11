'use client';

import React from 'react';
import { Box } from '@mui/material';
import { PAGE_DIMENSIONS_MM, type Theme } from '@/lib/pdf-document';
import { useBuilder, useBuilderEnv } from '../state/builderState';
import { ColorInput, Field, NumberInput, PanelSection, Segmented, SwitchRow, TextInput } from './controls';
import { ImageUploadField } from './ImageUploadField';
import { ShowRuleField } from './ShowRuleField';

type Watermark = NonNullable<Theme['watermark']>;

const NEW_WATERMARK: Watermark = { text: 'DRAFT', opacityPct: 10, sizePt: 96, angle: 35 };

const LETTERHEAD_PAGES = [
    { value: 'all' as const, label: 'Every page', title: 'Behind every page' },
    { value: 'first' as const, label: 'First page only', title: 'Behind the first page only' },
];

/** Document settings › Letterhead and Watermark (CRM-423): what prints behind and across every page. */
export function PageBackgroundSettings() {
    const { doc, edit } = useBuilder();
    const { readOnly, notify } = useBuilderEnv();
    const { letterhead, watermark } = doc.theme;
    const dims = PAGE_DIMENSIONS_MM[doc.page.size];
    const [pageW, pageH] = doc.page.orientation === 'landscape' ? [dims.height, dims.width] : [dims.width, dims.height];
    const setWatermark = <K extends keyof Watermark>(key: K, value: Watermark[K]) =>
        edit(
            (d) => {
                if (!d.theme.watermark) return;
                if (value === undefined) delete d.theme.watermark[key];
                else d.theme.watermark[key] = value;
            },
            { coalesceKey: `watermark:${key}` },
        );

    return (
        <>
            <PanelSection title="Letterhead">
                <Field
                    label="Letterhead image"
                    hint={`Printed edge to edge behind the content, like preprinted paper. Make it the page's shape (${pageW} × ${pageH} mm), and set the page margins so the content stays clear of its printed parts.`}
                >
                    <ImageUploadField
                        value={letterhead?.assetKey}
                        onChange={(key) => edit((d) => void (key ? (d.theme.letterhead = { assetKey: key, pages: d.theme.letterhead?.pages ?? 'all' }) : delete d.theme.letterhead))}
                        onError={(msg) => notify(msg, 'error')}
                        disabled={readOnly}
                        emptyLabel="No letterhead"
                    />
                </Field>
                {letterhead && (
                    <Field label="Print it on">
                        <Segmented value={letterhead.pages} onChange={(pages) => edit((d) => void (d.theme.letterhead && (d.theme.letterhead.pages = pages)))} options={LETTERHEAD_PAGES} disabled={readOnly} ariaLabel="Pages the letterhead prints on" />
                    </Field>
                )}
            </PanelSection>
            <PanelSection title="Watermark">
                <SwitchRow
                    label="Print a watermark"
                    hint="Large faint text across every page, such as DRAFT or COPY"
                    checked={Boolean(watermark)}
                    onChange={(on) => edit((d) => void (on ? (d.theme.watermark = { ...NEW_WATERMARK }) : delete d.theme.watermark))}
                    disabled={readOnly}
                />
                {watermark && (
                    <>
                        <Field label="Text">
                            <TextInput value={watermark.text} onChange={(v) => setWatermark('text', v)} disabled={readOnly} ariaLabel="Watermark text" maxLength={60} />
                        </Field>
                        <Field label="Colour" hint="None = the accent colour">
                            <ColorInput value={watermark.color} onChange={(v) => setWatermark('color', v === 'accent' ? undefined : v)} accent={doc.theme.accentColor} allowAccent={false} disabled={readOnly} ariaLabel="Watermark colour" />
                        </Field>
                        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 1 }}>
                            <Field label="Strength">
                                <NumberInput value={watermark.opacityPct} onChange={(v) => setWatermark('opacityPct', v ?? NEW_WATERMARK.opacityPct)} min={3} max={60} unit="%" disabled={readOnly} ariaLabel="Watermark strength" />
                            </Field>
                            <Field label="Size">
                                <NumberInput value={watermark.sizePt} onChange={(v) => setWatermark('sizePt', v ?? NEW_WATERMARK.sizePt)} min={24} max={200} step={2} unit="pt" disabled={readOnly} ariaLabel="Watermark size" />
                            </Field>
                            <Field label="Angle">
                                <NumberInput value={watermark.angle} onChange={(v) => setWatermark('angle', v ?? 0)} min={-90} max={90} step={5} unit="°" disabled={readOnly} ariaLabel="Watermark angle" />
                            </Field>
                        </Box>
                        <Field label="Show / hide rule">
                            <ShowRuleField what="watermark" rule={watermark.showWhen} disabled={readOnly} onChange={(next) => setWatermark('showWhen', next)} />
                        </Field>
                    </>
                )}
            </PanelSection>
        </>
    );
}
