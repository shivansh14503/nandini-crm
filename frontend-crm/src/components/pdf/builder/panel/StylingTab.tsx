'use client';

import React, { useState } from 'react';
import { current } from 'immer';
import { Box, Breadcrumbs, Button, IconButton, Link, Tooltip, Typography } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ViewWeekOutlinedIcon from '@mui/icons-material/ViewWeekOutlined';
import CropPortraitOutlinedIcon from '@mui/icons-material/CropPortraitOutlined';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { BLOCK_LABELS, blockName, blocksIn, DEFAULT_PDF_FONT, newPaletteId, PAGE_SIZES, PALETTE_LIMIT, PDF_FONT_KEYS, PDF_FONTS, SECTION_PAGES, SECTION_PAGES_LABELS, sectionName, TEXT_STYLE_KEYS, TEXT_STYLE_LABELS, textStyleCss, textStyleOf, withPaletteColors, type PdfFontKey, type SectionPages, type Style, type TextStyle, type TextStyleKey } from '@/lib/pdf-document';
import { LabeledSwitch, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { BLOCK_ICONS, ISSUER_TEXT } from '../blockMeta';
import { cssToStyle } from '../canvas/cssToStyle';
import { useBuilder, useBuilderEnv } from '../state/builderState';
import { BAND_LABELS, columnParent, findBlock, findColumn, findSection, removeColumn, type ColumnLocation, type Selection } from '../state/docOps';
import { useSelectionActions } from '../state/useSelectionActions';
import { BlockSettings } from './BlockSettings';
import { ShowRuleField } from './ShowRuleField';
import { ColumnsLayoutFields } from './ColumnsLayoutFields';
import { ColorInput, Field, NumberInput, PanelSection, Segmented, SelectInput, StyleEditor, SwitchRow, TextInput } from './controls';
import { ImageUploadField } from './ImageUploadField';
import { PageBackgroundSettings } from './PageBackgroundSettings';
import { PdfPropertiesSettings } from './PdfPropertiesSettings';
import { RenameInput } from './RenameInput';
import { SyncedNotice } from './SyncedNotice';

/** Template-level fields that live outside the document (not part of undo history). */
export interface TemplateMeta {
    name: string;
    description: string;
    isActive: boolean;
    isDefault: boolean;
}

function applyStylePatch(style: Style, patch: Partial<Style>): void {
    for (const [key, value] of Object.entries(patch) as [keyof Style, unknown][]) {
        if (value === undefined) delete style[key];
        else (style as Record<string, unknown>)[key] = value;
    }
}

// ─── Document ───────────────────────────────────────────────────────────────────

const FONT_OPTIONS = PDF_FONT_KEYS.map((key) => ({ value: key, label: PDF_FONTS[key].label }));
const SAME_AS_BODY = 'same';
const HEADING_FONT_OPTIONS: { value: PdfFontKey | typeof SAME_AS_BODY; label: string }[] = [{ value: SAME_AS_BODY, label: 'Same as body' }, ...FONT_OPTIONS];

const TEXT_STYLE_OPTIONS = TEXT_STYLE_KEYS.map((key) => ({ value: key, label: TEXT_STYLE_LABELS[key] }));
const STYLE_FONT_DEFAULT = 'default';
const STYLE_FONT_OPTIONS: { value: PdfFontKey | typeof STYLE_FONT_DEFAULT; label: string }[] = [{ value: STYLE_FONT_DEFAULT, label: 'Default' }, ...FONT_OPTIONS];

function DocumentSettings({ meta, onMetaChange, isNew, isCurrentDefault }: { meta: TemplateMeta; onMetaChange: (patch: Partial<TemplateMeta>) => void; isNew: boolean; isCurrentDefault: boolean }) {
    const { doc, edit } = useBuilder();
    const { module, readOnly, notify } = useBuilderEnv();
    const disabled = readOnly;
    const m = doc.page.margins;
    const t = doc.theme;
    const setMargin = (key: keyof typeof m, v: number | undefined) => edit((d) => void (d.page.margins[key] = v ?? 0), { coalesceKey: `margin:${key}` });
    const headerHasPageNumber = doc.header.some((section) => blocksIn(section.columns).some((block) => block.type === 'pageNumber'));
    const setTheme = <K extends keyof typeof t>(key: K, v: (typeof t)[K], coalesce = true) => edit((d) => void (d.theme[key] = v), coalesce ? { coalesceKey: `theme:${String(key)}` } : undefined);
    const [styleKey, setStyleKey] = useState<TextStyleKey>('h1');
    const textStyle = textStyleOf(t, styleKey);
    /** The first change to a style stores the whole style (starting from its default); unset properties are dropped. */
    const setTextStyle = (patch: Partial<TextStyle>) =>
        edit(
            (d) => {
                const next = Object.fromEntries(Object.entries({ ...textStyleOf(d.theme, styleKey), ...patch }).filter(([, value]) => value !== undefined)) as TextStyle;
                d.theme.textStyles = { ...d.theme.textStyles, [styleKey]: next };
            },
            { coalesceKey: `text-style:${styleKey}:${Object.keys(patch).join()}` },
        );
    const resetTextStyle = () =>
        edit((d) => {
            const rest = { ...d.theme.textStyles };
            delete rest[styleKey];
            if (Object.keys(rest).length > 0) d.theme.textStyles = rest;
            else delete d.theme.textStyles;
        });
    const palette = t.palette ?? [];
    /** Removing a brand colour writes its hex wherever it was used, so nothing on the page changes. */
    const removePaletteColor = (id: string) =>
        edit((d) => {
            const baked = withPaletteColors(current(d), d.theme.palette, (other) => other !== id);
            d.header = baked.header;
            d.body = baked.body;
            d.footer = baked.footer;
            const rest = (d.theme.palette ?? []).filter((c) => c.id !== id);
            if (rest.length > 0) d.theme.palette = rest;
            else delete d.theme.palette;
        });
    /** A font left on its default is not stored, so a template without font choices stays as it was. */
    const setFont = (role: 'body' | 'heading', font: PdfFontKey | undefined) =>
        edit((d) => {
            const fonts = { ...d.theme.fonts, [role]: font };
            if (!font) delete fonts[role];
            if (fonts.body || fonts.heading) d.theme.fonts = fonts;
            else delete d.theme.fonts;
        });

    return (
        <>
            <PanelSection title="General" defaultExpanded>
                <Field label="Template name">
                    <TextInput value={meta.name} onChange={(v) => onMetaChange({ name: v })} disabled={disabled} ariaLabel="Template name" maxLength={120} />
                </Field>
                <Field label="Description">
                    <TextInput value={meta.description} onChange={(v) => onMetaChange({ description: v })} disabled={disabled} ariaLabel="Template description" multiline />
                </Field>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-slate-700)' }}>Active</Typography>
                    <LabeledSwitch label="Active" checked={meta.isActive} disabled={disabled || isCurrentDefault} disabledReason={isCurrentDefault ? 'The default template must stay active.' : undefined} onChange={(v) => onMetaChange({ isActive: v, ...(v ? {} : { isDefault: false }) })} />
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Box>
                        <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-slate-700)' }}>Default</Typography>
                        <Typography sx={{ fontSize: '0.68rem', color: 'var(--mui-palette-text-muted)' }}>Used when users click Print / PDF</Typography>
                    </Box>
                    <LabeledSwitch
                        label="Default"
                        checked={meta.isDefault}
                        disabled={disabled || isCurrentDefault || !meta.isActive}
                        disabledReason={isCurrentDefault ? 'Make another template the default instead.' : !meta.isActive ? 'Activate the template first.' : undefined}
                        onChange={(v) => onMetaChange({ isDefault: v })}
                    />
                </Box>
                {isNew && <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-muted)' }}>Nothing is stored until you click Create template.</Typography>}
            </PanelSection>
            <PanelSection title="Page">
                <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                    <Field label="Size">
                        <SelectInput value={doc.page.size} onChange={(v) => edit((d) => void (d.page.size = v))} options={PAGE_SIZES.map((s) => ({ value: s, label: s }))} disabled={disabled} ariaLabel="Page size" />
                    </Field>
                    <Field label="Orientation">
                        <SelectInput
                            value={doc.page.orientation}
                            onChange={(v) => edit((d) => void (d.page.orientation = v))}
                            options={[
                                { value: 'portrait', label: 'Portrait' },
                                { value: 'landscape', label: 'Landscape' },
                            ]}
                            disabled={disabled}
                            ariaLabel="Orientation"
                        />
                    </Field>
                </Box>
                <Field label="Margins (mm)" hint="Top / bottom must leave room for the header / footer: they print inside these margins.">
                    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 0.5 }}>
                        {(['top', 'right', 'bottom', 'left'] as const).map((k) => (
                            <Box key={k}>
                                <Typography sx={{ fontSize: '0.64rem', color: 'var(--mui-palette-text-muted)', textAlign: 'center', textTransform: 'capitalize' }}>{k}</Typography>
                                <NumberInput value={m[k]} onChange={(v) => setMargin(k, v)} min={0} max={k === 'top' || k === 'bottom' ? 120 : 80} step={0.5} disabled={disabled} ariaLabel={`${k} margin (mm)`} />
                            </Box>
                        ))}
                    </Box>
                </Field>
                <Field
                    label="Show header on"
                    hint={
                        doc.page.headerOn === 'firstPage'
                            ? headerHasPageNumber
                                ? 'Move the page number out of the header (to the footer): it can only print in a header shown on every page.'
                                : 'Page 1 opens with the header; later pages start at the top margin and leave no room for it.'
                            : 'The header prints inside the top margin of every page.'
                    }
                >
                    <Segmented
                        value={doc.page.headerOn}
                        onChange={(v) => edit((d) => void (d.page.headerOn = v))}
                        options={[
                            { value: 'everyPage', label: 'Every page' },
                            { value: 'firstPage', label: 'First page only' },
                        ]}
                        disabled={disabled}
                        ariaLabel="Show header on"
                    />
                </Field>
                <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                    <Field label="Header offset" hint={doc.page.headerOn === 'firstPage' ? 'From the page top, on page 1' : 'From the page top'}>
                        <NumberInput value={m.header} onChange={(v) => setMargin('header', v)} min={0} max={60} step={0.5} unit="mm" disabled={disabled} ariaLabel="Header offset (mm)" />
                    </Field>
                    <Field label="Footer offset" hint="From the page bottom">
                        <NumberInput value={m.footer} onChange={(v) => setMargin('footer', v)} min={0} max={60} step={0.5} unit="mm" disabled={disabled} ariaLabel="Footer offset (mm)" />
                    </Field>
                </Box>
            </PanelSection>
            <PageBackgroundSettings />
            <PdfPropertiesSettings />
            <PanelSection title="Theme">
                <Field label="Accent colour" hint="Used wherever a colour is set to “Accent”">
                    <ColorInput value={t.accentColor} onChange={(v) => v && v !== 'accent' && setTheme('accentColor', v)} accent={t.accentColor} allowAccent={false} allowNone={false} disabled={disabled} ariaLabel="Accent colour" />
                </Field>
                <Field label="Text colour">
                    <ColorInput value={t.textColor} onChange={(v) => v && v !== 'accent' && setTheme('textColor', v)} accent={t.accentColor} allowAccent={false} allowNone={false} disabled={disabled} ariaLabel="Text colour" />
                </Field>
                <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                    <Field label="Base font size">
                        <NumberInput value={t.fontSize} onChange={(v) => setTheme('fontSize', v ?? 9.5)} min={6} max={16} step={0.5} unit="pt" disabled={disabled} ariaLabel="Base font size" />
                    </Field>
                    <Field label="Line height">
                        <NumberInput value={t.lineHeight} onChange={(v) => setTheme('lineHeight', v ?? 1.4)} min={1} max={2.5} step={0.05} disabled={disabled} ariaLabel="Line height" />
                    </Field>
                </Box>
                <Field label="Fewest lines at a page edge" hint="A paragraph split by a page break leaves at least this many lines on each page. Empty = 2">
                    <NumberInput
                        value={t.minLines}
                        onChange={(v) => edit((d) => (v === undefined || v === 2 ? void delete d.theme.minLines : void (d.theme.minLines = v)), { coalesceKey: 'theme:minLines' })}
                        min={1}
                        max={5}
                        optional
                        disabled={disabled}
                        ariaLabel="Fewest lines at a page edge"
                    />
                </Field>
                <Field label="Body font">
                    <SelectInput value={t.fonts?.body ?? DEFAULT_PDF_FONT} onChange={(v) => setFont('body', v === DEFAULT_PDF_FONT ? undefined : v)} options={FONT_OPTIONS} disabled={disabled} ariaLabel="Body font" />
                </Field>
                <Field label="Heading font" hint="Titles, section titles and address headings">
                    <SelectInput value={t.fonts?.heading ?? SAME_AS_BODY} onChange={(v) => setFont('heading', v === SAME_AS_BODY ? undefined : v)} options={HEADING_FONT_OPTIONS} disabled={disabled} ariaLabel="Heading font" />
                </Field>
            </PanelSection>
            <PanelSection title="Text styles">
                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.4 }}>
                    Titles follow Heading 1 to 3 by their level, and any section, column or block can take a style by name. Body text is the Theme above. Labels and table headings follow their style once you change it.
                </Typography>
                <Field label="Style">
                    <SelectInput value={styleKey} onChange={setStyleKey} options={TEXT_STYLE_OPTIONS} ariaLabel="Text style to set up" />
                </Field>
                <Box className="light" data-testid="text-style-sample" sx={{ p: 1, borderRadius: '8px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: '#fff', color: t.textColor, fontSize: `${t.fontSize}pt`, overflow: 'hidden', overflowWrap: 'anywhere' }}>
                    <Box style={cssToStyle(textStyleCss(textStyle, t))}>{TEXT_STYLE_LABELS[styleKey]}</Box>
                </Box>
                <Field label="Font">
                    <SelectInput value={textStyle.font ?? STYLE_FONT_DEFAULT} onChange={(v) => setTextStyle({ font: v === STYLE_FONT_DEFAULT ? undefined : v })} options={STYLE_FONT_OPTIONS} disabled={disabled} ariaLabel="Text style font" />
                </Field>
                <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                    <Field label="Font size">
                        <NumberInput value={textStyle.fontSize} onChange={(v) => setTextStyle({ fontSize: v })} min={5} max={48} step={0.5} unit="pt" optional disabled={disabled} ariaLabel="Text style font size" />
                    </Field>
                    <Field label="Line height">
                        <NumberInput value={textStyle.lineHeight} onChange={(v) => setTextStyle({ lineHeight: v })} min={0.8} max={3} step={0.1} optional disabled={disabled} ariaLabel="Text style line height" />
                    </Field>
                </Box>
                <Field label="Weight / style">
                    <Box sx={{ display: 'flex', gap: 1 }}>
                        <Segmented
                            value={textStyle.fontWeight}
                            onChange={(v) => setTextStyle({ fontWeight: v === textStyle.fontWeight ? undefined : v })}
                            options={[
                                { value: 'normal', label: 'Regular' },
                                { value: 'bold', label: 'Bold' },
                            ]}
                            disabled={disabled}
                            ariaLabel="Text style weight"
                        />
                        <Segmented
                            value={textStyle.fontStyle}
                            onChange={(v) => setTextStyle({ fontStyle: v === textStyle.fontStyle ? undefined : v })}
                            options={[
                                { value: 'normal', label: 'Upright' },
                                { value: 'italic', label: 'Italic' },
                            ]}
                            disabled={disabled}
                            ariaLabel="Text style slant"
                        />
                    </Box>
                </Field>
                <Field label="Colour" hint="None = the text colour around it">
                    <ColorInput value={textStyle.color} onChange={(v) => setTextStyle({ color: v })} accent={t.accentColor} disabled={disabled} ariaLabel="Text style colour" />
                </Field>
                <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                    <Field label="Letter spacing">
                        <NumberInput value={textStyle.letterSpacing} onChange={(v) => setTextStyle({ letterSpacing: v })} min={0} max={10} step={0.5} unit="px" optional disabled={disabled} ariaLabel="Text style letter spacing" />
                    </Field>
                    <Field label="Case">
                        <SelectInput
                            value={textStyle.textTransform ?? 'none'}
                            onChange={(v) => setTextStyle({ textTransform: v === 'none' ? undefined : v })}
                            options={[
                                { value: 'none', label: 'As typed' },
                                { value: 'uppercase', label: 'UPPERCASE' },
                            ]}
                            disabled={disabled}
                            ariaLabel="Text style case"
                        />
                    </Field>
                </Box>
                {!disabled && t.textStyles?.[styleKey] && (
                    <Button size="small" variant="outlined" onClick={resetTextStyle} sx={{ alignSelf: 'flex-start', textTransform: 'none', borderRadius: '8px', fontSize: '0.78rem', fontWeight: 600 }}>
                        Back to the default {TEXT_STYLE_LABELS[styleKey]}
                    </Button>
                )}
            </PanelSection>
            <PanelSection title="Brand colours">
                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.4 }}>
                    Name the colours of your brand once. Every colour setting offers them, and changing one here changes it everywhere it is used.
                </Typography>
                {palette.map((c, index) => (
                    <Box key={c.id} data-palette-color={c.id} sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, p: 1, borderRadius: '8px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                <TextInput value={c.name} onChange={(v) => edit((d) => void ((d.theme.palette ?? [])[index].name = v), { coalesceKey: `palette-name:${c.id}` })} disabled={disabled} ariaLabel={`Brand colour ${index + 1} name`} maxLength={40} placeholder="Name" />
                            </Box>
                            {!disabled && (
                                <Tooltip title="Remove. Places that use it keep the colour." arrow>
                                    <IconButton size="small" aria-label={`Remove brand colour ${c.name}`} onClick={() => removePaletteColor(c.id)} sx={{ width: 32, height: 32, color: 'var(--mui-palette-text-secondary)', '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' } }}>
                                        <DeleteOutlineRoundedIcon sx={{ fontSize: 18 }} />
                                    </IconButton>
                                </Tooltip>
                            )}
                        </Box>
                        <ColorInput
                            value={c.color}
                            onChange={(v) => v && edit((d) => void ((d.theme.palette ?? [])[index].color = v), { coalesceKey: `palette-color:${c.id}` })}
                            accent={t.accentColor}
                            allowAccent={false}
                            allowNone={false}
                            disabled={disabled}
                            ariaLabel={`Brand colour ${c.name}`}
                        />
                    </Box>
                ))}
                {!disabled && (
                    <Button
                        size="small"
                        variant="outlined"
                        startIcon={<AddRoundedIcon />}
                        disabled={palette.length >= PALETTE_LIMIT}
                        onClick={() => edit((d) => void (d.theme.palette = [...(d.theme.palette ?? []), { id: newPaletteId(), name: `Colour ${(d.theme.palette?.length ?? 0) + 1}`, color: d.theme.accentColor }]))}
                        sx={{ alignSelf: 'flex-start', textTransform: 'none', borderRadius: '8px', fontSize: '0.78rem', fontWeight: 600 }}
                    >
                        {palette.length >= PALETTE_LIMIT ? `${PALETTE_LIMIT} colours at most` : 'Add colour'}
                    </Button>
                )}
            </PanelSection>
            <PanelSection title="Company">
                <Field label="Logo">
                    <ImageUploadField value={t.logoAssetKey} onChange={(key) => edit((d) => void (key ? (d.theme.logoAssetKey = key) : delete d.theme.logoAssetKey))} onError={(msg) => notify(msg, 'error')} disabled={disabled} emptyLabel="No logo" />
                </Field>
                <Field label="Seal" hint="Printed by an Image block set to Company seal">
                    <ImageUploadField value={t.sealAssetKey} onChange={(key) => edit((d) => void (key ? (d.theme.sealAssetKey = key) : delete d.theme.sealAssetKey))} onError={(msg) => notify(msg, 'error')} disabled={disabled} emptyLabel="No seal" />
                </Field>
                <SwitchRow
                    label="Use the issuing company's branding"
                    hint={`Prints with the logo, seal and brand colour of ${ISSUER_TEXT[module]} (Admin › Company Details), where that company has them. Off = this template's own for every company.`}
                    checked={!t.ownBranding}
                    onChange={(on) => edit((d) => void (on ? delete d.theme.ownBranding : (d.theme.ownBranding = true)))}
                    disabled={disabled}
                />
                {(
                    [
                        ['companyName', 'Company name', 200, false],
                        ['companyAddress', 'Address', 1000, true],
                        ['companyPhone', 'Phone', 100, false],
                        ['companyEmail', 'Email', 200, false],
                        ['companyGstin', 'GSTIN', 50, false],
                        ['companyWebsite', 'Website', 200, false],
                    ] as const
                ).map(([key, label, max, multiline]) => (
                    <Field key={key} label={label}>
                        <TextInput value={t[key]} onChange={(v) => setTheme(key, v)} disabled={disabled} ariaLabel={label} maxLength={max} multiline={multiline} />
                    </Field>
                ))}
            </PanelSection>
        </>
    );
}

// ─── Section / column ───────────────────────────────────────────────────────────

const EVERY_PAGE = 'every';
const SECTION_PAGE_OPTIONS: { value: SectionPages | typeof EVERY_PAGE; label: string }[] = [{ value: EVERY_PAGE, label: 'Every page' }, ...SECTION_PAGES.map((pages) => ({ value: pages, label: SECTION_PAGES_LABELS[pages] }))];

function SectionSettings({ id }: { id: string }) {
    const { doc, edit } = useBuilder();
    const { readOnly } = useBuilderEnv();
    const at = findSection(doc, id);
    if (!at) return null;
    return (
        <>
            <PanelSection title="Columns" defaultExpanded>
                <ColumnsLayoutFields ownerId={id} columns={at.section.columns} />
            </PanelSection>
            {at.band === 'footer' && (
                <PanelSection title="Pages" defaultExpanded={Boolean(at.section.pages)}>
                    <Field label="Print on" hint="Give the first or last page a footer of its own: add a section for it and pick its pages. The page here shows every footer section; the PDF pane shows each page's.">
                        <SelectInput
                            value={at.section.pages ?? EVERY_PAGE}
                            onChange={(v) =>
                                edit((d) => {
                                    const s = findSection(d, id);
                                    if (!s) return;
                                    if (v === EVERY_PAGE) delete s.section.pages;
                                    else s.section.pages = v;
                                })
                            }
                            options={SECTION_PAGE_OPTIONS}
                            disabled={readOnly}
                            ariaLabel="Pages this footer section prints on"
                        />
                    </Field>
                </PanelSection>
            )}
            <PanelSection title="Show / hide rule">
                <ShowRuleField
                    what="section"
                    rule={at.section.showWhen}
                    disabled={readOnly}
                    onChange={(next) =>
                        edit((d) => {
                            const s = findSection(d, id);
                            if (!s) return;
                            if (next) s.section.showWhen = next;
                            else delete s.section.showWhen;
                        })
                    }
                />
            </PanelSection>
            <StyleEditor
                kind="section"
                style={at.section.style}
                accent={doc.theme.accentColor}
                disabled={readOnly}
                groups={['background', 'spacing', 'border', 'typography', 'layout']}
                onChange={(patch) =>
                    edit(
                        (d) => {
                            const s = findSection(d, id);
                            if (s) applyStylePatch(s.section.style, patch);
                        },
                        { coalesceKey: `style:${id}:${Object.keys(patch).join(',')}` },
                    )
                }
            />
        </>
    );
}

function ColumnSettings({ id }: { id: string }) {
    const { doc, edit } = useBuilder();
    const { readOnly } = useBuilderEnv();
    const at = findColumn(doc, id);
    if (!at) return null;
    const owner = columnParent(at) ? 'Columns block' : 'section';
    return (
        <>
            <PanelSection title="Column" defaultExpanded>
                <Typography sx={{ fontSize: '0.78rem', color: 'var(--crm-slate-600)' }}>
                    Column {at.columnIndex + 1} of {at.siblings.length} · {Math.round(at.column.widthPct)}% wide · {at.column.blocks.length} block{at.column.blocks.length === 1 ? '' : 's'}
                </Typography>
                <Box>
                    <Button
                        size="small"
                        variant="outlined"
                        color="error"
                        disabled={readOnly}
                        startIcon={<DeleteOutlineRoundedIcon sx={{ fontSize: 16 }} />}
                        onClick={() => edit((d) => removeColumn(d, id), { select: null })}
                        sx={{ textTransform: 'none', fontSize: '0.76rem' }}
                    >
                        {at.siblings.length === 1 ? `Delete column and ${owner}` : 'Delete column'}
                    </Button>
                    <Typography sx={{ fontSize: '0.68rem', color: 'var(--mui-palette-text-muted)', mt: 0.5 }}>
                        {at.siblings.length === 1 ? `This is the only column, so the whole ${owner} is removed.` : 'Its blocks are deleted too; the neighbouring column takes over its width.'}
                    </Typography>
                </Box>
            </PanelSection>
            <StyleEditor
                kind="column"
                style={at.column.style}
                accent={doc.theme.accentColor}
                disabled={readOnly}
                groups={['layout', 'background', 'spacing', 'border', 'typography']}
                onChange={(patch) =>
                    edit(
                        (d) => {
                            const c = findColumn(d, id);
                            if (c) applyStylePatch(c.column.style, patch);
                        },
                        { coalesceKey: `style:${id}:${Object.keys(patch).join(',')}` },
                    )
                }
            />
        </>
    );
}

function BlockStyling({ id }: { id: string }) {
    const { doc, edit } = useBuilder();
    const { readOnly } = useBuilderEnv();
    const at = findBlock(doc, id);
    if (!at) return null;
    return (
        <>
            <BlockSettings block={at.block} />
            <PanelSection title="Show / hide rule">
                <ShowRuleField
                    what="block"
                    rule={at.block.showWhen}
                    disabled={readOnly}
                    onChange={(next) =>
                        edit((d) => {
                            const b = findBlock(d, id);
                            if (!b) return;
                            if (next) b.block.showWhen = next;
                            else delete b.block.showWhen;
                        })
                    }
                />
            </PanelSection>
            <StyleEditor
                kind="block"
                style={at.block.style}
                accent={doc.theme.accentColor}
                disabled={readOnly}
                groups={['typography', 'background', 'spacing', 'border', 'layout']}
                onChange={(patch) =>
                    edit(
                        (d) => {
                            const b = findBlock(d, id);
                            if (b) applyStylePatch(b.block.style, patch);
                        },
                        { coalesceKey: `style:${id}:${Object.keys(patch).join(',')}` },
                    )
                }
            />
        </>
    );
}

/** Several sections or blocks selected (CRM-411): what can be done to all of them, and the style they share. */
function ManySettings() {
    const { doc, selection, edit } = useBuilder();
    const { readOnly } = useBuilderEnv();
    const actions = useSelectionActions();
    if (!selection || selection.kind === 'column') return null;
    const kind = selection.kind;
    const first = kind === 'block' ? findBlock(doc, selection.id)?.block : findSection(doc, selection.id)?.section;
    if (!first) return null;
    const ids = actions.items.map((item) => item.id);
    const actionSx = { textTransform: 'none', fontSize: '0.76rem' } as const;
    return (
        <>
            <PanelSection title={`${actions.label} selected`} defaultExpanded>
                <Typography sx={{ fontSize: '0.76rem', color: 'var(--crm-slate-600)' }}>
                    Drag one of them to move them all. A style set below is given to each of them; the values shown are those of the one clicked last. Shift or Ctrl + click takes one out.
                </Typography>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                    <Button size="small" variant="outlined" startIcon={<ContentCopyOutlinedIcon sx={{ fontSize: 15 }} />} onClick={() => actions.copy()} sx={actionSx}>
                        Copy
                    </Button>
                    <Button size="small" variant="outlined" disabled={readOnly} onClick={actions.duplicate} sx={actionSx}>
                        Duplicate
                    </Button>
                    <Button size="small" variant="outlined" color="error" disabled={readOnly} startIcon={<DeleteOutlineRoundedIcon sx={{ fontSize: 16 }} />} onClick={actions.remove} sx={actionSx}>
                        Delete
                    </Button>
                </Box>
            </PanelSection>
            <StyleEditor
                kind={kind}
                style={first.style}
                accent={doc.theme.accentColor}
                disabled={readOnly}
                groups={kind === 'block' ? ['typography', 'background', 'spacing', 'border', 'layout'] : ['background', 'spacing', 'border', 'typography', 'layout']}
                onChange={(patch) =>
                    edit(
                        (d) => {
                            for (const id of ids) {
                                const target = kind === 'block' ? findBlock(d, id)?.block : findSection(d, id)?.section;
                                if (target) applyStylePatch(target.style, patch);
                            }
                        },
                        { coalesceKey: `style:${ids.join('+')}:${Object.keys(patch).join(',')}` },
                    )
                }
            />
        </>
    );
}

// ─── Panel ──────────────────────────────────────────────────────────────────────

interface Crumb {
    label: string;
    selection: Selection | null;
}

/** Above the settings of a locked selection (CRM-430), which can't be changed until it is unlocked. */
function LockNotice({ lock, onUnlock }: { lock: 'own' | 'inherited'; onUnlock: () => void }) {
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mx: 2, mt: 1.5, px: 1.25, py: 1, borderRadius: '8px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <LockOutlinedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-secondary)' }} />
            <Typography sx={{ flex: '1 1 160px', minWidth: 0, fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>
                {lock === 'own' ? "Locked: it can't be changed, moved or deleted until it is unlocked." : 'It sits in a locked section or Columns block. Unlock that to change it.'}
            </Typography>
            {lock === 'own' && (
                <Button size="small" variant="outlined" startIcon={<LockOpenOutlinedIcon sx={{ fontSize: 16 }} />} onClick={onUnlock} sx={secondaryButtonSx}>
                    Unlock
                </Button>
            )}
        </Box>
    );
}

export function StylingTab({ meta, onMetaChange, isNew, isCurrentDefault }: { meta: TemplateMeta; onMetaChange: (patch: Partial<TemplateMeta>) => void; isNew: boolean; isCurrentDefault: boolean }) {
    const { doc, selection, also, select } = useBuilder();
    const { readOnly } = useBuilderEnv();
    const actions = useSelectionActions();
    const lock = selection && !readOnly ? actions.lock : null;
    const several = selection !== null && also.length > 0;
    /** Id of the section / block whose name is being typed in the header. */
    const [renaming, setRenaming] = useState<string | null>(null);

    const crumbs: Crumb[] = [{ label: 'Document', selection: null }];
    let title = 'Document settings';
    /** The name an admin gave the selected section / block ('' when none); undefined for what can't be named. */
    let name: string | undefined;
    let icon: React.ReactNode = <DescriptionOutlinedIcon sx={{ fontSize: 20 }} />;
    if (selection && several) {
        title = `${also.length + 1} ${selection.kind}s`;
        crumbs.push({ label: title, selection });
        icon = <LayersOutlinedIcon sx={{ fontSize: 20 }} />;
    } else if (selection) {
        const sectionId = selection.kind === 'section' ? selection.id : selection.kind === 'column' ? findColumn(doc, selection.id)?.section.id : findBlock(doc, selection.id)?.section.id;
        const sec = sectionId ? findSection(doc, sectionId) : null;
        if (sec) crumbs.push({ label: `${BAND_LABELS[sec.band]} · ${sectionName(sec.section, sec.index)}`, selection: { kind: 'section', id: sec.section.id } });
        if (selection.kind === 'section') {
            title = sec?.section.name ?? 'Section';
            name = sec?.section.name ?? '';
            icon = <ViewWeekOutlinedIcon sx={{ fontSize: 20 }} />;
        }
        if (selection.kind === 'column' || selection.kind === 'block') {
            const col = selection.kind === 'column' ? findColumn(doc, selection.id) : findBlock(doc, selection.id);
            const columnCrumb = (at: ColumnLocation): Crumb => ({ label: `Column ${at.columnIndex + 1}`, selection: { kind: 'column', id: at.column.id } });
            // Each Columns block it is inside, after the column that block sits in.
            for (const around of col?.ancestors ?? []) {
                const at = findBlock(doc, around.id);
                if (at) crumbs.push(columnCrumb(at), { label: blockName(around), selection: { kind: 'block', id: around.id } });
            }
            if (col) crumbs.push(columnCrumb(col));
            if (selection.kind === 'column') {
                title = 'Column';
                icon = <CropPortraitOutlinedIcon sx={{ fontSize: 20 }} />;
            }
        }
        if (selection.kind === 'block') {
            const b = findBlock(doc, selection.id);
            if (b) {
                crumbs.push({ label: BLOCK_LABELS[b.block.type], selection });
                title = blockName(b.block);
                name = b.block.name ?? '';
                const Icon = BLOCK_ICONS[b.block.type];
                icon = <Icon sx={{ fontSize: 20 }} />;
            }
        }
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
            <Box sx={{ px: 2, py: 1, borderBottom: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                <Breadcrumbs separator="›" aria-label="Selection path" sx={{ '& .MuiBreadcrumbs-separator': { mx: 0.5, color: 'var(--mui-palette-text-muted)' } }}>
                    {crumbs.map((c, i) =>
                        i === crumbs.length - 1 ? (
                            <Typography key={i} sx={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--crm-text-blue-700)' }}>
                                {c.label}
                            </Typography>
                        ) : (
                            <Link key={i} component="button" type="button" underline="hover" onClick={() => select(c.selection)} sx={{ fontSize: '0.74rem', color: 'var(--crm-slate-600)' }}>
                                {c.label}
                            </Link>
                        ),
                    )}
                </Breadcrumbs>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 2, py: 1.5, borderBottom: '1px solid var(--mui-palette-border-main)' }}>
                <Box sx={{ width: 36, height: 36, borderRadius: '8px', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{icon}</Box>
                {selection && renaming === selection.id && name !== undefined ? (
                    <RenameInput selection={selection} name={name} placeholder={title} onDone={() => setRenaming(null)} fontSize="0.95rem" />
                ) : (
                    <Typography sx={{ fontSize: '1rem', fontWeight: 700, color: 'var(--crm-slate-900)', flex: 1, minWidth: 0 }} noWrap title={title}>
                        {title}
                    </Typography>
                )}
                {selection && selection.kind !== 'column' && !readOnly && lock !== 'inherited' && (
                    <Tooltip title={lock === 'own' ? 'Unlock' : "Lock: it can't be changed, moved or deleted until unlocked"} arrow>
                        <IconButton aria-label={lock === 'own' ? 'Unlock' : 'Lock'} size="small" onClick={actions.toggleLock}>
                            {lock === 'own' ? <LockOpenOutlinedIcon sx={{ fontSize: 18 }} /> : <LockOutlinedIcon sx={{ fontSize: 18 }} />}
                        </IconButton>
                    </Tooltip>
                )}
                {selection && name !== undefined && !readOnly && !lock && renaming !== selection.id && (
                    <Tooltip title="Rename: the name shows in Layers and in version comparisons, never in the PDF" arrow>
                        <IconButton aria-label="Rename" size="small" onClick={() => setRenaming(selection.id)}>
                            <EditOutlinedIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                    </Tooltip>
                )}
                {selection && (
                    <Tooltip title="Close (Esc)" arrow>
                        <IconButton aria-label="Close settings" size="small" onClick={() => select(null)}>
                            <CloseRoundedIcon />
                        </IconButton>
                    </Tooltip>
                )}
            </Box>
            {lock && <LockNotice lock={lock} onUnlock={actions.toggleLock} />}
            {!several && (selection?.kind === 'section' || selection?.kind === 'block') && <SyncedNotice kind={selection.kind} id={selection.id} />}
            {/* A locked selection's settings are shown but can't be used (the builder would refuse the change anyway). */}
            <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
                <Box inert={Boolean(lock)} sx={lock ? { opacity: 0.55 } : undefined}>
                    {!selection && <DocumentSettings meta={meta} onMetaChange={onMetaChange} isNew={isNew} isCurrentDefault={isCurrentDefault} />}
                    {several && <ManySettings />}
                    {!several && selection?.kind === 'section' && <SectionSettings key={selection.id} id={selection.id} />}
                    {!several && selection?.kind === 'column' && <ColumnSettings key={selection.id} id={selection.id} />}
                    {!several && selection?.kind === 'block' && <BlockStyling key={selection.id} id={selection.id} />}
                </Box>
            </Box>
        </Box>
    );
}

