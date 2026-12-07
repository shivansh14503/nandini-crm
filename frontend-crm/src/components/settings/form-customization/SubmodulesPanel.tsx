'use client';

import React, { useMemo } from 'react';
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import KeyboardArrowUpRoundedIcon from '@mui/icons-material/KeyboardArrowUpRounded';
import KeyboardArrowDownRoundedIcon from '@mui/icons-material/KeyboardArrowDownRounded';
import RestartAltRoundedIcon from '@mui/icons-material/RestartAltRounded';
import {
    builtInSubmodules,
    orderedSubmodules,
    SUBMODULES_SETTING,
    type CrmEntityType,
    type SubmoduleSettingEntry,
} from '@/config/relatedModules.config';
import { moduleNavLabel, type CrmModuleKey, type FormConfigsPayload } from '@/types/formConfig.types';
import { Badge, errorMessage, LabeledSwitch, panelHeaderSx, secondaryButtonSx, surfaceSx } from './builderUi';
import { useConfigDraftActions } from './useConfigDraft';

export interface SubmodulesPanelProps {
    module: CrmModuleKey;
    /** The detail view of `module` (only forms that have one get the Submodules tab). */
    entityType: CrmEntityType;
    configs: FormConfigsPayload;
    canEdit: boolean;
    notify: (message: string, severity?: 'success' | 'error' | 'info' | 'warning') => void;
}

const moveButtonSx = {
    width: 32,
    height: 32,
    border: '1px solid var(--mui-palette-border-main)',
    borderRadius: '8px',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': {
        borderColor: 'var(--crm-blue-300)',
        backgroundColor: 'var(--mui-palette-primary-soft)',
        color: 'var(--crm-text-blue-700)',
    },
} as const;

/**
 * Form Builder › Submodules: which related submodules the form's detail view sidebar lists, and in what order.
 * A submodule switched on is always listed, with a 0 count and an empty table when the record has none; one switched
 * off is hidden. Edits go into the page's draft (ModuleSetting `<form>/submodules`) and are saved with "Save Changes".
 */
export function SubmodulesPanel({ module, entityType, configs, canEdit, notify }: SubmodulesPanelProps) {
    const draft = useConfigDraftActions();
    const items = useMemo(() => orderedSubmodules(entityType, configs), [entityType, configs]);
    const shownCount = items.filter((i) => i.shown).length;
    const builtIn = useMemo(() => builtInSubmodules(entityType), [entityType]);
    const isBuiltIn = items.every((item, i) => item.id === builtIn[i]?.id && item.shown === builtIn[i]?.shown);

    const save = (next: SubmoduleSettingEntry[], summary: string) => {
        try {
            draft.setModuleSetting(module, SUBMODULES_SETTING, next, summary);
        } catch (err) {
            notify(errorMessage(err), 'error');
        }
    };
    const entries = () => items.map(({ id, shown }) => ({ id, shown }));
    const toggle = (index: number, shown: boolean) => {
        const next = entries();
        next[index] = { ...next[index], shown };
        save(next, `${items[index].label} submodule ${shown ? 'shown' : 'hidden'} on the detail view`);
    };
    const move = (index: number, by: -1 | 1) => {
        const next = entries();
        const [entry] = next.splice(index, 1);
        next.splice(index + by, 0, entry);
        save(next, `${items[index].label} submodule moved ${by < 0 ? 'up' : 'down'}`);
    };
    const reset = () =>
        save(builtIn, 'detail view submodules reset to the built-in list');

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, px: 0.5 }}>
                <InfoOutlinedIcon sx={{ fontSize: 18, mt: 0.15, color: 'var(--mui-palette-text-muted)' }} />
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                    The sidebar of a {moduleNavLabel(module).toLowerCase()} record&apos;s detail view lists these submodules with a count of its
                    related records. Every submodule of the CRM is listed here; the ones this form didn&apos;t show before start off. A submodule
                    that is on always shows, with <strong>0</strong> and an empty table when the record has none. A submodule that is off is
                    hidden. Users only see the records their role can view.
                </Typography>
            </Box>

            <Box sx={{ ...surfaceSx, overflow: 'hidden' }}>
                <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Detail view submodules</Typography>
                        <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                            {shownCount} of {items.length} shown, top to bottom as in the sidebar.
                        </Typography>
                    </Box>
                    <Button
                        variant="outlined"
                        size="small"
                        startIcon={<RestartAltRoundedIcon sx={{ fontSize: 16 }} />}
                        onClick={reset}
                        disabled={!canEdit || isBuiltIn}
                        sx={{ ...secondaryButtonSx, flexShrink: 0, whiteSpace: 'nowrap', minHeight: 32 }}
                    >
                        Reset to built-in
                    </Button>
                </Box>

                <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                    {items.map((item, index) => (
                        <Box
                            component="li"
                            key={item.id}
                            sx={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 1.25,
                                px: 2,
                                py: 1,
                                minWidth: 0,
                                borderTop: index ? '1px solid var(--mui-palette-border-light)' : 'none',
                                backgroundColor: item.shown ? 'transparent' : 'var(--mui-palette-background-subtle)',
                            }}
                        >
                            <Box
                                sx={{
                                    width: 32,
                                    height: 32,
                                    flexShrink: 0,
                                    borderRadius: '8px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: item.shown ? 'var(--crm-text-blue-600)' : 'var(--mui-palette-text-muted)',
                                    backgroundColor: item.shown ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-hover)',
                                    border: `1px solid ${item.shown ? 'var(--mui-palette-primary-softBorder)' : 'var(--mui-palette-border-main)'}`,
                                    '& svg': { fontSize: 18 },
                                }}
                            >
                                {item.icon}
                            </Box>
                            <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                <Typography
                                    sx={{
                                        fontSize: '0.84rem',
                                        fontWeight: 600,
                                        color: item.shown ? 'var(--crm-slate-900)' : 'var(--mui-palette-text-secondary)',
                                        overflowWrap: 'anywhere',
                                    }}
                                >
                                    {item.label}
                                </Typography>
                                {!item.shown && <Badge tone="neutral">Hidden</Badge>}
                            </Box>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
                                <Tooltip title="Move up" arrow>
                                    <span>
                                        <IconButton
                                            size="small"
                                            aria-label={`Move ${item.label} up`}
                                            disabled={!canEdit || index === 0}
                                            onClick={() => move(index, -1)}
                                            sx={moveButtonSx}
                                        >
                                            <KeyboardArrowUpRoundedIcon sx={{ fontSize: 18 }} />
                                        </IconButton>
                                    </span>
                                </Tooltip>
                                <Tooltip title="Move down" arrow>
                                    <span>
                                        <IconButton
                                            size="small"
                                            aria-label={`Move ${item.label} down`}
                                            disabled={!canEdit || index === items.length - 1}
                                            onClick={() => move(index, 1)}
                                            sx={moveButtonSx}
                                        >
                                            <KeyboardArrowDownRoundedIcon sx={{ fontSize: 18 }} />
                                        </IconButton>
                                    </span>
                                </Tooltip>
                                <LabeledSwitch
                                    checked={item.shown}
                                    onChange={(shown) => toggle(index, shown)}
                                    disabled={!canEdit}
                                    disabledReason="Changing submodules needs the Customization admin area"
                                    label={`Show ${item.label} on the detail view`}
                                />
                            </Box>
                        </Box>
                    ))}
                </Box>
            </Box>
        </Box>
    );
}
