'use client';

import React, { useMemo, useRef, useState } from 'react';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { FormattedTextInput } from '@/components/forms/FormattedTextInput';
import { ClampedText } from '@/components/common/ClampedText';
import {
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    IconButton,
    InputAdornment,
    Radio,
    RadioGroup,
    Switch,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import LocationCityOutlinedIcon from '@mui/icons-material/LocationCityOutlined';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { DefaultBookmarkOffIcon, DefaultBookmarkOnIcon } from './defaultOptionIcons';
import { convertFieldKeys, isConvertModule } from './ConvertLeadFieldsPanel';
import { CityManagerPanel } from './CityManagerPanel';
import { EditCategoryDialog } from './EditCategoryDialog';
import { useConfigDraftActions, useHasUnsavedChanges } from './useConfigDraft';
import { CRM_MODULE_LABELS, type CrmModuleKey, type DropdownCategoryDto, type DropdownOptionDto, type FormConfigsPayload } from '@/types/formConfig.types';
import { useDragReorder, type RowDragProps } from './useDragReorder';
import { FOLLOWUP_TYPE_CATEGORY_KEY } from '@/utils/formConfig';
import { isActivityOnlyFollowupType } from '@/utils/followupTypes';
import { DESCRIPTION_TEMPLATE_DROPDOWNS, OPTION_DESCRIPTION_META_KEY } from '@/types/quotation.types';
import { QUOTE_STAGE_RULE_TEXT, quoteStageRuleOf } from '@/utils/quoteStageRules';
import {
    ControlTypePicker,
    ModuleTargetsPicker,
    PlaceDropdownInFormsDialog,
    PlacementFields,
    defaultPlacement,
    placementError,
    stageDropdownFields,
    type DropdownControlType,
    type PlacementTargets,
} from './DropdownPlacement';
import {
    Badge,
    ConfirmDeleteDialog,
    EmptyState,
    DragHandle,
    dangerColor,
    errorMessage,
    inputSx,
    panelHeaderSx,
    primaryButtonSx,
    secondaryButtonSx,
    surfaceSx,
} from './builderUi';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

/** The quotation's Issuing Company dropdown: its options are the companies of Admin › Company Details (CRM-195). */
const ISSUING_COMPANY_CATEGORY_KEY = 'quote_company';

export interface DropdownManagerPanelProps {
    module: CrmModuleKey;
    configs: FormConfigsPayload;
    canEdit: boolean;
    notify: (message: string, severity?: 'success' | 'error' | 'info' | 'warning') => void;
    /** Configuring what the Convert Lead form shows for `module` (one of its records). */
    convert?: boolean;
}

const moduleLabel = (m: string) => CRM_MODULE_LABELS[m as CrmModuleKey] ?? m;

/** Forms with an address block: their Dropdowns list also offers the city list (Address Cities). */
const ADDRESS_MODULES: readonly CrmModuleKey[] = ['leads', 'quotations', 'organizations'];

/**
 * Dropdowns listed under a module: those a field of the module uses, plus not-yet-placed ones that are this
 * module's or shared. A dropdown whose only field on this form was deleted therefore leaves this list while
 * staying under the modules that still use it. With `convert`, only the dropdowns of the module's fields that the
 * Convert Lead form collects (what Convert Lead shows for that record).
 */
export function categoriesForModule(configs: FormConfigsPayload, module: CrmModuleKey, convert = false): DropdownCategoryDto[] {
    const convertKeys = convert && isConvertModule(module) ? convertFieldKeys(module, configs) : null;
    return configs.categories
        .filter((c) =>
            convertKeys
                ? c.usedBy.some((u) => u.module === module && convertKeys.has(u.fieldKey))
                : c.usedBy.some((u) => u.module === module) || (c.usedBy.length === 0 && (c.module === module || c.module === 'shared')),
        )
        .sort((a, b) => (a.module === module ? 0 : 1) - (b.module === module ? 0 : 1) || a.label.localeCompare(b.label));
}

/** Key of the Convert Lead form among the forms a dropdown is used on (it isn't a module of its own). */
const CONVERT_FORM = 'convert-lead';

export interface DropdownForm {
    key: string;
    label: string;
    /** Labels of the fields on that form that use the dropdown. */
    fields: string[];
}

/**
 * The forms a dropdown's options show on: every module whose fields use it, plus Convert Lead when one of those
 * fields is one Convert Lead collects (it reuses the Contact / Organization / Opportunity fields). A module's own
 * dropdown that no field uses yet counts for its module.
 */
export function dropdownForms(category: DropdownCategoryDto): DropdownForm[] {
    const forms = new Map<string, DropdownForm>();
    const add = (key: string, label: string, field?: string) => {
        const form = forms.get(key) ?? { key, label, fields: [] };
        if (field && !form.fields.includes(field)) form.fields.push(field);
        forms.set(key, form);
    };
    for (const u of category.usedBy) {
        add(u.module, moduleLabel(u.module), u.label);
        if (isConvertModule(u.module) && convertFieldKeys(u.module).has(u.fieldKey)) add(CONVERT_FORM, 'Convert Lead', u.label);
    }
    if (category.module !== 'shared' && !forms.has(category.module)) add(category.module, moduleLabel(category.module));
    return [...forms.values()];
}

/** "Contacts (Communication Type), Convert Lead (Communication Type)". */
const describeForms = (forms: DropdownForm[]) => forms.map((f) => (f.fields.length ? `${f.label} (${f.fields.join(', ')})` : f.label)).join(', ');

/** Left sidebar + option editor for the selected module's dropdowns. */
export function DropdownManagerPanel({ module, configs, canEdit, notify, convert = false }: DropdownManagerPanelProps) {
    const categories = useMemo(() => categoriesForModule(configs, module, convert), [configs, module, convert]);
    // The form being configured, as `dropdownForms` names it.
    const currentForm = convert ? CONVERT_FORM : module;
    // Selected by key, and by id as well: renaming an admin-created dropdown renames its key when saved.
    const [selection, setSelection] = useState<{ key?: string; id?: string }>({ key: categories[0]?.key, id: categories[0]?.id });
    const setSelectedKey = (key: string) => {
        setCitiesSelected(false);
        setSelection({ key, id: categories.find((c) => c.key === key)?.id });
    };
    // Convert Lead collects no address, so its records offer no city list.
    const hasAddress = !convert && ADDRESS_MODULES.includes(module);
    const [citiesSelected, setCitiesSelected] = useState(false);
    const showCities = hasAddress && citiesSelected;
    const [search, setSearch] = useState('');
    const [createOpen, setCreateOpen] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<DropdownCategoryDto | null>(null);
    const draft = useConfigDraftActions();

    // Falls back to the first dropdown when the module changes (or the selected one is gone).
    const activeKey =
        categories.find((c) => c.key === selection.key)?.key ?? categories.find((c) => c.id === selection.id)?.key ?? categories[0]?.key;
    const visible = categories.filter((c) => !search.trim() || c.label.toLowerCase().includes(search.trim().toLowerCase()));
    const selected = categories.find((c) => c.key === activeKey);

    return (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '300px minmax(0, 1fr)' }, gap: 2, alignItems: 'start' }}>
            {/* ── Category list ── */}
            <Box sx={{ ...surfaceSx, overflow: 'hidden' }}>
                <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                    <Typography sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.82rem', color: 'var(--mui-palette-text-primary)' }}>Dropdowns ({categories.length})</Typography>
                    {canEdit && (
                        <Button size="small" startIcon={<AddRoundedIcon />} onClick={() => setCreateOpen(true)} sx={{ ...secondaryButtonSx, py: 0.3 }} variant="outlined">
                            New
                        </Button>
                    )}
                </Box>
                <Box sx={{ p: 1.25, borderBottom: '1px solid var(--mui-palette-border-light)' }}>
                    <TextField
                        size="small"
                        fullWidth
                        placeholder="Search dropdowns…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        sx={inputSx}
                        slotProps={{
                            input: {
                                startAdornment: (
                                    <InputAdornment position="start">
                                        <SearchRoundedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)' }} />
                                    </InputAdornment>
                                ),
                            },
                        }}
                    />
                </Box>
                <Box sx={{ maxHeight: { md: 560 }, overflowY: 'auto', p: 0.75 }}>
                    {hasAddress && (
                        <Box
                            role="button"
                            tabIndex={0}
                            onClick={() => setCitiesSelected(true)}
                            onKeyDown={(e) => e.key === 'Enter' && setCitiesSelected(true)}
                            sx={{
                                px: 1.25,
                                py: 1,
                                mb: 0.75,
                                borderRadius: '8px',
                                cursor: 'pointer',
                                border: `1px solid ${showCities ? 'var(--mui-palette-primary-softBorder)' : 'var(--mui-palette-border-light)'}`,
                                backgroundColor: showCities ? 'var(--mui-palette-primary-soft)' : 'transparent',
                                '&:hover': { backgroundColor: showCities ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-subtle)' },
                                outline: 'none',
                                '&:focus-visible': { boxShadow: '0 0 0 2px var(--crm-blue-200)' },
                            }}
                        >
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                                <LocationCityOutlinedIcon sx={{ fontSize: 17, color: showCities ? 'var(--crm-text-blue-600)' : 'var(--mui-palette-text-muted)' }} />
                                <Typography
                                    sx={{ fontSize: '0.84rem', fontWeight: showCities ? 700 : 600, color: showCities ? 'var(--crm-text-blue-900)' : 'var(--mui-palette-text-primary)' }}
                                    noWrap
                                >
                                    Address Cities
                                </Typography>
                            </Box>
                            <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25 }}>
                                City dropdown of every address form
                            </Typography>
                        </Box>
                    )}
                    {visible.length === 0 && <EmptyState title="No dropdowns found" />}
                    {visible.map((c) => {
                        const active = !showCities && c.key === activeKey;
                        const activeCount = c.options.filter((o) => o.isActive).length;
                        // Shared when its options also show on another form (Convert Lead counts as one).
                        const forms = dropdownForms(c);
                        const otherForms = forms.filter((f) => f.key !== currentForm);
                        const isShared = c.module === 'shared' || otherForms.length > 0;
                        return (
                            <Box
                                key={c.key}
                                role="button"
                                tabIndex={0}
                                onClick={() => setSelectedKey(c.key)}
                                onKeyDown={(e) => e.key === 'Enter' && setSelectedKey(c.key)}
                                sx={{
                                    px: 1.25,
                                    py: 1,
                                    mb: 0.4,
                                    borderRadius: '8px',
                                    cursor: 'pointer',
                                    border: `1px solid ${active ? 'var(--mui-palette-primary-softBorder)' : 'transparent'}`,
                                    backgroundColor: active ? 'var(--mui-palette-primary-soft)' : 'transparent',
                                    '&:hover': { backgroundColor: active ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-subtle)' },
                                    outline: 'none',
                                    '&:focus-visible': { boxShadow: '0 0 0 2px var(--crm-blue-200)' },
                                }}
                            >
                                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                                    <Typography sx={{ fontSize: '0.84rem', fontWeight: active ? 700 : 600, color: active ? 'var(--crm-text-blue-900)' : 'var(--mui-palette-text-primary)' }} noWrap>
                                        {c.label}
                                    </Typography>
                                    <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', flexShrink: 0 }}>{activeCount}</Typography>
                                </Box>
                                {isShared && (
                                    <Box sx={{ mt: 0.5, display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                                        <Badge
                                            tone="shared"
                                            title={`Used on: ${describeForms(forms) || 'not linked to a field yet'}`}
                                        >
                                            Shared{otherForms.length > 0 ? ` · ${otherForms.map((f) => f.label).join(', ')}` : ''}
                                        </Badge>
                                    </Box>
                                )}
                            </Box>
                        );
                    })}
                </Box>
            </Box>

            {/* ── Option editor ── */}
            {showCities ? (
                <CityManagerPanel canEdit={canEdit} notify={notify} />
            ) : selected ? (
                <CategoryEditor
                    key={selected.key}
                    category={selected}
                    configs={configs}
                    module={module}
                    canEdit={canEdit}
                    notify={notify}
                    onDelete={() => setDeleteTarget(selected)}
                />
            ) : (
                <Box sx={surfaceSx}>
                    <EmptyState icon={<ListAltOutlinedIcon />} title="No dropdown selected" description="Pick a dropdown on the left, or create a new one." />
                </Box>
            )}

            {createOpen && (
            <CreateCategoryDialog
                open
                module={module}
                configs={configs}
                onClose={() => setCreateOpen(false)}
                onCreated={(key) => {
                    setCreateOpen(false);
                    setSelectedKey(key);
                }}
                notify={notify}
            />
            )}

            {deleteTarget && (
                <DeleteCategoryDialog
                    category={deleteTarget}
                    configs={configs}
                    onClose={() => setDeleteTarget(null)}
                    onConfirm={() => {
                        const target = deleteTarget;
                        setDeleteTarget(null);
                        try {
                            draft.deleteCategory(target.key);
                            notify(`Dropdown '${target.label}' deleted — click Save Changes to apply it`, 'info');
                        } catch (err) {
                            notify(errorMessage(err), 'error');
                        }
                    }}
                />
            )}
        </Box>
    );
}

/** Lists what deleting a dropdown takes with it; blocked while a locked field still uses it. */
function DeleteCategoryDialog({
    category,
    configs,
    onClose,
    onConfirm,
}: {
    category: DropdownCategoryDto;
    configs: FormConfigsPayload;
    onClose: () => void;
    onConfirm: () => void;
}) {
    const linked = Object.values(configs.fieldsByModule)
        .flat()
        .filter((f) => f.dropdownCategoryKey === category.key);
    const builtIn = linked.filter((f) => f.isSystem);
    const custom = linked.filter((f) => !f.isSystem);
    const describe = (f: (typeof linked)[number]) => `${moduleLabel(f.module)} › ${f.label}`;

    return (
        <ConfirmDeleteDialog
            open
            title={`Delete '${category.label}' permanently?`}
            confirmLabel="Delete Dropdown"
            confirmDisabled={Boolean(category.lockReason)}
            onClose={onClose}
            onConfirm={onConfirm}
        >
            <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-600)' }}>
                The dropdown and all {category.options.length} of its options are removed. Values already stored on records stay as plain text.
            </Typography>
            {category.lockReason && (
                <Box sx={{ p: 1.25, borderRadius: '8px', backgroundColor: 'var(--mui-palette-error-soft)', border: '1px solid var(--mui-palette-error-softBorder)' }}>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-red-700)', fontWeight: 600 }}>Can&apos;t delete: {category.lockReason}</Typography>
                </Box>
            )}
            {category.isSystem && !category.lockReason && (
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                    Once deleted it stays deleted (it isn&apos;t recreated on restart).
                </Typography>
            )}
            {!category.lockReason && builtIn.length > 0 && (
                <Box sx={{ p: 1.25, borderRadius: '8px', backgroundColor: 'var(--crm-orange-50)', border: '1px solid var(--crm-orange-200)' }}>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-orange-700)', fontWeight: 600 }}>
                        {builtIn.length} field{builtIn.length === 1 ? '' : 's'} using it will be unlinked and hidden from the form:
                    </Typography>
                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--crm-orange-700)', mt: 0.5 }}>
                        {builtIn.map(describe).join(' • ')}. To keep one, link it to another dropdown (Form Fields › Edit) and show it again.
                    </Typography>
                </Box>
            )}
            {!category.lockReason && custom.length > 0 && (
                <Box sx={{ p: 1.25, borderRadius: '8px', backgroundColor: 'var(--crm-orange-50)', border: '1px solid var(--crm-orange-200)' }}>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-orange-700)', fontWeight: 600 }}>
                        {custom.length} field{custom.length === 1 ? '' : 's'} using it will also be deleted:
                    </Typography>
                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--crm-orange-700)', mt: 0.5 }}>{custom.map(describe).join(' • ')}</Typography>
                </Box>
            )}
            {linked.length === 0 && <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>No form field uses this dropdown.</Typography>}
            <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>The deletion is applied when you click Save Changes.</Typography>
        </ConfirmDeleteDialog>
    );
}

// ── Option editor ────────────────────────────────────────────────────────────

function CategoryEditor({
    category,
    configs,
    module,
    canEdit,
    notify,
    onDelete,
}: {
    category: DropdownCategoryDto;
    configs: FormConfigsPayload;
    module: CrmModuleKey;
    canEdit: boolean;
    notify: DropdownManagerPanelProps['notify'];
    onDelete: () => void;
}) {
    const [newOption, setNewOption] = useState('');
    const [busy, setBusy] = useState(false);
    const [placeOpen, setPlaceOpen] = useState(false);
    const [editOpen, setEditOpen] = useState(false);
    const draft = useConfigDraftActions();

    const sorted = [...category.options].sort((a, b) => a.sortOrder - b.sortOrder);
    const active = sorted.filter((o) => o.isActive);
    const defaults = active.filter((o) => o.isDefault);
    // Several defaults only make sense when every field using the dropdown is a multi-select; otherwise picking
    // a default replaces the previous one.
    const linkedFields = Object.values(configs.fieldsByModule)
        .flat()
        .filter((f) => f.dropdownCategoryKey === category.key && !f.isDeleted);
    const allowsSeveralDefaults = linkedFields.length > 0 && linkedFields.every((f) => f.fieldType === 'multiselect');

    /** Marks an option as pre-selected on new records, or clears it (the field then shows its placeholder). */
    const setDefault = (option: DropdownOptionDto, isDefault: boolean) =>
        run(() => {
            if (isDefault && !allowsSeveralDefaults) {
                for (const other of category.options) {
                    if (other.isDefault && other.id !== option.id) draft.updateOption(other.id, { isDefault: false });
                }
            }
            draft.updateOption(option.id, { isDefault });
        });
    const {
        orderedItems: orderedActive,
        getRowDragProps,
        getRowDragSx,
    } = useDragReorder({
        items: active,
        canDrag: canEdit && !busy,
        onReorder: (ids) => void run(() => draft.reorderOptions(category.key, ids)),
    });

    /** Stages a change in the draft (saved with "Save Changes"). */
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

    const addOption = async () => {
        const value = newOption.trim();
        if (!value) return;
        if (active.some((o) => o.value.toLowerCase() === value.toLowerCase())) {
            notify(`'${value}' is already in ${category.label}.`, 'warning');
            return;
        }
        await run(() => draft.addOption(category.key, { value }));
        setNewOption('');
    };

    const rows = orderedActive;
    const usedOn = dropdownForms(category);
    // Options of this dropdown carry a description template that fills a form field (CRM-99).
    const descriptionField = DESCRIPTION_TEMPLATE_DROPDOWNS[category.key];

    return (
        <Box sx={{ ...surfaceSx, overflow: 'hidden' }}>
            <Box sx={{ ...panelHeaderSx, py: 1.75 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--crm-slate-900)' }}>{category.label}</Typography>
                    <Badge tone={category.module === module ? 'custom' : 'shared'}>
                        {category.module === 'shared' ? 'Shared list' : moduleLabel(category.module)}
                    </Badge>
                    {category.lockReason && (
                        <Badge tone="locked" icon={<LockOutlinedIcon sx={{ fontSize: 11 }} />} title={`Can't be deleted: ${category.lockReason}`}>
                            Locked
                        </Badge>
                    )}
                    {canEdit && (
                        <Box sx={{ ml: 'auto', display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                            <Button size="small" variant="outlined" startIcon={<EditOutlinedIcon />} onClick={() => setEditOpen(true)} sx={{ ...secondaryButtonSx, py: 0.3 }}>
                                Edit
                            </Button>
                            <Button size="small" variant="outlined" startIcon={<AddRoundedIcon />} onClick={() => setPlaceOpen(true)} sx={{ ...secondaryButtonSx, py: 0.3 }}>
                                Add to Form…
                            </Button>
                            <Tooltip title={category.lockReason ? `Can't be deleted: ${category.lockReason}` : ''} arrow>
                                <span>
                                    <Button
                                        size="small"
                                        variant="outlined"
                                        startIcon={<DeleteOutlineOutlinedIcon />}
                                        onClick={onDelete}
                                        disabled={Boolean(category.lockReason)}
                                        sx={{ ...secondaryButtonSx, py: 0.3, color: dangerColor, borderColor: 'var(--mui-palette-error-softBorder)', '&:hover': { borderColor: dangerColor, backgroundColor: 'var(--mui-palette-error-soft)' } }}
                                    >
                                        Delete Dropdown
                                    </Button>
                                </span>
                            </Tooltip>
                        </Box>
                    )}
                </Box>
                {/* Every form whose field shows these options: a change here applies to all of them. */}
                <Box sx={{ mt: 1, display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)' }}>Used on:</Typography>
                    {usedOn.length === 0 && <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-muted)' }}>No form yet</Typography>}
                    {usedOn.map((form) => (
                        <Badge key={form.key} tone="shared" title={form.fields.length ? `Field: ${form.fields.join(', ')}` : 'Not placed on a field yet'}>
                            {form.label}
                            {form.fields.length ? ` · ${form.fields.join(', ')}` : ''}
                        </Badge>
                    ))}
                </Box>
            </Box>

            {canEdit && category.fixedOptions && (
                <Box sx={{ px: 2, py: 1.25, borderBottom: '1px solid var(--mui-palette-border-light)', display: 'flex', gap: 1, alignItems: 'center' }}>
                    <LockOutlinedIcon sx={{ fontSize: 16, color: 'var(--mui-palette-text-muted)' }} />
                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>
                        {category.key === ISSUING_COMPANY_CATEGORY_KEY
                            ? 'These options are your companies: add, rename or deactivate them in Admin › Company Details. You can reorder them here.'
                            : 'Fixed options: records only accept these values. You can reorder them and choose the default.'}
                    </Typography>
                </Box>
            )}
            {canEdit && !category.fixedOptions && (
                <Box sx={{ p: 2, borderBottom: '1px solid var(--mui-palette-border-light)', display: 'flex', gap: 1, alignItems: 'center' }}>
                    <TextField
                        size="small"
                        fullWidth
                        placeholder={`Add a new option to ${category.label}…`}
                        value={newOption}
                        onChange={(e) => setNewOption(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                e.preventDefault();
                                void addOption();
                            }
                        }}
                        disabled={busy}
                        sx={inputSx}
                        slotProps={{ htmlInput: { maxLength: 200, 'aria-label': 'New option' } }}
                    />
                    <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => void addOption()} disabled={busy || !newOption.trim()} sx={{ ...primaryButtonSx, flexShrink: 0 }}>
                        Add Option
                    </Button>
                </Box>
            )}

            <Box sx={{ px: 2, py: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--mui-palette-border-light)' }}>
                <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                        {active.length} {active.length === 1 ? 'option' : 'options'}
                    </Typography>
                    <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25 }}>
                        {defaults.length > 0
                            ? `Default on new records: ${defaults.map((o) => o.label).join(', ')}`
                            : 'No default: new records start empty and show the field’s placeholder.'}
                        {canEdit && (allowsSeveralDefaults ? ' Click the bookmark to add or remove defaults.' : ' Click the bookmark to set or remove the default.')}
                    </Typography>
                    {descriptionField && (
                        <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25 }}>
                            Each option&apos;s description fills the {descriptionField} when the option is picked on a quotation.
                        </Typography>
                    )}
                    {category.key === FOLLOWUP_TYPE_CATEGORY_KEY && (
                        <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25 }}>
                            Task and Note are offered on Activities only.
                        </Typography>
                    )}
                </Box>
            </Box>

            <Box sx={{ position: 'relative' }}>
                {rows.length === 0 && <EmptyState title="No options yet" description="Add the first option above." />}
                {rows.map((option) => {
                    return (
                        <OptionRow
                            // Remounts with the saved name after a rename.
                            key={`${option.id}:${option.label}`}
                            option={option}
                            canEdit={canEdit}
                            busy={busy}
                            // An option's name is also the value records store, so a rename renames both (records follow).
                            onRename={(next) => run(() => draft.updateOption(option.id, { label: next }))}
                            onToggleDefault={(isDefault) => setDefault(option, isDefault)}
                            descriptionField={descriptionField}
                            onDescriptionChange={(text) =>
                                run(() => draft.updateOption(option.id, { meta: { ...(option.meta ?? {}), [OPTION_DESCRIPTION_META_KEY]: text } }))
                            }
                            // Task / Note (Activities only) can't be the default: leads and opportunities share the list.
                            defaultBlocked={category.key === FOLLOWUP_TYPE_CATEGORY_KEY && isActivityOnlyFollowupType(option.value)}
                            onDelete={() => run(() => draft.deleteOption(option.id))}
                            dragProps={getRowDragProps(option, true)}
                            dragSx={getRowDragSx(option)}
                        />
                    );
                })}
            </Box>

            {placeOpen && <PlaceDropdownInFormsDialog category={category} configs={configs} module={module} onClose={() => setPlaceOpen(false)} notify={notify} />}
            {editOpen && <EditCategoryDialog category={category} configs={configs} module={module} onClose={() => setEditOpen(false)} notify={notify} />}
        </Box>
    );
}

function OptionRow({
    option,
    canEdit,
    busy,
    onRename,
    onToggleDefault,
    defaultBlocked = false,
    descriptionField,
    onDescriptionChange,
    onDelete,
    dragProps,
    dragSx,
}: {
    option: DropdownOptionDto;
    canEdit: boolean;
    busy: boolean;
    onRename: (label: string) => Promise<unknown>;
    onToggleDefault: (isDefault: boolean) => Promise<unknown>;
    /** The option can't be made the default (an already-default one can still be cleared). */
    defaultBlocked?: boolean;
    /** Label of the form field this option's description fills; set, the row edits that description. */
    descriptionField?: string;
    onDescriptionChange?: (text: string) => Promise<unknown>;
    onDelete: () => Promise<unknown>;
    dragProps: RowDragProps;
    dragSx: Record<string, unknown>;
}) {
    const [label, setLabel] = useState(option.label);
    const unsaved = useHasUnsavedChanges(option.id);
    const savedDescription = typeof option.meta?.[OPTION_DESCRIPTION_META_KEY] === 'string' ? (option.meta[OPTION_DESCRIPTION_META_KEY] as string) : '';
    const [description, setDescription] = useState(savedDescription);
    // Latest text: the larger editor reports its text and blurs in the same tick, before state updates.
    const descriptionRef = useRef(savedDescription);
    const commitDescription = () => {
        if (descriptionRef.current === savedDescription) return;
        void onDescriptionChange?.(descriptionRef.current);
    };

    const commit = () => {
        const next = label.trim();
        if (!next) {
            setLabel(option.label);
            return;
        }
        // Only an actual edit is staged: merely focusing an option must not rename it.
        if (next === option.label) return;
        void onRename(next);
    };
    // A system option's name is what the CRM's logic matches records against, so it can't be renamed.
    const canRename = canEdit && !option.isSystem;
    // A Quote Stage option's automatic rule (CRM-239): it stays with the option when renamed; deleting turns it off.
    const stageRule = quoteStageRuleOf(option.meta);
    const cannotSetDefault = defaultBlocked && !option.isDefault;

    return (
        <Box
            {...(canEdit ? dragProps : {})}
            sx={{
                display: 'grid',
                gridTemplateColumns: canEdit ? '28px minmax(0, 1fr) auto auto auto' : 'minmax(0, 1fr) auto',
                alignItems: 'center',
                gap: 1.25,
                px: 2,
                py: 0.9,
                borderBottom: '1px solid var(--mui-palette-border-light)',
                backgroundColor: 'var(--mui-palette-background-paper)',
                transition: 'background-color 0.12s, box-shadow 0.12s',
                ...dragSx,
            }}
        >
            {canEdit && (
                <DragHandle disabled={busy} />
            )}
            <Box sx={{ minWidth: 0 }}>
                {canRename ? (
                    <TextField
                        size="small"
                        fullWidth
                        variant="standard"
                        value={label}
                        disabled={busy}
                        onChange={(e) => setLabel(e.target.value)}
                        onBlur={commit}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                            if (e.key === 'Escape') setLabel(option.label);
                        }}
                        slotProps={{ input: { disableUnderline: false, sx: { fontSize: '0.85rem', fontWeight: 600, color: 'var(--mui-palette-text-primary)' } }, htmlInput: { maxLength: 200, 'aria-label': `Name of ${option.label}` } }}
                    />
                ) : (
                    <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--mui-palette-text-primary)' }}>{option.label}</Typography>
                )}
            </Box>
            <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end', minWidth: 0 }}>
                {unsaved && (
                    <Badge tone="unsaved" title="Changed in this session: click Save Changes to apply it">
                        Unsaved
                    </Badge>
                )}
                {option.isDefault && (
                    <Badge tone="custom" title="Pre-selected when a new record is created">
                        Default
                    </Badge>
                )}
                {stageRule && (
                    <Badge tone="shared" title={`${QUOTE_STAGE_RULE_TEXT[stageRule].title} Renaming keeps this rule; deleting the option turns it off.`}>
                        {QUOTE_STAGE_RULE_TEXT[stageRule].badge}
                    </Badge>
                )}
                {option.isSystem && (
                    <Badge tone="locked" icon={<LockOutlinedIcon sx={{ fontSize: 11 }} />} title="Drives CRM business logic: can be reordered or set as the default, but not renamed or deleted.">
                        Locked
                    </Badge>
                )}
            </Box>
            {canEdit && (
                <Tooltip
                    title={
                        option.isDefault
                            ? 'Remove as default (new records show the placeholder)'
                            : cannotSetDefault
                              ? `${option.label} is offered on Activities only, so it can't be the default`
                              : 'Set as default (pre-selected on new records)'
                    }
                    arrow
                >
                    <span>
                        <IconButton
                            size="small"
                            aria-label={option.isDefault ? `Remove ${option.label} as default` : `Set ${option.label} as default`}
                            aria-pressed={option.isDefault}
                            disabled={busy || cannotSetDefault}
                            onClick={() => void onToggleDefault(!option.isDefault)}
                        >
                            {option.isDefault ? (
                                <DefaultBookmarkOnIcon sx={{ fontSize: 19, color: busy ? undefined : 'var(--crm-amber-500)' }} />
                            ) : (
                                <DefaultBookmarkOffIcon sx={{ fontSize: 19 }} />
                            )}
                        </IconButton>
                    </span>
                </Tooltip>
            )}
            {canEdit && (
                <Tooltip
                    title={
                        option.isSystem
                            ? 'Locked options cannot be deleted'
                            : stageRule
                              ? 'Delete permanently: quotations stop moving to it automatically (existing records keep the value, shown as Removed)'
                              : 'Delete permanently (existing records keep the value, shown as Removed)'
                    }
                    arrow
                >
                    <span>
                        <IconButton size="small" aria-label={`Delete ${option.label}`} disabled={option.isSystem || busy} onClick={() => void onDelete()}>
                            <DeleteOutlineOutlinedIcon sx={{ fontSize: 17, color: option.isSystem || busy ? undefined : dangerColor }} />
                        </IconButton>
                    </span>
                </Tooltip>
            )}
            {/* The text this option fills in its form field (e.g. the quotation's Terms & Condition Description). */}
            {descriptionField && (
                <Box
                    // Selecting text here must not start a row drag.
                    onPointerDown={(e) => e.stopPropagation()}
                    sx={{ gridColumn: canEdit ? '2 / -1' : '1 / -1', minWidth: 0, pb: 0.5 }}
                >
                    {canEdit ? (
                        // Keeps bold, italic, underline and lists (CRM-383): the quotation's description starts as written.
                        <FormattedTextInput
                            label={`${descriptionField} for ${option.label}`}
                            value={description}
                            onChange={(text) => {
                                descriptionRef.current = text;
                                setDescription(text);
                            }}
                            onBlur={commitDescription}
                            disabled={busy}
                            placeholder={`Text filled in the ${descriptionField} when ${option.label} is picked…`}
                        />
                    ) : savedDescription ? (
                        <ClampedText sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>{savedDescription}</ClampedText>
                    ) : (
                        <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-muted)' }}>No description</Typography>
                    )}
                </Box>
            )}
        </Box>
    );
}

// ── New dropdown dialog ──────────────────────────────────────────────────────

function CreateCategoryDialog({
    open,
    module,
    configs,
    onClose,
    onCreated,
    notify,
}: {
    open: boolean;
    module: CrmModuleKey;
    configs: FormConfigsPayload;
    onClose: () => void;
    onCreated: (key: string) => void;
    notify: DropdownManagerPanelProps['notify'];
}) {
    const [label, setLabel] = useState('');
    const [options, setOptions] = useState('');
    const [scope, setScope] = useState<'module' | 'shared'>('module');
    const [control, setControl] = useState<{ fieldType: DropdownControlType; isRequired: boolean }>({ fieldType: 'select', isRequired: false });
    // "<Module> only": optionally placed on this module's form.
    const [placeOnForm, setPlaceOnForm] = useState(true);
    const [placement, setPlacement] = useState(() => defaultPlacement(configs, module));
    // "Shared": placed on every checked module's form (the current one pre-checked).
    const [sharedTargets, setSharedTargets] = useState<PlacementTargets>(() => ({ [module]: defaultPlacement(configs, module) }));
    const [saving, setSaving] = useState(false);
    const draft = useConfigDraftActions();

    const targets: PlacementTargets = scope === 'shared' ? sharedTargets : placeOnForm ? { [module]: placement } : {};
    const targetCount = Object.keys(targets).length;
    const targetError = placementError(configs, targets);

    const save = async () => {
        if (!label.trim() || targetError) return;
        setSaving(true);
        try {
            const created = draft.createCategory({
                label: label.trim(),
                module: scope === 'shared' ? 'shared' : module,
                options: options.split('\n').map((o) => o.trim()).filter(Boolean),
            });
            const placed = stageDropdownFields(draft, configs, { label: label.trim(), ...control, categoryKey: created.key }, targets);
            notify(
                `Dropdown '${created.label}' added${placed > 0 ? ` to ${placed} form${placed === 1 ? '' : 's'}` : ''} — click Save Changes to apply it`,
                'info',
            );
            onCreated(created.key);
        } catch (err) {
            notify(errorMessage(err), 'error');
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth={scope === 'shared' ? 'md' : 'sm'} slotProps={{ paper: { sx: { borderRadius: '12px' } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', borderBottom: '1px solid var(--mui-palette-border-main)' }}>New Dropdown</DialogTitle>
            <DialogContent sx={{ pt: '20px !important', display: 'flex', flexDirection: 'column', gap: 2 }}>
                <TextField label="Dropdown name" required size="small" value={label} onChange={(e) => setLabel(e.target.value)} sx={inputSx} slotProps={{ htmlInput: { maxLength: 120 } }} autoFocus />
                <LongTextInput
                    label="Options (one per line)"
                    inputLabel="Options (one per line)"
                    value={options}
                    onChange={setOptions}
                    crmFieldStyle={false}
                    sx={inputSx}
                    placeholder={'North\nSouth\nEast\nWest'}
                />
                <RadioGroup row value={scope} onChange={(e) => setScope(e.target.value as 'module' | 'shared')}>
                    <FormControlLabel value="module" control={<Radio size="small" />} label={<Typography sx={{ fontSize: '0.84rem' }}>{moduleLabel(module)} only</Typography>} />
                    <FormControlLabel value="shared" control={<Radio size="small" />} label={<Typography sx={{ fontSize: '0.84rem' }}>Shared across modules</Typography>} />
                </RadioGroup>

                {/* ── Add to Form(s) ── */}
                <Box sx={{ borderTop: '1px solid var(--mui-palette-border-main)', pt: 2, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                    <Box>
                        <Typography sx={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>Add to Form(s)</Typography>
                        <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)' }}>
                            Places a field named &lsquo;{label.trim() || 'Dropdown name'}&rsquo; that uses this dropdown.
                        </Typography>
                    </Box>
                    {scope === 'module' && (
                        <FormControlLabel
                            sx={{ m: 0 }}
                            control={<Switch size="small" checked={placeOnForm} onChange={(e) => setPlaceOnForm(e.target.checked)} />}
                            label={<Typography sx={{ fontSize: '0.84rem' }}>Place as a field on the {moduleLabel(module)} form</Typography>}
                        />
                    )}
                    {targetCount > 0 && <ControlTypePicker fieldType={control.fieldType} isRequired={control.isRequired} onChange={setControl} />}
                    {scope === 'module' && placeOnForm && <PlacementFields configs={configs} module={module} value={placement} onChange={setPlacement} />}
                    {scope === 'shared' && <ModuleTargetsPicker configs={configs} targets={sharedTargets} onChange={setSharedTargets} />}
                    {scope === 'shared' && targetCount === 0 && (
                        <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)' }}>No form selected: the dropdown is only created (add it to forms later).</Typography>
                    )}
                    {targetError && <Typography sx={{ fontSize: '0.78rem', color: 'var(--crm-red-700)' }}>{targetError}</Typography>}
                </Box>
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid var(--mui-palette-border-main)' }}>
                <Button onClick={onClose} disabled={saving} variant="outlined" sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button onClick={() => void save()} disabled={saving || !label.trim() || Boolean(targetError)} variant="contained" sx={primaryButtonSx}>
                    {targetCount > 0 ? `Add Dropdown to ${targetCount} Form${targetCount === 1 ? '' : 's'}` : 'Add Dropdown'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
