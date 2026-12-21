'use client';

import React, { useMemo } from 'react';
import { Box, Button, Typography } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import RestartAltRoundedIcon from '@mui/icons-material/RestartAltRounded';
import {
    builtInSubmodules,
    orderedSubmodules,
    submodulesSettingOf,
    type CrmEntityType,
    type SubmoduleSettingEntry,
} from '@/config/relatedModules.config';
import { moduleNavLabel, type CrmModuleKey, type FormConfigsPayload } from '@/types/formConfig.types';
import { Badge, DragHandle, errorMessage, LabeledSwitch, panelHeaderSx, secondaryButtonSx, surfaceSx } from './builderUi';
import { useConfigDraftActions } from './useConfigDraft';
import { useDragReorder } from './useDragReorder';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

export interface SubmodulesPanelProps {
    module: CrmModuleKey;
    /**
     * The detail view of `module` (only forms that have one get the Submodules tab), or on the Opportunities form the
     * sub-opportunity's ("Submodules of" Sub-opportunities, CRM-660).
     */
    entityType: CrmEntityType;
    configs: FormConfigsPayload;
    canEdit: boolean;
    notify: (message: string, severity?: 'success' | 'error' | 'info' | 'warning') => void;
}

/**
 * Form Builder › Submodules: which related submodules the form's detail view sidebar lists, and in what order
 * (drag a row by its grip to move it; mouse and touch, see useDragReorder).
 * A submodule switched on is always listed, with a 0 count and an empty table when the record has none; one switched
 * off is hidden. Edits go into the page's draft (ModuleSetting `<form>/submodules`) and are saved with "Save changes".
 */
export function SubmodulesPanel({ module, entityType, configs, canEdit, notify }: SubmodulesPanelProps) {
    const draft = useConfigDraftActions();
    const settingKey = submodulesSettingOf(entityType);
    const subOpportunity = entityType === 'sub-opportunity';
    // What the change summaries and the hint call the record whose sidebar this is.
    const viewName = subOpportunity ? 'sub-opportunity detail view' : 'detail view';
    const recordName = subOpportunity ? 'sub-opportunity' : moduleNavLabel(module).toLowerCase();
    const items = useMemo(() => orderedSubmodules(entityType, configs), [entityType, configs]);
    const shownCount = items.filter((i) => i.shown).length;
    const builtIn = useMemo(() => builtInSubmodules(entityType), [entityType]);
    const isBuiltIn = items.every((item, i) => item.id === builtIn[i]?.id && item.shown === builtIn[i]?.shown);

    const save = (next: SubmoduleSettingEntry[], summary: string) => {
        try {
            draft.setModuleSetting(module, settingKey, next, summary);
        } catch (err) {
            notify(errorMessage(err), 'error');
        }
    };
    const entries = () => items.map(({ id, shown }) => ({ id, shown }));
    const toggle = (id: string, shown: boolean) => {
        const next = entries().map((entry) => (entry.id === id ? { ...entry, shown } : entry));
        const label = items.find((item) => item.id === id)?.label ?? id;
        save(next, `${label} submodule ${shown ? 'shown' : 'hidden'} on the ${viewName}`);
    };
    const { orderedItems, getRowDragProps } = useDragReorder({
        items,
        canDrag: canEdit,
        onReorder: (orderedIds) => {
            const shownById = new Map(items.map((item) => [item.id, item.shown]));
            save(
                orderedIds.map((id) => ({ id, shown: shownById.get(id) ?? false })),
                `${viewName} submodules reordered`,
            );
        },
    });
    const reset = () =>
        save(builtIn, `${viewName} submodules reset to the built-in list`);

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, px: 0.5 }}>
                <InfoOutlinedIcon sx={{ fontSize: 18, mt: 0.15, color: 'var(--mui-palette-text-muted)' }} />
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                    The sidebar of a {recordName} record&apos;s detail view lists these submodules with a count of its
                    related records. Every submodule this form can show is listed here; the ones it didn&apos;t show before start off. A module is
                    never its own submodule, and Email History is offered only where the record has emails. A submodule that is on always
                    shows, with <strong>0</strong> and an empty table when the record has none. A submodule that is off is hidden. Users only
                    see the records their role can view.
                    {subOpportunity && (
                        <>
                            {' '}
                            A sub-opportunity lists its own organization, contact and products, and its opportunity&apos;s activities,
                            quotations, contracts and leads. It has no Changes or Email History.
                        </>
                    )}
                </Typography>
            </Box>

            <Box sx={{ ...surfaceSx, overflow: 'hidden' }}>
                <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ ...sectionTitleCaseSx, fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Detail view submodules</Typography>
                        <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                            {shownCount} of {items.length} shown, top to bottom as in the sidebar.{canEdit && ' Drag a row by its grip to move it.'}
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
                    {orderedItems.map((item, index) => (
                        <Box
                            component="li"
                            key={item.id}
                            {...(canEdit ? getRowDragProps(item) : {})}
                            sx={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 1.25,
                                px: 2,
                                py: 1,
                                minWidth: 0,
                                borderTop: index ? '1px solid var(--mui-palette-border-light)' : 'none',
                                backgroundColor: item.shown ? 'var(--mui-palette-background-paper)' : 'var(--mui-palette-background-subtle)',
                            }}
                        >
                            {canEdit && <DragHandle title="Drag to reorder" />}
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
                            <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                                <LabeledSwitch
                                    checked={item.shown}
                                    onChange={(shown) => toggle(item.id, shown)}
                                    disabled={!canEdit}
                                    disabledReason="Changing submodules needs the Customization admin area"
                                    label={`Show ${item.label} on the ${viewName}`}
                                />
                            </Box>
                        </Box>
                    ))}
                </Box>
            </Box>
        </Box>
    );
}
