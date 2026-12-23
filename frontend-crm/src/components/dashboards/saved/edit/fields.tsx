'use client';

import { useId, useState, type ReactNode } from 'react';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { Box } from '@mui/material';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { dash, HOVER, plainButton, srOnly, stillSx, tint, type } from '../../kit/dash';
import { Label } from '../dialogs/DetailsFields';

/** What the editor of a dashlet is put together from: named parts, fields and pictures to pick from. */

/** A part of the editor, a hairline above it. One field alone needs no name over its own. */
export const Section = ({ title, children }: { title?: string; children: ReactNode }) => (
    <Box component="section" aria-label={title} sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '14px', pt: '16px', borderTop: `1px solid ${dash.line}` }}>
        {title && (
            <Box component="h3" sx={{ m: 0, ...type.small, fontWeight: 600, ...sectionTitleCaseSx }}>
                {title}
            </Box>
        )}
        {children}
    </Box>
);

/** One thing to set. `id`: of the control its name belongs to; without one the control says its name itself. */
export const Field = ({ label, id, tip, children }: { label: string; id?: string; tip?: string; children: ReactNode }) => (
    <Box sx={{ minWidth: 0 }}>
        <Label htmlFor={id} tip={tip}>
            {label}
        </Label>
        {children}
    </Box>
);

/** Something that is rarely wanted, folded away under its name. */
export function Fold({ label, children }: { label: string; children: ReactNode }) {
    const id = useId();
    const [open, setOpen] = useState(false);
    return (
        <Box sx={{ minWidth: 0 }}>
            <Box
                component="button"
                type="button"
                aria-expanded={open}
                aria-controls={id}
                onClick={() => setOpen(!open)}
                sx={{ ...plainButton, display: 'flex', alignItems: 'center', gap: '4px', minHeight: 34, ml: '-6px', pr: '10px', borderRadius: '8px', ...type.label, fontWeight: 600, color: dash.ink2, transition: `color ${HOVER}, background-color ${HOVER}`, '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: tint(dash.accent, 7) }, '@media (pointer: coarse)': { minHeight: 40 }, ...stillSx }}
            >
                <ExpandMoreIcon aria-hidden sx={{ fontSize: 20, transform: open ? 'none' : 'rotate(-90deg)', transition: `transform ${HOVER}`, ...stillSx }} />
                {label}
            </Box>
            <Box id={id} hidden={!open} sx={{ pt: '10px' }}>
                {open && children}
            </Box>
        </Box>
    );
}

/** A few quiet words, or a button, under a field. */
export const linkSx = { ...plainButton, ...type.label, fontWeight: 600, color: dash.accentText, borderRadius: '6px', '&:hover': { textDecoration: 'underline' } } as const;

export interface PicturesProps<K extends string> {
    label: string;
    tip?: string;
    items: readonly { value: K; label: string; picture: ReactNode }[];
    value: K;
    onChange: (value: K) => void;
}

/** One of a few, each with a picture of what it looks like. */
export function Pictures<K extends string>({ label, tip, items, value, onChange }: PicturesProps<K>) {
    const id = useId();
    return (
        <Field label={label} tip={tip}>
            <Box role="radiogroup" aria-label={label} sx={{ display: 'grid', gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`, gap: '8px' }}>
                {items.map((item) => {
                    const on = item.value === value;
                    return (
                        <Box
                            key={item.value}
                            component="label"
                            sx={{
                                position: 'relative',
                                display: 'grid',
                                justifyItems: 'center',
                                alignContent: 'center',
                                gap: '6px',
                                minHeight: 64,
                                px: '4px',
                                borderRadius: '10px',
                                border: `1px solid ${on ? dash.accent : dash.line}`,
                                backgroundColor: on ? tint(dash.accent, 8) : 'transparent',
                                color: on ? dash.accentText : dash.muted,
                                cursor: 'pointer',
                                transition: `border-color ${HOVER}, background-color ${HOVER}`,
                                ...(on ? {} : { '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)' } }),
                                '&:has(:focus-visible)': { boxShadow: `0 0 0 2px ${dash.card}, 0 0 0 4px ${tint(dash.accent, 70)}` },
                                ...stillSx,
                            }}
                        >
                            <Box component="input" type="radio" name={id} value={item.value} checked={on} onChange={() => onChange(item.value)} sx={srOnly} />
                            {item.picture}
                            <Box component="span" sx={{ ...type.small, fontWeight: 600, textAlign: 'center', color: on ? dash.accentText : dash.ink2 }}>
                                {item.label}
                            </Box>
                        </Box>
                    );
                })}
            </Box>
        </Field>
    );
}
