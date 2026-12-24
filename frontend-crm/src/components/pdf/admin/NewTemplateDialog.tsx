'use client';

import React, { useMemo, useState } from 'react';
import {
    Box,
    Button,
    ButtonBase,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControl,
    InputLabel,
    MenuItem,
    Skeleton,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import { Select } from '@/components/common/Select';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { usePdfContext, usePdfStarters, usePdfTemplate } from '@/hooks/queries/usePdfTemplates';
import type { PdfDocument, RenderContext } from '@/lib/pdf-document';
import { PDF_MODULE_LABELS, PDF_MODULES, type NewTemplateSource, type PdfModule, type PdfTemplateListItem } from '@/types/pdfTemplate.types';
import { StatusChip } from './PdfTemplateChips';
import { TemplateThumbnail, ThumbnailFrame } from './TemplateThumbnail';

const BLANK = 'blank';
const sourceId = (source: NewTemplateSource): string => (source.kind === 'blank' ? BLANK : `${source.kind}:${source.kind === 'template' ? source.id : source.key}`);

/**
 * New template gallery (CRM-432): pick the module, then a starting point shown as a small picture of its first page
 * with sample data: Blank, a built-in (system) template, or a starter design. Double-click (or Continue) opens the
 * builder with a copy; nothing is saved until the admin saves.
 */
export function NewTemplateDialog({
    open,
    templates,
    onClose,
    onContinue,
}: {
    open: boolean;
    templates: PdfTemplateListItem[];
    onClose: () => void;
    onContinue: (module: PdfModule, source: NewTemplateSource) => void;
}) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const [module, setModule] = useState<PdfModule>('QUOTATION');
    const [selected, setSelected] = useState<NewTemplateSource>({ kind: 'blank' });
    // Picking another module forgets a choice that belonged to the old one.
    const changeModule = (next: PdfModule) => {
        setModule(next);
        setSelected({ kind: 'blank' });
    };

    return (
        <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth fullScreen={phone} slotProps={{ paper: { sx: { borderRadius: phone ? 0 : '12px' } } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>New PDF template</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
                <FormControl size="small" sx={{ ...inputSx, width: { xs: '100%', sm: 280 } }}>
                    <InputLabel id="new-template-module">Module</InputLabel>
                    <Select labelId="new-template-module" label="Module" value={module} onChange={(e) => changeModule(e.target.value as PdfModule)}>
                        {PDF_MODULES.map((m) => (
                            <MenuItem key={m} value={m}>
                                {PDF_MODULE_LABELS[m]}
                            </MenuItem>
                        ))}
                    </Select>
                </FormControl>
                <Gallery module={module} templates={templates} selected={selected} onSelect={setSelected} onOpen={(source) => onContinue(module, source)} />
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button variant="outlined" onClick={onClose} sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={() => onContinue(module, selected)} sx={primaryButtonSx}>
                    Continue
                </Button>
            </DialogActions>
        </Dialog>
    );
}

/** Mounted only while the dialog is open, so the sample data and designs load when they are needed. */
function Gallery({
    module,
    templates,
    selected,
    onSelect,
    onOpen,
}: {
    module: PdfModule;
    templates: PdfTemplateListItem[];
    selected: NewTemplateSource;
    onSelect: (source: NewTemplateSource) => void;
    onOpen: (source: NewTemplateSource) => void;
}) {
    const systemTemplates = useMemo(() => templates.filter((t) => t.isSystem && t.module === module), [templates, module]);
    const starters = usePdfStarters(module);
    const context = usePdfContext(module, undefined, 'standard').data;
    const card = (source: NewTemplateSource) => ({ source, selected: sourceId(source) === sourceId(selected), onSelect: () => onSelect(source), onOpen: () => onOpen(source) });

    return (
        <Box role="radiogroup" aria-label="Start from" sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 200px), 1fr))', gap: 1.5 }}>
            <GalleryCard {...card({ kind: 'blank' })} name="Blank" description={module === 'QUOTATION' || module === 'OPPORTUNITY' ? 'An empty page with a title and the line-items table.' : 'An empty page with a title.'} picture={<ThumbnailFrame><AddRoundedIcon sx={{ fontSize: 40 }} /></ThumbnailFrame>} />
            {systemTemplates.map((t) => (
                <SystemTemplateCard key={t.id} template={t} context={context} {...card({ kind: 'template', id: t.id })} />
            ))}
            {starters.data?.map((s) => (
                <GalleryCard key={s.key} {...card({ kind: 'starter', key: s.key })} name={s.name} description={s.description} tag="Starter" picture={<TemplateThumbnail document={s.document} context={context} />} />
            ))}
            {starters.isLoading && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} variant="rectangular" height={300} sx={{ borderRadius: '10px' }} />)}
            {starters.isError && (
                <Typography role="alert" sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-error-main)', alignSelf: 'center' }}>
                    {errorMessage(starters.error, 'The starter designs could not be loaded.')}
                </Typography>
            )}
        </Box>
    );
}

/** A built-in template's card: its saved design loads on its own. */
function SystemTemplateCard({ template, context, ...rest }: { template: PdfTemplateListItem; context: RenderContext | undefined } & CardChoice) {
    const detail = usePdfTemplate(template.id);
    const doc: PdfDocument | undefined = detail.data?.document;
    return <GalleryCard {...rest} name={template.name} description={template.description} tag="Built-in" picture={<TemplateThumbnail document={doc} context={context} />} />;
}

interface CardChoice {
    source: NewTemplateSource;
    selected: boolean;
    onSelect: () => void;
    onOpen: () => void;
}

function GalleryCard({ selected, onSelect, onOpen, name, description, tag, picture }: CardChoice & { name: string; description: string; tag?: string; picture: React.ReactNode }) {
    return (
        <ButtonBase
            role="radio"
            aria-checked={selected}
            aria-label={name}
            onClick={onSelect}
            onDoubleClick={onOpen}
            focusRipple
            sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'stretch',
                textAlign: 'left',
                borderRadius: '10px',
                overflow: 'hidden',
                border: '1px solid',
                borderColor: selected ? 'var(--crm-text-blue-600)' : 'var(--mui-palette-border-main)',
                boxShadow: selected ? '0 0 0 2px rgb(var(--crm-accent-rgb) / 0.28)' : 'none',
                backgroundColor: selected ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-paper)',
                transition: 'all 0.15s ease',
                '&:hover': { borderColor: selected ? 'var(--crm-text-blue-600)' : 'var(--crm-blue-300)' },
            }}
        >
            <Box sx={{ display: 'flex', justifyContent: 'center', p: 1.5, backgroundColor: 'var(--mui-palette-background-subtle)', borderBottom: '1px solid var(--mui-palette-border-main)' }}>{picture}</Box>
            <Box sx={{ p: 1.25, minWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: selected ? 'var(--crm-text-blue-900)' : 'var(--crm-slate-900)' }}>{name}</Typography>
                    {tag && <StatusChip tone={tag === 'Starter' ? 'custom' : 'system'}>{tag}</StatusChip>}
                </Box>
                <Typography sx={{ mt: 0.5, fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{description}</Typography>
            </Box>
        </ButtonBase>
    );
}
