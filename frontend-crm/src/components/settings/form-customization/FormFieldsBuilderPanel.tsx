'use client';

import { activeFieldChecks } from '@/lib/field-checks/fieldChecks';
import React, { useCallback, useMemo, useState } from 'react';
import { useResetTab } from '@/hooks/useResetTab';
import {
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    MenuItem,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import { Select } from '@/components/common/Select';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import ViewQuiltOutlinedIcon from '@mui/icons-material/ViewQuiltOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import { SectionLabel } from '@/components/forms/SectionLabel';
import { useConfigDraftActions, useHasUnsavedChanges } from './useConfigDraft';
import {
    CRM_MODULE_LABELS,
    FIELD_TYPE_LABELS,
    tabKeyFromLabel,
    type ConfigFieldSize,
    type ConfiguredSection,
    type CrmModuleKey,
    type FormConfigsPayload,
    type FormFieldDefinitionDto,
    type UpdateFieldPayload,
} from '@/types/formConfig.types';
import { groupSections, moduleFields } from '@/utils/formConfig';
import {
    Badge,
    ConfirmDeleteDialog,
    EmptyState,
    LabeledSwitch,
    PillTabs,
    DragHandle,
    dangerColor,
    errorMessage,
    inputSx,
    panelHeaderSx,
    primaryButtonSx,
    secondaryButtonSx,
    surfaceSx,
} from './builderUi';
import { FieldEditorModal } from './FieldEditorModal';
import { useDragReorder, type GroupDragProps, type RowDragProps } from './useDragReorder';
import { categoryAfterFieldRemoval, isTempId, sharedFieldPlacements } from './configDraft';
import { convertFieldUnavailableReason, hasOwnConvertSettings, isLockedOnConvert } from '@/utils/convertLeadFields';
import RestartAltRoundedIcon from '@mui/icons-material/RestartAltRounded';
import type { ConvertModule } from '@/validations/convertLead.schema';
import ShareOutlinedIcon from '@mui/icons-material/ShareOutlined';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import { getModuleColor } from '@/theme/moduleColors';
import { describePlace, fieldPlaces, type FieldPlace } from './fieldPlaces';

const CONVERT_MODULE_KEYS: readonly string[] = ['contacts', 'organizations', 'opportunities'];
const isConvertModule = (module: string): module is ConvertModule => CONVERT_MODULE_KEYS.includes(module);

/**
 * Convert Lead's own show / hide switch for a field (Form Builder › Convert Lead), separate from the field's form
 * visibility. Off, with the reason, for fields Convert Lead can't show or must keep.
 */
function ConvertSwitch({
    field,
    module,
    disabled,
    onPatch,
}: {
    field: FormFieldDefinitionDto;
    module: ConvertModule;
    disabled: boolean;
    onPatch: (body: UpdateFieldPayload) => Promise<void>;
}) {
    const unavailable = convertFieldUnavailableReason(module, field);
    const locked = isLockedOnConvert(module, field);
    const reason = unavailable ?? (locked ? 'Core field: always on Convert Lead' : isTempId(field.id) ? 'Save the new field first' : undefined);
    return (
        <LabeledSwitch
            label={`${field.label} shown on Convert Lead`}
            checked={!unavailable && (locked || field.isVisibleInConvert)}
            disabled={disabled || Boolean(reason)}
            disabledReason={reason}
            onChange={(isVisibleInConvert) => void onPatch({ isVisibleInConvert })}
        />
    );
}

const SIZE_NAME = (size: ConfigFieldSize | null | undefined) => (size ? size.toUpperCase() : 'Auto');

/**
 * Marks a Convert Lead row whose width or "required" is Convert Lead's own (it no longer follows the record's form),
 * with a button that makes it follow the form again.
 */
function OwnConvertSettings({ field, disabled, onReset }: { field: FormFieldDefinitionDto; disabled: boolean; onReset: () => void }) {
    const own = [
        field.convertFieldSize != null && `width ${SIZE_NAME(field.convertFieldSize === 'auto' ? null : field.convertFieldSize)}`,
        field.convertIsRequired != null && (field.convertIsRequired ? 'required' : 'optional'),
    ].filter(Boolean);
    return (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}>
            <Badge tone="custom" title={`Convert Lead only: ${own.join(', ')}. The form itself is unchanged.`}>
                Convert only
            </Badge>
            <Tooltip title="Use the form's width and required again" arrow>
                <span>
                    <IconButton
                        size="small"
                        aria-label={`Use the form's settings for ${field.label}`}
                        disabled={disabled}
                        onClick={onReset}
                        sx={{
                            p: 0.25,
                            color: 'var(--mui-palette-text-muted)',
                            transition: 'all 0.15s ease',
                            '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' },
                        }}
                    >
                        <RestartAltRoundedIcon sx={{ fontSize: 15 }} />
                    </IconButton>
                </span>
            </Tooltip>
        </Box>
    );
}

export interface FormFieldsBuilderPanelProps {
    module: CrmModuleKey;
    configs: FormConfigsPayload;
    canEdit: boolean;
    notify: (message: string, severity?: 'success' | 'error' | 'info' | 'warning') => void;
    /** Form tabs of the module with unsaved changes (orange dot on their pill). */
    unsavedTabs?: Set<string>;
}

const SIZES: (ConfigFieldSize | '')[] = ['', 'xs', 'sm', 'md', 'lg', 'full'];
/** Field, type, width, then the Required / Form / Drawer / New tab switches and the row's actions. */
export const GRID_COLUMNS = '28px minmax(180px, 1.6fr) 120px 112px 70px 70px 70px 70px 104px';
/** Convert Lead's rows: no Drawer column (it has no drawer of its own) and no edit / delete actions. */
export const CONVERT_GRID_COLUMNS = '28px minmax(180px, 1.6fr) 120px 112px 70px 70px';

/** Every field of a module grouped by tab and section, with inline toggles and the field editor. */
export function FormFieldsBuilderPanel({ module, configs, canEdit, notify, unsavedTabs }: FormFieldsBuilderPanelProps) {
    const tabs = useMemo(() => configs.moduleTabs[module] ?? [], [configs, module]);
    const [selectedTab, setTabKey] = useResetTab(tabs[0]?.key ?? 'overview');
    // Falls back to the first tab when the module changes.
    const tabKey = tabs.some((t) => t.key === selectedTab) ? selectedTab : (tabs[0]?.key ?? 'overview');
    const [editor, setEditor] = useState<{ open: boolean; field?: FormFieldDefinitionDto; sectionKey?: string }>({ open: false });
    const [deleteTarget, setDeleteTarget] = useState<FormFieldDefinitionDto | null>(null);
    /** The field being deleted is the only form of its shared field: deleting it deletes the shared field. */
    const lastSharedCopy = Boolean(deleteTarget?.sharedFieldId && !deleteTarget.isSystem && sharedFieldPlacements(configs, deleteTarget.sharedFieldId).length <= 1);
    /** A copy of a shared field made in the Form Builder: deleting it takes it off this form only. */
    const sharedCopy = Boolean(deleteTarget?.sharedFieldId && !deleteTarget.isSystem && !lastSharedCopy);
    const [newTabOpen, setNewTabOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const draft = useConfigDraftActions();

    const allFields = useMemo(() => moduleFields(configs, module), [configs, module]);
    const sections = useMemo(
        () => groupSections(allFields.filter((f) => f.isActive), tabKey),
        [allFields, tabKey],
    );
    const activeTab = tabs.find((t) => t.key === tabKey);
    const tabIsEmpty = !allFields.some((f) => f.tabKey === tabKey);

    /** Stages a change in the draft (saved with "Save changes"). */
    const run = async (action: () => unknown) => {
        setBusy(true);
        try {
            await action();
        } catch (err) {
            notify(errorMessage(err), 'error');
        } finally {
            setBusy(false);
        }
    };

    const patch = (field: FormFieldDefinitionDto, body: UpdateFieldPayload) => run(() => draft.updateField(field.id, body));

    // ── Drag and drop across the sections of the tab ──
    /** Every row shown on the tab, section by section (in display order). */
    const tabRows = useMemo(() => sections.flatMap((s) => s.fields), [sections]);
    const sectionKeys = useMemo(() => sections.map((s) => s.sectionKey), [sections]);
    const sectionOfField = useCallback((f: FormFieldDefinitionDto) => f.sectionKey, []);

    /**
     * Applies a drop: a field dropped into another section moves there, and the tab's rows keep the module-order slots they occupy, filled in the new order, so other tabs
     * stay where they are.
     */
    const applyTabReorder = (orderedIds: string[], sectionById: Record<string, string>) => {
        const shown = new Set(orderedIds);
        let next = 0;
        const ids = allFields.map((f) => (shown.has(f.id) ? orderedIds[next++] : f.id));
        try {
            for (const field of tabRows) {
                const target = sectionById[field.id];
                if (!target || target === field.sectionKey) continue;
                const section = sections.find((s) => s.sectionKey === target);
                draft.updateField(field.id, { sectionKey: target, sectionLabel: section?.sectionLabel ?? field.sectionLabel });
            }
            draft.reorderFields(module, ids);
        } catch (err) {
            notify(errorMessage(err), 'error');
        }
    };

    const { getRowDragProps, getGroupProps, getRowDragSx } = useDragReorder({
        items: tabRows,
        canDrag: canEdit && !busy,
        groups: sectionKeys,
        groupOf: sectionOfField,
        onReorder: applyTabReorder,
    });

    // ── Drag and drop of whole sections within the tab ──
    // Section order is the order of each section's first field, so a section drop regroups the tab's fields.
    const sectionDragItems = useMemo(() => sections.map((s) => ({ ...s, id: s.sectionKey })), [sections]);
    const sectionDrag = useDragReorder({
        items: sectionDragItems,
        canDrag: canEdit && !busy && sections.length > 1,
        onReorder: (orderedSectionKeys) => {
            try {
                draft.reorderFields(module, reorderTabSections(allFields, tabKey, orderedSectionKeys));
            } catch (err) {
                notify(errorMessage(err), 'error');
            }
        },
    });

    // ── Deleting sections and tabs ──
    const [sectionDeleteTarget, setSectionDeleteTarget] = useState<{ sectionKey: string; sectionLabel: string; fields: FormFieldDefinitionDto[] } | null>(null);
    const [tabDeleteTarget, setTabDeleteTarget] = useState<string | null>(null);
    /** Every field of a section of this tab, archived ones included (what deleting it removes). */
    const sectionFields = (sectionKey: string) => allFields.filter((f) => f.tabKey === tabKey && f.sectionKey === sectionKey);
    const tabFields = (key: string) => allFields.filter((f) => f.tabKey === key);
    const tabDeleteDisabledReason = (key: string): string | null => {
        if (tabs.length <= 1) return 'Cannot delete tab: the form needs at least one tab';
        const locked = tabFields(key).filter((f) => f.isCoreLocked);
        return locked.length > 0 ? `Cannot delete tab: contains core-locked field(s): ${locked.map((f) => f.label).join(', ')}` : null;
    };
    const tabToDelete = tabs.find((t) => t.key === tabDeleteTarget);
    const tabToDeleteFieldCount = tabToDelete ? tabFields(tabToDelete.key).length : 0;

    const tabItems = tabs.map((t) => ({
        key: t.key,
        label: t.label,
        count: allFields.filter((f) => f.tabKey === t.key && f.isActive).length,
        hasUnsaved: unsavedTabs?.has(t.key) ?? false,
        unsavedTooltip: 'Unsaved changes on this tab',
    }));

    return (
        <Box sx={{ ...surfaceSx, overflow: 'hidden' }}>
            <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, flexWrap: 'wrap' }}>
                    <PillTabs
                        items={tabItems}
                        value={tabKey}
                        onChange={setTabKey}
                        onDeleteTab={canEdit && !busy ? setTabDeleteTarget : undefined}
                        getDeleteTabDisabledReason={tabDeleteDisabledReason}
                    />
                    {canEdit && (
                        <Button
                            size="small"
                            startIcon={<AddRoundedIcon sx={{ fontSize: 16 }} />}
                            onClick={() => setNewTabOpen(true)}
                            disabled={busy}
                            sx={{
                                textTransform: 'none',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                borderRadius: '8px',
                                px: 1.25,
                                py: 0.55,
                                color: 'var(--crm-text-blue-600)',
                                border: '1px dashed var(--crm-blue-300)',
                                backgroundColor: 'var(--mui-palette-background-paper)',
                                whiteSpace: 'nowrap',
                                '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)', borderColor: 'var(--mui-palette-primary-main)' },
                            }}
                        >
                            New Tab
                        </Button>
                    )}
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    {canEdit && (
                        <Button variant="contained" size="small" startIcon={<AddRoundedIcon />} onClick={() => setEditor({ open: true })} sx={primaryButtonSx}>
                            Add Field
                        </Button>
                    )}
                </Box>
            </Box>

            <Box sx={{ overflowX: 'auto' }}>
                <Box sx={{ minWidth: 920 }}>
                    {/* Column headings */}
                    <Box
                        sx={{
                            display: 'grid',
                            gridTemplateColumns: GRID_COLUMNS,
                            gap: 1.5,
                            alignItems: 'center',
                            px: 2,
                            py: 1,
                            borderBottom: '1px solid var(--mui-palette-border-main)',
                            '& > *': { fontSize: '0.68rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' },
                        }}
                    >
                        <span />
                        <span>Field</span>
                        <span>Type</span>
                        <span>Width</span>
                        <span>Required</span>
                        <span>Form</span>
                        <span>Drawer</span>
                        <Tooltip title="Fields that link to another record: a click on the value opens that record in a new tab" arrow>
                            <span>New tab</span>
                        </Tooltip>
                        <span />
                    </Box>

                    {sections.length === 0 &&
                        (tabIsEmpty && unsavedTabs?.has(tabKey) ? (
                            <EmptyState
                                icon={<ViewQuiltOutlinedIcon />}
                                title={`Welcome to your new tab${activeTab ? ` '${activeTab.label}'` : ''}`}
                                description="Add a field to start its first section. The tab shows on the form, in the Live Preview and on the real CRM form once it has a field (an empty tab is not kept when you save)."
                                action={
                                    canEdit ? (
                                        <Button variant="contained" size="small" startIcon={<AddRoundedIcon />} onClick={() => setEditor({ open: true })} sx={primaryButtonSx}>
                                            Add First Field to {activeTab?.label ?? 'this tab'}
                                        </Button>
                                    ) : undefined
                                }
                            />
                        ) : (
                            <EmptyState
                                icon={<ViewQuiltOutlinedIcon />}
                                title="No configurable fields on this tab"
                                description="Composite blocks (addresses, email lists, line items) aren't listed. Add a field to extend this tab."
                            />
                        ))}

                    {sectionDrag.orderedItems.map((section, index) => {
                        const allSectionFields = sectionFields(section.sectionKey);
                        const { onPointerDown: onSectionPointerDown, ...sectionBlockProps } = sectionDrag.getRowDragProps(section);
                        return (
                            <SectionBlock
                                // Remounts with the saved label after a rename.
                                key={`${section.sectionKey}:${section.sectionLabel}`}
                                module={module}
                                section={section}
                                first={index === 0}
                                canEdit={canEdit}
                                busy={busy}
                                onRename={(label) => run(() => draft.renameSection(module, section.sectionKey, label))}
                                onAddField={() => setEditor({ open: true, sectionKey: section.sectionKey })}
                                onEdit={(field) => setEditor({ open: true, field })}
                                onPatch={patch}
                                onDelete={setDeleteTarget}
                                onDeleteSection={() =>
                                    setSectionDeleteTarget({ sectionKey: section.sectionKey, sectionLabel: section.sectionLabel, fields: allSectionFields })
                                }
                                lockedFields={allSectionFields.filter((f) => f.isCoreLocked)}
                                headerProps={getGroupProps(section.sectionKey)}
                                rowDragProps={getRowDragProps}
                                rowDragSx={getRowDragSx}
                                sectionBlockProps={sectionBlockProps}
                                onSectionPointerDown={onSectionPointerDown}
                                canDragSection={sections.length > 1}
                                placesOf={(field) => fieldPlaces(configs, field)}
                            />
                        );
                    })}
                </Box>
            </Box>

            <Box sx={{ px: 2, py: 1.5, borderTop: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                    Drag a field by its grip to reorder it or to move it into another section of this tab, or drag a section by its
                    header to reorder whole sections: the form shows the fields in the order and sections listed here. Any field can also
                    be moved to another tab from Edit. Composite blocks (email lists, line items, toggles) keep their place.
                </Typography>
            </Box>

            {newTabOpen && (
                <NewTabDialog
                    module={module}
                    onClose={() => setNewTabOpen(false)}
                    onCreate={(label) => {
                        const tab = draft.createTab(module, label);
                        setTabKey(tab.key);
                        setNewTabOpen(false);
                        notify(`Tab '${tab.label}' added — add a field to it, then click Save changes`, 'info');
                    }}
                />
            )}

            {editor.open && (
            <FieldEditorModal
                key={editor.field?.id ?? `new:${editor.sectionKey ?? ''}`}
                open
                onClose={() => setEditor({ open: false })}
                module={module}
                configs={configs}
                field={editor.field}
                defaultTabKey={tabKey}
                defaultSectionKey={editor.sectionKey}
                notify={notify}
            />
            )}


            <ConfirmDeleteDialog
                open={Boolean(deleteTarget)}
                title={sharedCopy && deleteTarget ? `Remove '${deleteTarget.label}' from this form?` : `Delete '${deleteTarget?.label ?? ''}' permanently?`}
                confirmLabel={sharedCopy ? 'Remove from Form' : 'Delete Field'}
                onClose={() => setDeleteTarget(null)}
                onConfirm={() => {
                    const target = deleteTarget;
                    setDeleteTarget(null);
                    if (!target) return;
                    // The last form of a shared field: the shared field goes too, so none is left on no form.
                    if (target.sharedFieldId && lastSharedCopy) void run(() => draft.deleteSharedField(target.sharedFieldId!));
                    else void run(() => draft.deleteField(target.id));
                }}
            >
                {sharedCopy ? (
                    <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-600)' }}>
                        The shared field is taken off the {CRM_MODULE_LABELS[module]} form and drawer. It stays on its other forms, and Edit ›
                        Add to More Forms on any of them adds it back. Values already stored on records stay as they are.
                    </Typography>
                ) : (
                    <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-600)' }}>
                        The field is removed from the {CRM_MODULE_LABELS[module]} form and drawer for good. Values already stored on records are no
                        longer shown. To keep it but take it off the form, turn off its form visibility instead.
                    </Typography>
                )}
                {deleteTarget?.dropdownCategoryKey && !deleteTarget.sharedFieldId && (
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>{dropdownFateMessage(configs, module, deleteTarget)}</Typography>
                )}
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>The deletion is applied when you click Save changes.</Typography>
            </ConfirmDeleteDialog>

            <ConfirmDeleteDialog
                open={Boolean(sectionDeleteTarget)}
                title={`Delete the '${sectionDeleteTarget?.sectionLabel ?? ''}' section?`}
                confirmLabel="Delete Section"
                onClose={() => setSectionDeleteTarget(null)}
                onConfirm={() => {
                    const target = sectionDeleteTarget;
                    setSectionDeleteTarget(null);
                    if (!target) return;
                    void run(() => {
                        draft.deleteSection(module, tabKey, target.sectionKey);
                        notify(`Section '${target.sectionLabel}' deleted — click Save changes to apply it`, 'info');
                    });
                }}
            >
                <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-600)' }}>
                    {deletionSummary(sectionDeleteTarget?.fields.length ?? 0, 'section')}
                </Typography>
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>{DELETION_NOTE}</Typography>
            </ConfirmDeleteDialog>

            <ConfirmDeleteDialog
                open={Boolean(tabToDelete)}
                title={`Delete "${tabToDelete?.label ?? ''}" tab?`}
                confirmLabel="Delete Tab"
                onClose={() => setTabDeleteTarget(null)}
                onConfirm={() => {
                    const target = tabToDelete;
                    setTabDeleteTarget(null);
                    if (!target) return;
                    void run(() => {
                        draft.deleteTab(module, target.key);
                        if (target.key === tabKey) setTabKey(tabs.find((t) => t.key !== target.key)?.key ?? 'overview');
                        notify(`Tab '${target.label}' deleted — click Save changes to apply it`, 'info');
                    });
                }}
            >
                <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-600)' }}>
                    {tabToDeleteFieldCount === 0
                        ? `The tab is removed from the ${CRM_MODULE_LABELS[module]} form. It has no fields.`
                        : `The tab is removed from the ${CRM_MODULE_LABELS[module]} form. ${deletionSummary(tabToDeleteFieldCount, 'tab')}`}
                </Typography>
                {tabToDeleteFieldCount > 0 && <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>{DELETION_NOTE}</Typography>}
            </ConfirmDeleteDialog>
        </Box>
    );
}

const DELETION_NOTE =
    'This cannot be undone: deleted tabs, sections and fields cannot be brought back. Values already stored on existing records are kept. The deletion is applied when you click Save changes.';

/** What deleting a section / tab with `count` fields does to them. */
function deletionSummary(count: number, scope: 'section' | 'tab'): string {
    const fields = count === 1 ? 'The 1 field' : `All ${count} fields`;
    return `${fields} in this ${scope} ${count === 1 ? 'is' : 'are'} permanently deleted from the form.`;
}

/**
 * Module field ids in the order that puts the sections of `tabKey` in `orderedSectionKeys` order: each section's
 * fields stay together in their own order, and the tab's fields keep the module-order slots they occupy, so fields
 * of other tabs don't move. Sections not listed (e.g. ones only holding archived fields) follow in their old order.
 */
export function reorderTabSections(allModuleFields: FormFieldDefinitionDto[], tabKey: string, orderedSectionKeys: string[]): string[] {
    const sorted = [...allModuleFields].sort((a, b) => a.sortOrder - b.sortOrder);
    const bySection = new Map<string, string[]>();
    for (const field of sorted) {
        if (field.tabKey !== tabKey) continue;
        bySection.set(field.sectionKey, [...(bySection.get(field.sectionKey) ?? []), field.id]);
    }
    const keys = [...orderedSectionKeys.filter((k) => bySection.has(k)), ...[...bySection.keys()].filter((k) => !orderedSectionKeys.includes(k))];
    const tabIds = keys.flatMap((k) => bySection.get(k) ?? []);
    let next = 0;
    return sorted.map((field) => (field.tabKey === tabKey ? tabIds[next++] : field.id));
}

/** What deleting `field` does to its dropdown (same rule the draft and the API apply). */
function dropdownFateMessage(configs: FormConfigsPayload, module: CrmModuleKey, field: FormFieldDefinitionDto): string {
    const fate = categoryAfterFieldRemoval(configs, field);
    if (fate.action === 'delete') return "Its dropdown list is only used here and will also be deleted from this form's dropdowns.";
    const others = Object.values(configs.fieldsByModule)
        .flat()
        .filter((f) => f.id !== field.id && f.dropdownCategoryKey === field.dropdownCategoryKey);
    if (others.length > 0 && others.every((f) => f.module !== module)) {
        return `Its dropdown will be removed from the ${CRM_MODULE_LABELS[module]} form, but kept on the other form(s) that use it.`;
    }
    return others.length > 0 ? 'Its dropdown list is kept: other fields on this form still use it.' : 'Its dropdown list is kept.';
}

// ── Section ──────────────────────────────────────────────────────────────────

/** Compact dialog naming a new custom tab (its key is a slug of the name). */
function NewTabDialog({ module, onClose, onCreate }: { module: CrmModuleKey; onClose: () => void; onCreate: (label: string) => void }) {
    const [name, setName] = useState('');
    const [error, setError] = useState<string | null>(null);
    const submit = () => {
        if (!name.trim()) {
            setError('Enter a name for the tab.');
            return;
        }
        try {
            onCreate(name.trim());
        } catch (err) {
            setError(errorMessage(err));
        }
    };
    return (
        <Dialog open onClose={onClose} maxWidth="xs" fullWidth slotProps={{ paper: { sx: { borderRadius: '12px' } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', borderBottom: '1px solid var(--mui-palette-border-main)' }}>New Tab — {CRM_MODULE_LABELS[module]}</DialogTitle>
            <DialogContent sx={{ pt: '20px !important', display: 'flex', flexDirection: 'column', gap: 1 }}>
                <TextField
                    label="Tab name"
                    size="small"
                    fullWidth
                    autoFocus
                    value={name}
                    placeholder="e.g. Compliance & Legal"
                    onChange={(e) => {
                        setName(e.target.value);
                        setError(null);
                    }}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            submit();
                        }
                    }}
                    error={Boolean(error)}
                    helperText={error ?? (name.trim() ? `Tab key: ${tabKeyFromLabel(name)}` : 'Shown on the form next to the other tabs.')}
                    sx={inputSx}
                    slotProps={{ htmlInput: { maxLength: 60 } }}
                />
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid var(--mui-palette-border-main)' }}>
                <Button onClick={onClose} variant="outlined" sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button onClick={submit} variant="contained" sx={primaryButtonSx} disabled={!name.trim()}>
                    Create Tab
                </Button>
            </DialogActions>
        </Dialog>
    );
}

export function SectionBlock({
    section,
    first,
    canEdit,
    busy,
    onRename,
    onAddField,
    onEdit,
    onPatch,
    onDelete,
    onDeleteSection,
    lockedFields = [],
    deleteDisabledReason,
    note,
    convert = false,
    headerProps,
    rowDragProps,
    rowDragSx,
    sectionBlockProps,
    onSectionPointerDown,
    canDragSection,
    placesOf,
}: {
    module: CrmModuleKey;
    section: Pick<ConfiguredSection, 'sectionKey' | 'sectionLabel' | 'fields'>;
    /** First section of the tab (no divider above it). */
    first: boolean;
    canEdit: boolean;
    busy: boolean;
    onRename: (label: string) => Promise<void>;
    /** Omitted where fields can't be added (Convert Lead: its fields come from the records' forms). */
    onAddField?: () => void;
    onEdit?: (field: FormFieldDefinitionDto) => void;
    onPatch: (field: FormFieldDefinitionDto, body: UpdateFieldPayload) => Promise<void>;
    onDelete?: (field: FormFieldDefinitionDto) => void;
    /** Opens the confirmation for deleting the whole section. */
    onDeleteSection: () => void;
    /** Core-locked fields of the section (archived ones included): while any, it can't be deleted. */
    lockedFields?: FormFieldDefinitionDto[];
    /** Why the section can't be deleted (null → it can), in place of the core-locked rule. */
    deleteDisabledReason?: string | null;
    /** Short muted note after the field count (e.g. why the section doesn't show). */
    note?: string;
    /** Convert Lead's rows (see FieldRow `convert`). */
    convert?: boolean;
    /** Tab-level drag and drop: the header is the boundary a row crosses to enter this section. */
    headerProps: GroupDragProps;
    rowDragProps: (field: FormFieldDefinitionDto, isDraggable?: boolean) => RowDragProps;
    rowDragSx: (field: FormFieldDefinitionDto) => Record<string, unknown>;
    /** Section drag and drop: spread on the whole block (what moves)… */
    sectionBlockProps: Omit<RowDragProps, 'onPointerDown'>;
    /** …which is picked up by its header. */
    onSectionPointerDown: RowDragProps['onPointerDown'];
    /** False when this is the tab's only section. */
    canDragSection: boolean;
    /** Other forms with the field, shared or the same field (shown under its label). */
    placesOf: (field: FormFieldDefinitionDto) => FieldPlace[];
}) {
    const deleteBlockedBy =
        deleteDisabledReason !== undefined
            ? deleteDisabledReason
            : lockedFields.length > 0
              ? `Cannot delete section: contains core-locked field(s): ${lockedFields.map((f) => f.label).join(', ')}`
              : null;
    const canDeleteSection = !deleteBlockedBy;
    const sectionDragDisabled = !canEdit || busy || !canDragSection;
    const [renaming, setRenaming] = useState(false);
    const [label, setLabel] = useState(section.sectionLabel);

    const commit = () => {
        const next = label.trim();
        setRenaming(false);
        if (next && next !== section.sectionLabel) void onRename(next);
        else setLabel(section.sectionLabel);
    };

    return (
        // The block is what moves in a section drag (styled by useDragReorder like a lifted field row); the drag
        // starts from its header only, so pressing a field row still drags just that field.
        <Box {...sectionBlockProps} sx={{ backgroundColor: 'var(--mui-palette-background-paper)' }}>
            {/* Divider lives on the header so it slides with the header while a row is dragged past it. */}
            <Box
                {...headerProps}
                onPointerDown={sectionDragDisabled ? undefined : onSectionPointerDown}
                sx={{
                    // Tinted header strip, as on the section cards of the forms, so each section stands apart.
                    px: 2,
                    py: 1,
                    mb: 0.5,
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 1,
                    borderTop: first ? 'none' : '1px solid var(--mui-palette-border-main)',
                    borderBottom: '1px solid var(--mui-palette-border-light)',
                    backgroundColor: 'var(--mui-palette-background-subtle)',
                    cursor: sectionDragDisabled ? undefined : 'grab',
                }}
            >
                {canEdit && (
                    <Box sx={{ ml: -0.75 }}>
                        <DragHandle
                            disabled={sectionDragDisabled}
                            title={canDragSection ? 'Drag to reorder section' : 'Only section on this tab'}
                        />
                    </Box>
                )}
                {renaming ? (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <TextField
                            size="small"
                            value={label}
                            autoFocus
                            onChange={(e) => setLabel(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') commit();
                                if (e.key === 'Escape') {
                                    setLabel(section.sectionLabel);
                                    setRenaming(false);
                                }
                            }}
                            sx={{ ...inputSx, width: 300 }}
                            slotProps={{ htmlInput: { maxLength: 120, 'aria-label': 'Section name' } }}
                        />
                        <IconButton size="small" aria-label="Save section name" onClick={commit}>
                            <CheckRoundedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-success-main)' }} />
                        </IconButton>
                        <IconButton
                            size="small"
                            aria-label="Cancel rename"
                            onClick={() => {
                                setLabel(section.sectionLabel);
                                setRenaming(false);
                            }}
                        >
                            <CloseRoundedIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                    </Box>
                ) : (
                    <>
                        <SectionLabel label={section.sectionLabel} sx={{ mb: 0 }} />
                        {canEdit && (
                            <Tooltip title="Rename section" arrow>
                                <IconButton size="small" aria-label={`Rename ${section.sectionLabel}`} onClick={() => setRenaming(true)} disabled={busy}>
                                    <EditOutlinedIcon sx={{ fontSize: 15, color: 'var(--mui-palette-text-secondary)' }} />
                                </IconButton>
                            </Tooltip>
                        )}
                    </>
                )}
                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)' }}>
                    {section.fields.length} field{section.fields.length === 1 ? '' : 's'}
                    {note ? ` · ${note}` : ''}
                </Typography>
                {canEdit && onAddField && (
                    <Button size="small" startIcon={<AddRoundedIcon sx={{ fontSize: 16 }} />} onClick={onAddField} sx={{ ml: 'auto', textTransform: 'none', fontSize: '0.76rem', fontWeight: 600 }}>
                        Add field here
                    </Button>
                )}
                {canEdit && (
                    <Tooltip arrow title={deleteBlockedBy ?? 'Delete section'}>
                        {/* span: a disabled button fires no events, so the tooltip hangs on its wrapper. */}
                        <span>
                            <IconButton
                                size="small"
                                aria-label={canDeleteSection ? `Delete section ${section.sectionLabel}` : `Section ${section.sectionLabel} can't be deleted`}
                                disabled={busy || !canDeleteSection}
                                sx={{ ml: onAddField ? 0 : 'auto' }}
                                onClick={onDeleteSection}
                            >
                                <DeleteOutlineOutlinedIcon sx={{ fontSize: 17, color: busy || !canDeleteSection ? undefined : dangerColor }} />
                            </IconButton>
                        </span>
                    </Tooltip>
                )}
            </Box>

            <Box sx={{ position: 'relative' }}>
                {section.fields.map((field) => (
                    <FieldRow
                        key={field.id}
                        field={field}
                        canEdit={canEdit}
                        busy={busy}
                        onEdit={onEdit ? () => onEdit(field) : undefined}
                        onPatch={(body) => onPatch(field, body)}
                        onDelete={onDelete ? () => onDelete(field) : undefined}
                        convert={convert}
                        places={placesOf(field)}
                        dragProps={rowDragProps(field, field.isActive)}
                        dragSx={rowDragSx(field)}
                    />
                ))}
            </Box>
        </Box>
    );
}

// ── Field row ────────────────────────────────────────────────────────────────

/**
 * The other forms with this field, one chip per form tinted with its module colour: "Shared with" (share icon) for a
 * shared field; "Also on" for the same field on other forms, same key and same behaviour (CRM-546, `fieldDifferences`).
 * A field that only has the same name on another form gets none (CRM-543).
 */
function SharedPlaces({ places, shared }: { places: FieldPlace[]; shared: boolean }) {
    return (
        <Box sx={{ mt: 0.4, display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
            <Tooltip
                arrow
                title={
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}>
                        <span>
                            {shared
                                ? 'Shared field: also on these forms, with the same label, type, options, texts and validations. Placement, width, Required and visibility are each form\u2019s own.'
                                : 'The same field is on these forms: same name, type, options, validations and field rules. Each form still keeps its own copy; Edit › Make Shared links them so they stay the same.'}
                        </span>
                        {places.map((p) => (
                            <span key={p.key}>• {describePlace(p)}</span>
                        ))}
                    </Box>
                }
            >
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.35, color: 'var(--mui-palette-text-muted)', cursor: 'default' }}>
                    {shared && <ShareOutlinedIcon sx={{ fontSize: 12, color: 'var(--crm-text-blue-600)' }} />}
                    <Typography component="span" sx={{ fontSize: '0.7rem', fontWeight: 600 }}>
                        {shared ? 'Shared with' : 'Also on'}
                    </Typography>
                </Box>
            </Tooltip>
            {places.map((p) => {
                const color = getModuleColor(p.module === 'convert' ? 'leads' : p.module);
                return (
                    <Tooltip key={p.key} title={describePlace(p)} arrow>
                        <Box
                            component="span"
                            sx={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 0.4,
                                px: 0.6,
                                borderRadius: '4px',
                                fontSize: '0.68rem',
                                fontWeight: 600,
                                lineHeight: 1.6,
                                whiteSpace: 'nowrap',
                                color: color.text,
                                backgroundColor: color.soft,
                                border: `1px solid ${color.border}`,
                                opacity: p.hidden ? 0.65 : 1,
                                cursor: 'default',
                            }}
                        >
                            <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: color.main, flexShrink: 0 }} />
                            {p.name}
                            {p.hidden && <VisibilityOffOutlinedIcon sx={{ fontSize: 11 }} />}
                        </Box>
                    </Tooltip>
                );
            })}
        </Box>
    );
}

export function FieldRow({
    field,
    canEdit,
    busy,
    onEdit,
    onPatch,
    onDelete,
    dragProps,
    dragSx,
    allowDelete = true,
    convert = false,
    places,
}: {
    field: FormFieldDefinitionDto;
    /** Other forms with the field, shared or the same field (see `fieldPlaces`), listed under its label. */
    places?: FieldPlace[];
    canEdit: boolean;
    busy: boolean;
    onEdit?: () => void;
    onPatch: (body: UpdateFieldPayload) => Promise<void>;
    onDelete?: () => void;
    dragProps: RowDragProps;
    dragSx: Record<string, unknown>;
    /** False hides permanent deletion (a view that only borrows the module's fields leaves that to the module's own form). */
    allowDelete?: boolean;
    /** Convert Lead's row: no Drawer toggle and no edit / delete actions (see `CONVERT_GRID_COLUMNS`). */
    convert?: boolean;
}) {
    const locked = field.isCoreLocked;
    const unsaved = useHasUnsavedChanges(field.id);
    const disabled = !canEdit || busy || !field.isActive;
    const lockReason = 'Core field: always required and visible';

    /** Switched-on checks (Form Builder › Validations, CRM-449). */
    const checkCount = activeFieldChecks(field).length;
    return (
        <Box
            {...dragProps}
            sx={{
                display: 'grid',
                gridTemplateColumns: convert ? CONVERT_GRID_COLUMNS : GRID_COLUMNS,
                gap: 1.5,
                alignItems: 'center',
                px: 2,
                py: 0.9,
                borderTop: '1px solid var(--mui-palette-border-light)',
                opacity: field.isActive ? 1 : 0.6,
                backgroundColor: field.isActive ? 'transparent' : 'var(--mui-palette-background-subtle)',
                transition: 'background-color 0.12s, box-shadow 0.12s',
                '&:hover': { backgroundColor: 'var(--mui-palette-background-subtle)' },
                ...dragSx,
            }}
        >
            <DragHandle disabled={disabled} />

            <Box sx={{ minWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--mui-palette-text-primary)' }} noWrap>
                        {field.label}
                    </Typography>
                    {locked && (
                        <Badge tone="locked" icon={<LockOutlinedIcon sx={{ fontSize: 11 }} />} title={lockReason}>
                            Locked
                        </Badge>
                    )}
                    {field.sharedFieldId && (
                        <Badge
                            tone="shared"
                            icon={<ShareOutlinedIcon sx={{ fontSize: 11 }} />}
                            title="Shared field: its label, type, options, texts and validations are the same on every form it is on (Edit shows its forms)"
                        >
                            Shared
                        </Badge>
                    )}
                    {checkCount > 0 && (
                        <Badge tone="neutral" title={`Validations: ${checkCount} check${checkCount === 1 ? '' : 's'} on the value`}>
                            {checkCount} check{checkCount === 1 ? '' : 's'}
                        </Badge>
                    )}
                    {unsaved && (
                        <Badge tone="unsaved" title="Changed in this session: click Save changes to apply it">
                            Unsaved
                        </Badge>
                    )}
                    {convert && hasOwnConvertSettings(field) && (
                        <OwnConvertSettings field={field} disabled={!canEdit || busy} onReset={() => void onPatch({ convertIsRequired: null, convertFieldSize: null })} />
                    )}
                </Box>
                {places && places.length > 0 && <SharedPlaces places={places} shared={Boolean(field.sharedFieldId)} />}
            </Box>

            <Box>
                <Badge tone="neutral">{FIELD_TYPE_LABELS[field.fieldType] ?? field.fieldType}</Badge>
            </Box>

            <Select
                size="small"
                value={field.fieldSize ?? ''}
                displayEmpty
                disabled={disabled}
                onChange={(e) => {
                    const size = (e.target.value as ConfigFieldSize) || null;
                    // Convert Lead keeps its own width ('auto' = none); the record's form keeps its setting.
                    void onPatch(convert ? { convertFieldSize: size ?? 'auto' } : { fieldSize: size });
                }}
                sx={{ fontSize: '0.78rem', height: 30, borderRadius: '8px' }}
                inputProps={{ 'aria-label': `Width of ${field.label}` }}
            >
                {SIZES.map((s) => (
                    <MenuItem key={s || 'auto'} value={s} sx={{ fontSize: '0.8rem' }}>
                        {s ? s.toUpperCase() : 'Auto'}
                    </MenuItem>
                ))}
            </Select>

            <LabeledSwitch
                label={`${field.label} required`}
                checked={field.isRequired}
                disabled={disabled || locked}
                disabledReason={locked ? lockReason : undefined}
                onChange={(isRequired) => void onPatch(convert ? { convertIsRequired: isRequired } : { isRequired })}
            />
            {convert && isConvertModule(field.module) ? (
                <ConvertSwitch field={field} module={field.module} disabled={disabled} onPatch={onPatch} />
            ) : (
                <LabeledSwitch
                    label={`${field.label} visible in form`}
                    checked={field.isVisibleInForm}
                    disabled={disabled || locked}
                    disabledReason={locked ? lockReason : undefined}
                    onChange={(isVisibleInForm) => void onPatch({ isVisibleInForm })}
                />
            )}
            {!convert && (
                <LabeledSwitch
                    label={`${field.label} visible in drawer`}
                    checked={field.isVisibleInDrawer}
                    disabled={disabled}
                    onChange={(isVisibleInDrawer) => void onPatch({ isVisibleInDrawer })}
                />
            )}
            {/* Only a field whose value is another record with a page can open it (CRM-380). */}
            {!convert &&
                (field.recordLink ? (
                    <LabeledSwitch
                        label={`${field.label} opens the linked record in a new tab`}
                        checked={Boolean(field.opensRecordInNewTab)}
                        disabled={disabled}
                        onChange={(opensRecordInNewTab) => void onPatch({ opensRecordInNewTab })}
                    />
                ) : (
                    <Tooltip title="Doesn't link to a record" arrow>
                        <Typography component="span" sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-muted)', pl: 1.5 }}>
                            –
                        </Typography>
                    </Tooltip>
                ))}

            {!convert && (
                <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 0.25 }}>
                    {canEdit && field.isActive && onEdit && (
                        <Tooltip title="Edit field" arrow>
                            <IconButton size="small" aria-label={`Edit ${field.label}`} onClick={onEdit} disabled={busy}>
                                <EditOutlinedIcon sx={{ fontSize: 17, color: 'var(--crm-text-blue-600)' }} />
                            </IconButton>
                        </Tooltip>
                    )}
                    {canEdit && !locked && allowDelete && onDelete && (
                        <Tooltip title="Delete permanently" arrow>
                            <span>
                                <IconButton size="small" aria-label={`Delete ${field.label}`} disabled={busy} onClick={onDelete}>
                                    <DeleteOutlineOutlinedIcon sx={{ fontSize: 17, color: busy ? undefined : dangerColor }} />
                                </IconButton>
                            </span>
                        </Tooltip>
                    )}
                </Box>
            )}
        </Box>
    );
}
