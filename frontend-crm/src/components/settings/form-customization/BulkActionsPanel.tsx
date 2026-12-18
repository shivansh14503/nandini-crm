'use client';

import React, { useMemo } from 'react';
import { Alert, Box, Button, CircularProgress, Typography } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import RestartAltRoundedIcon from '@mui/icons-material/RestartAltRounded';
import { BULK_ACTIONS_SETTING, builtInBulkActions, orderedBulkActions, storedBulkActions, type BulkActionsSetting } from '@/config/bulkActions.config';
import { useBulkFields } from '@/hooks/queries/useMassActions';
import { moduleNavLabel, type CrmModuleKey, type FormConfigsPayload } from '@/types/formConfig.types';
import type { BulkFieldDto } from '@/types/massActions.types';
import { Badge, DragHandle, errorMessage, LabeledSwitch, panelHeaderSx, secondaryButtonSx, surfaceSx } from './builderUi';
import { useConfigDraftActions } from './useConfigDraft';
import { useDragReorder } from './useDragReorder';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

export interface BulkActionsPanelProps {
    module: CrmModuleKey;
    configs: FormConfigsPayload;
    canEdit: boolean;
    notify: (message: string, severity?: 'success' | 'error' | 'info' | 'warning') => void;
}

const DISABLED_REASON = 'Changing bulk actions needs the Customization admin area';

const rowSx = (index: number, on: boolean) => ({
    display: 'flex',
    alignItems: 'center',
    gap: 1.25,
    px: 2,
    py: 1,
    minWidth: 0,
    borderTop: index ? '1px solid var(--mui-palette-border-light)' : 'none',
    backgroundColor: on ? 'var(--mui-palette-background-paper)' : 'var(--mui-palette-background-subtle)',
});

/**
 * Form Builder › Bulk Actions (CRM-468): which actions the form's list offers in its "Bulk action" menu (switch each
 * on or off, drag a row by its grip to change the menu's order; mouse, touch and Alt + ↑ / ↓) and which fields its
 * Bulk update dialog (CRM-467) offers. Edits go into the page's draft (ModuleSetting `<form>/bulkActions`) and are
 * saved with "Save changes". A role still needs Bulk action on the module (Admin › Roles, CRM-490) and the action's own
 * right (Edit, Delete) to see it.
 */
export function BulkActionsPanel({ module, configs, canEdit, notify }: BulkActionsPanelProps) {
    const draft = useConfigDraftActions();
    const actions = useMemo(() => orderedBulkActions(module, configs), [module, configs]);
    const setting = useMemo(() => storedBulkActions(configs, module), [configs, module]);
    const hidden = useMemo(() => new Set(setting.hiddenFields), [setting.hiddenFields]);
    const offersUpdate = actions.some((a) => a.id === 'update');
    const fieldsQuery = useBulkFields(offersUpdate ? module : null);
    const fields = useMemo(() => fieldsQuery.data?.fields ?? [], [fieldsQuery.data]);
    const builtIn = builtInBulkActions(module);
    const isBuiltIn = hidden.size === 0 && actions.every((a, i) => a.id === builtIn.actions[i]?.id && a.shown);

    const save = (next: BulkActionsSetting, summary: string) => {
        try {
            draft.setModuleSetting(module, BULK_ACTIONS_SETTING, next, summary);
        } catch (err) {
            notify(errorMessage(err), 'error');
        }
    };
    const entries = () => actions.map(({ id, shown }) => ({ id, shown }));
    const toggleAction = (id: string, shown: boolean) => {
        const label = actions.find((a) => a.id === id)?.label ?? id;
        save({ actions: entries().map((e) => (e.id === id ? { ...e, shown } : e)), hiddenFields: [...hidden] }, `${label} ${shown ? 'shown in' : 'hidden from'} the Bulk action menu`);
    };
    const toggleField = (field: BulkFieldDto, offered: boolean) => {
        const next = new Set(hidden);
        if (offered) next.delete(field.key);
        else next.add(field.key);
        save({ actions: entries(), hiddenFields: [...next] }, `${field.label} ${offered ? 'offered in' : 'taken out of'} Bulk update`);
    };
    const { orderedItems, getRowDragProps } = useDragReorder({
        items: actions,
        canDrag: canEdit,
        onReorder: (orderedIds) => {
            const shownById = new Map(actions.map((a) => [a.id, a.shown]));
            save({ actions: orderedIds.map((id) => ({ id: id as BulkActionsSetting['actions'][number]['id'], shown: shownById.get(id as never) ?? true })), hiddenFields: [...hidden] }, 'Bulk action menu reordered');
        },
    });

    const sections = useMemo(() => {
        const out: { key: string; label: string; fields: BulkFieldDto[] }[] = [];
        for (const f of fields) {
            const section = out.find((s) => s.key === f.sectionKey);
            if (section) section.fields.push(f);
            else out.push({ key: f.sectionKey, label: f.sectionLabel, fields: [f] });
        }
        return out;
    }, [fields]);
    const offeredCount = fields.filter((f) => !hidden.has(f.key)).length;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, px: 0.5 }}>
                <InfoOutlinedIcon sx={{ fontSize: 18, mt: 0.15, color: 'var(--mui-palette-text-muted)' }} />
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                    The {moduleNavLabel(module).toLowerCase()} list&apos;s <strong>Bulk action</strong> menu works on the records ticked in the list.
                    Switch an action off to take it out of the menu for everyone. An action that is on still shows only to people whose role
                    has Bulk action on this module (Admin › Roles) and allows the action itself (Edit for Bulk update and Mark as Active /
                    Inactive, Delete for Delete Selected, the Automation admin area for Run workflow).
                </Typography>
            </Box>

            <Box sx={{ ...surfaceSx, overflow: 'hidden' }}>
                <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ ...sectionTitleCaseSx, fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Bulk action menu</Typography>
                        <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                            {actions.filter((a) => a.shown).length} of {actions.length} shown, top to bottom as in the menu.{canEdit && actions.length > 1 && ' Drag a row by its grip to move it.'}
                        </Typography>
                    </Box>
                    <Button
                        variant="outlined"
                        size="small"
                        startIcon={<RestartAltRoundedIcon sx={{ fontSize: 16 }} />}
                        onClick={() => save(builtIn, 'bulk actions reset to the built-in menu')}
                        disabled={!canEdit || isBuiltIn}
                        sx={{ ...secondaryButtonSx, flexShrink: 0, whiteSpace: 'nowrap', minHeight: 32 }}
                    >
                        Reset to built-in
                    </Button>
                </Box>
                <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                    {orderedItems.map((action, index) => (
                        <Box component="li" key={action.id} {...(canEdit ? getRowDragProps(action) : {})} sx={rowSx(index, action.shown)}>
                            {canEdit && <DragHandle title="Drag to reorder" />}
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                    <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: action.shown ? 'var(--crm-slate-900)' : 'var(--mui-palette-text-secondary)' }}>
                                        {action.label}
                                    </Typography>
                                    {!action.shown && <Badge tone="neutral">Hidden</Badge>}
                                </Box>
                                <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{action.description}</Typography>
                            </Box>
                            <LabeledSwitch
                                checked={action.shown}
                                onChange={(shown) => toggleAction(action.id, shown)}
                                disabled={!canEdit}
                                disabledReason={DISABLED_REASON}
                                label={`Show ${action.label} in the Bulk action menu`}
                            />
                        </Box>
                    ))}
                </Box>
            </Box>

            {offersUpdate && (
                <Box sx={{ ...surfaceSx, overflow: 'hidden' }}>
                    <Box sx={{ ...panelHeaderSx, minWidth: 0 }}>
                        <Typography sx={{ ...sectionTitleCaseSx, fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Bulk update fields</Typography>
                        <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                            {fieldsQuery.isSuccess ? `${offeredCount} of ${fields.length} offered, in the form's order. ` : ''}
                            Fields with side effects (such as Status, stages or follow-ups), record numbers and unique values are changed on the
                            record itself, so they are never listed.
                        </Typography>
                    </Box>
                    {fieldsQuery.isLoading ? (
                        <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}>
                            <CircularProgress size={22} />
                        </Box>
                    ) : fieldsQuery.isError ? (
                        <Alert severity="error" sx={{ m: 2 }}>
                            {errorMessage(fieldsQuery.error)}
                        </Alert>
                    ) : fields.length === 0 ? (
                        <Typography sx={{ px: 2, py: 2, fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>No field of this form can be changed in bulk.</Typography>
                    ) : (
                        sections.map((section) => (
                            <Box key={section.key}>
                                <Typography
                                    sx={{
                                        px: 2,
                                        py: 0.75,
                                        fontSize: '0.72rem',
                                        fontWeight: 700,
                                        letterSpacing: '0.03em',
                                        textTransform: 'uppercase',
                                        color: 'var(--crm-slate-600)',
                                        backgroundColor: 'var(--mui-palette-background-subtle)',
                                        borderTop: '1px solid var(--mui-palette-border-light)',
                                    }}
                                >
                                    {section.label}
                                </Typography>
                                <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                                    {section.fields.map((f, index) => {
                                        const offered = !hidden.has(f.key);
                                        return (
                                            <Box component="li" key={f.key} sx={rowSx(index, offered)}>
                                                <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                                    <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: offered ? 'var(--crm-slate-900)' : 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                                                        {f.label}
                                                    </Typography>
                                                    {f.isCustom && <Badge tone="neutral">Custom</Badge>}
                                                    {!offered && <Badge tone="neutral">Not offered</Badge>}
                                                </Box>
                                                <LabeledSwitch
                                                    checked={offered}
                                                    onChange={(on) => toggleField(f, on)}
                                                    disabled={!canEdit}
                                                    disabledReason={DISABLED_REASON}
                                                    label={`Offer ${f.label} in Bulk update`}
                                                />
                                            </Box>
                                        );
                                    })}
                                </Box>
                            </Box>
                        ))
                    )}
                </Box>
            )}
        </Box>
    );
}
