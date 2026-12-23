'use client';

import { useEffect, useRef, type Ref } from 'react';
import AddIcon from '@mui/icons-material/Add';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import { Box, Button, useMediaQuery, useTheme } from '@mui/material';
import { SaveActions, saveActionButtonSx } from '@/components/common/SaveActions';
import { secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { MAX_WIDGETS, type DashboardDto } from '@/types/dashboard.types';
import { PILL_HEIGHT, pillSx } from '../../filters/pill';
import { dash, ellipsis, focusRing, tint, tnum, type } from '../../kit/dash';
import { plural } from '../../kit/numbers';
import { BAR_TOP } from './grid';

export interface ArrangeBarProps {
    dashboard: DashboardDto;
    /** How many dashlets it holds now. */
    count: number;
    dirty: boolean;
    saving: boolean;
    onSave: () => void;
    onCancel: () => void;
    onReset: () => void;
    /** The library is open. */
    adding: boolean;
    onAdd: () => void;
    /** Where the focus goes back to when the library closes. */
    addButton: Ref<HTMLButtonElement>;
}


/**
 * The bar over a dashboard that is being arranged, in place of the page's header and just as tall, so that nothing under
 * it moves. It stays in view, right under the CRM's own bar.
 */
export function ArrangeBar({ dashboard, count, dirty, saving, onSave, onCancel, onReset, adding, onAdd, addButton }: ArrangeBarProps) {
    const compact = useMediaQuery(useTheme().breakpoints.down('md'));
    const bar = useRef<HTMLDivElement>(null);
    // The menu that started it left with the header: the keyboard goes on from here.
    useEffect(() => {
        // The grip of the dashlet whose Move was picked keeps it.
        if (!document.activeElement?.matches('[data-grip]')) bar.current?.focus({ preventScroll: true });
    }, []);

    const reset = dashboard.scope === 'role' ? 'Back to your role’s default' : 'Back to the default';
    // Somebody's own version can come to hold more than fit: the ones locked later are added to it.
    const over = count - MAX_WIDGETS;
    const whose = !dashboard.canEdit ? { label: 'Your version', tip: 'Your version\nOnly you see this arrangement' } : dashboard.scope === 'role' ? { label: 'For its roles', tip: 'For its roles\nEveryone in them sees this, except in a version of their own' } : null;
    return (
        <Box
            ref={bar}
            role="region"
            aria-label={`Arranging ${dashboard.name}`}
            tabIndex={-1}
            sx={{
                position: 'sticky',
                top: BAR_TOP,
                zIndex: 1199,
                display: 'flex',
                flexWrap: { xs: 'wrap', sm: 'nowrap' },
                alignItems: 'center',
                gap: '8px',
                minWidth: 0,
                outline: 'none',
                // Cards that scroll under it fade into the page.
                '&::before': { content: '""', position: 'absolute', zIndex: -1, inset: '-12px -8px -10px', background: `linear-gradient(${dash.page} 84%, transparent)`, pointerEvents: 'none' },
                // As tall as the controls of the header it stands in for.
                '& .MuiButton-root': { minHeight: PILL_HEIGHT, '@media (pointer: coarse)': { minHeight: 40 } },
            }}
        >
            <Box sx={{ flex: { xs: '1 1 100%', sm: '1 1 0' }, minWidth: 0, minHeight: PILL_HEIGHT, display: 'flex', alignItems: 'center', gap: '10px', '@media (pointer: coarse)': { minHeight: 40 } }}>
                <Box component="span" data-tip={dashboard.name} sx={{ ...type.title, ...ellipsis }}>
                    {dashboard.name}
                </Box>
                <Box
                    component="span"
                    data-tip={over > 0 ? `${count} dashlets\nA dashboard holds ${MAX_WIDGETS} at most` : `${plural(count, 'dashlet')}\n${MAX_WIDGETS} fit on a dashboard`}
                    sx={{ ...type.label, ...tnum, whiteSpace: 'nowrap', color: over > 0 ? dash.warnText : dash.muted, fontWeight: over > 0 ? 600 : 400 }}
                >
                    {count} of {MAX_WIDGETS}
                </Box>
                {whose && (
                    <Box component="span" data-tip={whose.tip} sx={{ ...type.small, whiteSpace: 'nowrap', color: dash.accentText, fontWeight: 600, px: '8px', py: '3px', borderRadius: '7px', backgroundColor: tint(dash.accent, 11) }}>
                        {whose.label}
                    </Box>
                )}
                {compact && dashboard.personalized && (
                    <Box
                        component="button"
                        type="button"
                        onClick={onReset}
                        disabled={saving}
                        aria-label={`Reset: ${reset.toLowerCase()}`}
                        data-tip={`Reset\n${reset}`}
                        sx={{ appearance: 'none', font: 'inherit', cursor: 'pointer', ...pillSx, width: PILL_HEIGHT, p: 0, ml: 'auto', display: 'inline-grid', placeItems: 'center', flexShrink: 0, color: dash.ink2, '@media (pointer: coarse)': { width: 40, height: 40 }, ...focusRing }}
                    >
                        <RestartAltIcon sx={{ fontSize: 18 }} />
                    </Box>
                )}
            </Box>
            <SaveActions
                onSave={onSave}
                onCancel={onCancel}
                saving={saving}
                saveLabel={compact ? 'Save' : undefined}
                saveDisabled={!dirty}
                saveDisabledReason={over > 0 ? `A dashboard holds ${MAX_WIDGETS} dashlets at most: remove ${over}.` : null}
                reset={!compact && dashboard.personalized ? { onClick: onReset, label: 'Reset', tooltip: reset } : undefined}
                extra={
                    <Button
                        ref={addButton}
                        variant="outlined"
                        onClick={onAdd}
                        disabled={saving}
                        startIcon={<AddIcon sx={{ fontSize: 18 }} />}
                        aria-haspopup="dialog"
                        aria-expanded={adding}
                        sx={{ ...secondaryButtonSx, ...saveActionButtonSx, ...(adding ? { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' } : {}) }}
                    >
                        Add dashlet
                    </Button>
                }
                sx={{ flexShrink: 0, flexWrap: 'nowrap' }}
            />
        </Box>
    );
}
