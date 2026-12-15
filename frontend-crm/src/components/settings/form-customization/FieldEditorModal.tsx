'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    MenuItem,
    Radio,
    RadioGroup,
    Switch,
    TextField,
    Typography,
} from '@mui/material';
import { useConfigDraftActions } from './useConfigDraft';
import {
    CRM_MODULE_LABELS,
    CUSTOM_FIELD_TYPES,
    FIELD_TYPE_LABELS,
    RECORD_LINK_TARGETS,
    recordLinkTargetOf,
    sectionKeyFromLabel,
    tabKeyFromLabel,
    type ConfigFieldSize,
    type CrmModuleKey,
    type CustomFieldType,
    type FormConfigsPayload,
    type FormFieldDefinitionDto,
    type SharedFieldDto,
} from '@/types/formConfig.types';
import { groupSections, isBuiltInCountryField, isNeverRequiredField, moduleFields } from '@/utils/formConfig';
import { COUNTRY_OPTIONS, getCountryByCode, type CountryMasterItem } from '@/data/countryMaster';
import { Badge, ConfirmDeleteDialog, errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from './builderUi';
import { useCodedFieldDefaults } from '@/context/CodedFieldDefaultsContext';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { checkTypesFor, fieldCheckProblems, rulesWithChecks, storedFieldChecks, type FieldCheck } from '@/lib/field-checks/fieldChecks';
import { FieldChecksEditor } from './FieldChecksEditor';
import { ModuleTargetsPicker, placementError, type PlacementTargets } from './DropdownPlacement';
import { FormChip, formsPhrase, MakeSharedDialog, SharedFieldFormsList, tabLabelOf, SharedFieldPicker, stageSharedFieldPlacements } from './SharedFieldDialogs';
import { isTempId, makeSharedGroup, sharedFieldPlacements } from './configDraft';
import { fieldPlaces } from './fieldPlaces';
import ShareOutlinedIcon from '@mui/icons-material/ShareOutlined';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';

/**
 * What to store for a field's placeholder / hint: null (= the form's own text) while it's still the form's coded
 * text, so an untouched prefill never becomes an override; '' when the admin cleared it (the form then shows
 * none); otherwise the admin's text.
 */
const storedText = (value: string, coded: string | undefined, saved: string | null | undefined, cleared: boolean): string | null => {
    const text = value.trim();
    if (text) return text === coded?.trim() ? null : text;
    // Empty: blank only if the admin emptied the box (or it was saved blank); an untouched empty box changes nothing.
    return cleared || saved === '' ? '' : (saved ?? null);
};

export interface FieldEditorModalProps {
    open: boolean;
    onClose: () => void;
    module: CrmModuleKey;
    configs: FormConfigsPayload;
    /** Field to edit; omitted → create a custom field. */
    field?: FormFieldDefinitionDto;
    /** Pre-selected tab (and section) when creating. */
    defaultTabKey?: string;
    defaultSectionKey?: string;
    notify: (message: string, severity?: 'success' | 'error' | 'info' | 'warning') => void;
}

const NEW_SECTION = '__new__';
const NEW_TAB = '__new_tab__';
const SIZE_OPTIONS: { value: ConfigFieldSize | ''; label: string }[] = [
    { value: '', label: 'Auto' },
    { value: 'xs', label: 'XS — 140px' },
    { value: 'sm', label: 'SM — 220px' },
    { value: 'md', label: 'MD — 340px' },
    { value: 'lg', label: 'LG — 520px' },
    { value: 'full', label: 'Full row' },
];
const isChoice = (type: string) => type === 'select' || type === 'multiselect';

interface Draft {
    label: string;
    fieldType: CustomFieldType;
    /** A tab key, or NEW_TAB (created with the field, named `newTabLabel`). */
    tabKey: string;
    newTabLabel: string;
    sectionChoice: string;
    newSectionLabel: string;
    fieldSize: ConfigFieldSize | '';
    placeholder: string;
    hint: string;
    defaultValue: string;
    isRequired: boolean;
    isVisibleInForm: boolean;
    isVisibleInDrawer: boolean;
    opensRecordInNewTab: boolean;
    /** "Record link" fields: the module whose records the field holds (CRM-395); fixed once the field exists. */
    linkModule: string;
    optionsMode: 'existing' | 'new';
    dropdownCategoryKey: string;
    newOptions: string;
    /** Form Builder › Validations (CRM-449): the field's checks, in the order they run. */
    checks: FieldCheck[];
    /** Save the checks on the same field of the other forms too (on by default: same field, same behaviour). */
    applyChecksElsewhere: boolean;
    /** Creating: a shared field (CRM-471), placed on this form and on `shareTargets`. */
    shared: boolean;
    /** Creating a shared field: define a new one, or place an existing one (`existingShared`) on this form. */
    sharedSource: 'new' | 'existing';
    /**
     * Creating a shared field: the other forms to place it on too. Editing a shared field: the forms to add it to
     * when Apply is clicked (CRM-531).
     */
    shareTargets: PlacementTargets;
}

/**
 * Create a custom field (label, type, tab, section — existing or new —, size, texts, required / visibility and,
 * for select / multi-select, an existing dropdown or new options), or edit any field. Every field can be moved
 * to any tab or section; core-locked fields stay required and visible.
 * The parent mounts it per edit (with a `key`), so each opening starts from the field's saved values.
 */
export function FieldEditorModal({ open, onClose, module, configs, field, defaultTabKey, defaultSectionKey, notify }: FieldEditorModalProps) {
    const tabs = configs.moduleTabs[module] ?? [];
    const isCreate = !field;
    const locked = Boolean(field?.isCoreLocked);
    // Required can't be switched on for fields that depend on the record (e.g. an activity's Video meeting).
    const neverRequired = Boolean(field?.isSystem && isNeverRequiredField(module, field.fieldKey));
    // The placeholder / hint the hand-built form codes for this built-in field: prefilled when not overridden.
    const coded = useCodedFieldDefaults(field?.isSystem ? field.fieldKey : undefined);

    const initialDraft = (): Draft => ({
        label: field?.label ?? '',
        fieldType: (field?.fieldType as CustomFieldType) ?? 'text',
        tabKey: field?.tabKey ?? defaultTabKey ?? tabs[0]?.key ?? 'overview',
        newTabLabel: '',
        sectionChoice: field?.sectionKey ?? defaultSectionKey ?? NEW_SECTION,
        newSectionLabel: '',
        fieldSize: (field?.fieldSize as ConfigFieldSize | null) ?? '',
        placeholder: field?.placeholder ?? coded.placeholder ?? '',
        hint: field?.hint ?? coded.hint ?? '',
        defaultValue: field?.defaultValue ?? '',
        isRequired: field?.isRequired ?? false,
        isVisibleInForm: field?.isVisibleInForm ?? true,
        isVisibleInDrawer: field?.isVisibleInDrawer ?? true,
        opensRecordInNewTab: field?.opensRecordInNewTab ?? false,
        linkModule: (field && recordLinkTargetOf(field)?.module) ?? '',
        optionsMode: field?.dropdownCategoryKey || !isCreate ? 'existing' : 'new',
        dropdownCategoryKey: field?.dropdownCategoryKey ?? '',
        newOptions: '',
        checks: field ? storedFieldChecks(field) : [],
        applyChecksElsewhere: true,
        shared: false,
        sharedSource: 'new',
        shareTargets: {},
    });

    const [draft, setDraft] = useState<Draft>(initialDraft);
    const staged = useConfigDraftActions();
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [makeSharedOpen, setMakeSharedOpen] = useState(false);
    /** Creating: the existing shared field picked to place on this form. */
    const [existingShared, setExistingShared] = useState<SharedFieldDto | null>(null);
    /** Editing a shared field: the other form whose copy is being removed, and the delete-everywhere confirm. */
    const [removeTarget, setRemoveTarget] = useState<FormFieldDefinitionDto | null>(null);
    const [deleteSharedOpen, setDeleteSharedOpen] = useState(false);
    const [addFormsOpen, setAddFormsOpen] = useState(false);
    const sharedFields = configs.sharedFields ?? [];
    /** Creating: place an existing shared field (its definition is the shared field's; only placement is set here). */
    const placingExisting = isCreate && draft.shared && draft.sharedSource === 'existing';
    /** The shared field this form's copy belongs to (CRM-471), and every form it is on, this one included. */
    const sharedDef = field?.sharedFieldId ? sharedFields.find((f) => f.id === field.sharedFieldId) : undefined;
    const sharedPlacements = useMemo(() => (field?.sharedFieldId ? sharedFieldPlacements(configs, field.sharedFieldId) : []), [configs, field]);
    /** A field that isn't shared: the other forms (and Convert Lead) with the same field, as its "Also on" chips show. */
    const otherPlaces = useMemo(() => (field && !field.sharedFieldId ? fieldPlaces(configs, field) : []), [configs, field]);
    /** Forms that already hold the shared field: they can't be picked again. */
    const sharedLinkedModules = useMemo(() => {
        const placed = field?.sharedFieldId ? sharedPlacements : placingExisting && existingShared ? sharedFieldPlacements(configs, existingShared.id) : [];
        return new Set<string>([module, ...placed.map((f) => f.module), ...otherPlaces.map((p) => p.module)]);
    }, [configs, existingShared, field, module, otherPlaces, placingExisting, sharedPlacements]);
    /** A saved field of one form that can become a shared field (Make shared). */
    const canMakeShared = Boolean(field && !field.isSystem && !field.sharedFieldId && !field.isDeleted && !isTempId(field.id));
    const sameKeyForms = useMemo(() => (canMakeShared && field ? makeSharedGroup(configs, field).group.filter((f) => f.id !== field.id) : []), [canMakeShared, configs, field]);
    /** A custom field on this form alone: it can be shared with other forms right here (made shared on Apply). */
    const canShareOut = canMakeShared && sameKeyForms.length === 0;

    const touched = useRef(new Set<keyof Draft>());
    const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
        touched.current.add(key);
        setDraft((d) => ({ ...d, [key]: value }));
    };

    // The form's coded texts are read in the background; fill them in if they arrive after the editor opened.
    useEffect(() => {
        setDraft((d) => {
            const next = { ...d };
            if (field?.placeholder == null && coded.placeholder && !d.placeholder && !touched.current.has('placeholder')) next.placeholder = coded.placeholder;
            if (field?.hint == null && coded.hint && !d.hint && !touched.current.has('hint')) next.hint = coded.hint;
            return next.placeholder === d.placeholder && next.hint === d.hint ? d : next;
        });
    }, [coded.placeholder, coded.hint, field?.placeholder, field?.hint]);

    /** Helper under a prefilled text box of a built-in field. */
    const codedHelper = (value: string, codedText: string | undefined) => {
        if (!field?.isSystem) return undefined;
        if (!value.trim()) return 'Empty — the form shows no text here';
        if (codedText && value.trim() === codedText.trim()) return "The form's default text — edit or clear it";
        return undefined;
    };

    const sections = useMemo(() => groupSections(moduleFields(configs, module), draft.tabKey), [configs, module, draft.tabKey]);
    // A pre-selected section that isn't on the chosen tab falls back to "new section".
    const sectionChoice = draft.sectionChoice === NEW_SECTION || sections.some((s) => s.sectionKey === draft.sectionChoice) ? draft.sectionChoice : NEW_SECTION;

    const categories = useMemo(
        () => [...configs.categories].sort((a, b) => (a.module === module ? 0 : 1) - (b.module === module ? 0 : 1) || a.label.localeCompare(b.label)),
        [configs.categories, module],
    );

    const fieldType = draft.fieldType;
    const choice = isChoice(fieldType);
    /** A "Record link" field (CRM-395): picks a record of the module chosen below, so it has no default value. */
    const recordLink = fieldType === 'recordlink';
    /** Built-in fields keep their type and dropdown list (they map to fixed columns and system options). */
    const builtIn = Boolean(field?.isSystem);
    /** Address Country: the fixed ISO list; only its default country is configurable. */
    const countryField = Boolean(field && isBuiltInCountryField(field));
    /** An existing custom dropdown field can switch between single select and multi-select chips. */
    const canSwitchChoice = !isCreate && !locked && !builtIn && isChoice(field!.fieldType);
    /** The field's value is another record with a page of its own (CRM-380): it may open that page in a new tab. */
    const linksRecord = Boolean(field?.recordLink);
    const typeOptions: readonly CustomFieldType[] = isCreate ? CUSTOM_FIELD_TYPES : canSwitchChoice ? ['select', 'multiselect'] : [fieldType as CustomFieldType];

    /** The checks this field type offers (a new field's type may change after checks were added). */
    const offeredChecks = useMemo(() => {
        const offered = new Set(checkTypesFor(fieldType));
        return draft.checks.filter((c) => offered.has(c.type));
    }, [draft.checks, fieldType]);
    const savedChecks = useMemo(() => (field ? storedFieldChecks(field) : []), [field]);
    const checksChanged = JSON.stringify(offeredChecks) !== JSON.stringify(savedChecks);
    /** The same field on other forms (same key, type and kind), which can take the same checks. */
    const sameFieldElsewhere = useMemo(
        () =>
            // A shared field's checks are its own on every form: nothing to choose.
            field && !field.sharedFieldId
                ? (Object.keys(configs.fieldsByModule) as CrmModuleKey[])
                      .filter((m) => m !== module)
                      .flatMap((m) => moduleFields(configs, m).filter((f) => f.fieldKey === field.fieldKey && f.fieldType === field.fieldType && f.isSystem === field.isSystem && !f.isDeleted))
                : [],
        [configs, module, field],
    );

    const validate = (): string | null => {
        if (placingExisting && !existingShared) return 'Pick the shared field to add to this form.';
        if (!placingExisting && !draft.label.trim()) return 'Label is required.';
        if (draft.tabKey === NEW_TAB && !draft.newTabLabel.trim()) return 'Enter a name for the new tab.';
        if (sectionChoice === NEW_SECTION && !draft.newSectionLabel.trim()) return 'Enter a name for the new section.';
        if (placingExisting) return placementError(configs, draft.shareTargets) ?? null;
        if (isCreate && fieldType === 'recordlink' && !draft.linkModule) return 'Choose which module this field links to.';
        const checkProblem = fieldCheckProblems(fieldType, offeredChecks)[0];
        if (checkProblem) return `Validations: ${checkProblem.message}`;
        if (isCreate && choice) {
            if (draft.optionsMode === 'existing' && !draft.dropdownCategoryKey) return 'Choose a dropdown for the options.';
            if (draft.optionsMode === 'new' && !draft.newOptions.split('\n').some((o) => o.trim())) return 'Add at least one option.';
        }
        if ((isCreate && draft.shared) || Object.keys(draft.shareTargets).length) {
            const placement = placementError(configs, draft.shareTargets);
            if (placement) return placement;
        }
        return null;
    };

    /** The tab to place the field on: the chosen one, or a new tab staged now (an existing tab of that name is reused). */
    const resolveTab = (): string => {
        if (draft.tabKey !== NEW_TAB) return draft.tabKey;
        const name = draft.newTabLabel.trim();
        const existing = tabs.find((t) => t.label.trim().toLowerCase() === name.toLowerCase());
        return existing ? existing.key : staged.createTab(module, name).key;
    };

    const save = async () => {
        const problem = validate();
        if (problem) {
            setError(problem);
            return;
        }
        setSaving(true);
        setError(null);
        const section = sections.find((s) => s.sectionKey === sectionChoice);
        const sectionLabel = section ? section.sectionLabel : draft.newSectionLabel.trim();
        const sectionKey = section ? section.sectionKey : sectionKeyFromLabel(sectionLabel);
        try {
            const tabKey = resolveTab();
            if (placingExisting && existingShared) {
                // An existing shared field (CRM-531): its definition stays as it is; this form sets where it sits.
                staged.createField({
                    module,
                    label: existingShared.label,
                    fieldType: existingShared.fieldType as CustomFieldType,
                    tabKey,
                    sectionKey,
                    sectionLabel,
                    fieldSize: draft.fieldSize || null,
                    isRequired: draft.isRequired,
                    isVisibleInForm: draft.isVisibleInForm,
                    isVisibleInDrawer: draft.isVisibleInDrawer,
                    sharedFieldId: existingShared.id,
                });
                const others = stageSharedFieldPlacements(staged, configs, existingShared, draft.isRequired, draft.shareTargets);
                notify(`Shared field '${existingShared.label}' added to ${others + 1} form${others ? 's' : ''} — click Save Changes to apply it`, 'info');
            } else if (isCreate && draft.shared) {
                // A shared field (CRM-471): defined once, then placed on this form and the other forms picked.
                const label = draft.label.trim();
                const created = staged.createSharedField({
                    label,
                    fieldType: draft.fieldType,
                    placeholder: draft.placeholder.trim() || undefined,
                    hint: draft.hint.trim() || undefined,
                    defaultValue: recordLink ? undefined : draft.defaultValue.trim() || undefined,
                    ...(choice
                        ? draft.optionsMode === 'existing'
                            ? { dropdownCategoryKey: draft.dropdownCategoryKey }
                            : { newOptions: draft.newOptions.split('\n').map((o) => o.trim()).filter(Boolean) }
                        : {}),
                    ...(recordLink || offeredChecks.length
                        ? { validationRules: { ...(recordLink ? { linkModule: draft.linkModule } : {}), ...(offeredChecks.length ? { checks: offeredChecks } : {}) } }
                        : {}),
                });
                staged.createField({
                    module,
                    label,
                    fieldType: draft.fieldType,
                    tabKey,
                    sectionKey,
                    sectionLabel,
                    fieldSize: draft.fieldSize || null,
                    isRequired: draft.isRequired,
                    isVisibleInForm: draft.isVisibleInForm,
                    isVisibleInDrawer: draft.isVisibleInDrawer,
                    sharedFieldId: created.id,
                });
                const others = stageSharedFieldPlacements(staged, configs, { id: created.id, label, fieldType: draft.fieldType }, draft.isRequired, draft.shareTargets);
                notify(`Shared field '${label}' added to ${others + 1} form${others ? 's' : ''} — click Save Changes to apply it`, 'info');
            } else if (isCreate) {
                const created = staged.createField({
                    module,
                    label: draft.label.trim(),
                    fieldType: draft.fieldType,
                    tabKey,
                    sectionKey,
                    sectionLabel,
                    fieldSize: draft.fieldSize || null,
                    placeholder: draft.placeholder.trim() || undefined,
                    hint: draft.hint.trim() || undefined,
                    defaultValue: recordLink ? undefined : draft.defaultValue.trim() || undefined,
                    isRequired: draft.isRequired,
                    isVisibleInForm: draft.isVisibleInForm,
                    isVisibleInDrawer: draft.isVisibleInDrawer,
                    ...(choice
                        ? draft.optionsMode === 'existing'
                            ? { dropdownCategoryKey: draft.dropdownCategoryKey }
                            : { newOptions: draft.newOptions.split('\n').map((o) => o.trim()).filter(Boolean) }
                        : {}),
                    ...(recordLink || offeredChecks.length
                        ? { validationRules: { ...(recordLink ? { linkModule: draft.linkModule } : {}), ...(offeredChecks.length ? { checks: offeredChecks } : {}) } }
                        : {}),
                });
                notify(`Field '${created.label}' added — click Save Changes to apply it`, 'info');
            } else {
                staged.updateField(field!.id, {
                    label: draft.label.trim(),
                    ...(canSwitchChoice && draft.fieldType !== field!.fieldType ? { fieldType: draft.fieldType as 'select' | 'multiselect' } : {}),
                    tabKey,
                    sectionKey,
                    ...(section ? {} : { sectionLabel }),
                    fieldSize: draft.fieldSize || null,
                    placeholder: storedText(draft.placeholder, coded.placeholder, field!.placeholder, touched.current.has('placeholder')),
                    hint: storedText(draft.hint, coded.hint, field!.hint, touched.current.has('hint')),
                    defaultValue: draft.defaultValue.trim() || null,
                    ...(locked ? {} : { isRequired: draft.isRequired, isVisibleInForm: draft.isVisibleInForm }),
                    isVisibleInDrawer: draft.isVisibleInDrawer,
                    ...(linksRecord ? { opensRecordInNewTab: draft.opensRecordInNewTab } : {}),
                    ...(choice && !builtIn && draft.dropdownCategoryKey && draft.dropdownCategoryKey !== field!.dropdownCategoryKey
                        ? { dropdownCategoryKey: draft.dropdownCategoryKey }
                        : {}),
                    ...(checksChanged ? { validationRules: rulesWithChecks(field!.validationRules, offeredChecks) } : {}),
                });
                // Same field, same checks on the other forms (project rule), unless the admin keeps them to this form.
                if (checksChanged && draft.applyChecksElsewhere) {
                    for (const other of sameFieldElsewhere) staged.updateField(other.id, { validationRules: rulesWithChecks(other.validationRules, offeredChecks) });
                }
                // Shared with more forms from its editor (CRM-531): a one-form custom field becomes a shared field first.
                let added = 0;
                if (Object.keys(draft.shareTargets).length) {
                    const sharedId = field!.sharedFieldId ?? staged.makeShared(field!.id).id;
                    added = stageSharedFieldPlacements(staged, configs, { id: sharedId, label: draft.label.trim(), fieldType: draft.fieldType }, draft.isRequired, draft.shareTargets);
                }
                notify(`'${draft.label.trim()}' updated${added ? ` and added to ${added} more form${added === 1 ? '' : 's'}` : ''} — click Save Changes to apply it`, 'info');
            }
            onClose();
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setSaving(false);
        }
    };

    const label = (text: string) => <Typography sx={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--crm-gray-700)', mb: 0.6 }}>{text}</Typography>;

    return (
        <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="md" slotProps={{ paper: { sx: { borderRadius: '12px' } } }}>
            <DialogTitle sx={{ borderBottom: '1px solid var(--mui-palette-border-main)', display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Typography component="span" sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>
                    {isCreate ? `Add Field — ${CRM_MODULE_LABELS[module]}` : `Edit Field — ${field!.label}`}
                </Typography>
                {locked && <Badge tone="locked">Locked</Badge>}
                {field && (
                    // Read-only backend key, for tracing a field in the API / database when debugging.
                    <Box
                        title="Backend key (read-only)"
                        sx={{ ml: 'auto', display: 'inline-flex', alignItems: 'center', gap: 0.75, minWidth: 0, maxWidth: '100%' }}
                    >
                        <Typography component="span" sx={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--mui-palette-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', flexShrink: 0 }}>
                            Key
                        </Typography>
                        <Typography
                            component="code"
                            sx={{
                                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                                fontSize: '0.75rem',
                                color: 'var(--mui-palette-text-secondary)',
                                backgroundColor: 'var(--mui-palette-background-subtle)',
                                border: '1px solid var(--mui-palette-border-main)',
                                borderRadius: '6px',
                                px: 0.75,
                                py: 0.25,
                                userSelect: 'all',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                            }}
                        >
                            {field.isSystem ? field.fieldKey : `customFields.${field.fieldKey}`}
                        </Typography>
                    </Box>
                )}
            </DialogTitle>
            <DialogContent sx={{ pt: '20px !important' }}>
                {error && (
                    <Alert severity="error" sx={{ mb: 2, borderRadius: '8px' }}>
                        {error}
                    </Alert>
                )}
                {locked && (
                    <Alert severity="info" sx={{ mb: 2, borderRadius: '8px', fontSize: '0.8rem' }}>
                        This field is locked: it always stays required and visible, and cannot be deleted.
                    </Alert>
                )}
                {isCreate && (
                    <Box sx={{ mb: 2.5, p: 2, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                        <FormControlLabel
                            sx={{ m: 0 }}
                            control={<Switch size="small" checked={draft.shared} onChange={(e) => set('shared', e.target.checked)} />}
                            label={<Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--mui-palette-text-primary)' }}>Shared field</Typography>}
                        />
                        <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25 }}>
                            Define it once and place it on several forms. Its label, type, options, texts and validations stay the same everywhere; each
                            form sets where it sits, its width, Required and visibility.
                        </Typography>
                        {draft.shared && (
                            <Box sx={{ mt: 1.5, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                                <RadioGroup
                                    row
                                    value={draft.sharedSource}
                                    onChange={(e) => {
                                        set('sharedSource', e.target.value as Draft['sharedSource']);
                                        set('shareTargets', {});
                                    }}
                                >
                                    <FormControlLabel value="new" control={<Radio size="small" />} label={<Typography sx={{ fontSize: '0.82rem' }}>Create a new shared field</Typography>} />
                                    <FormControlLabel
                                        value="existing"
                                        control={<Radio size="small" />}
                                        label={<Typography sx={{ fontSize: '0.82rem' }}>Use an existing shared field ({sharedFields.length})</Typography>}
                                    />
                                </RadioGroup>
                                {placingExisting && (
                                    <>
                                        <SharedFieldPicker
                                            configs={configs}
                                            module={module}
                                            value={existingShared}
                                            onChange={(picked) => {
                                                setExistingShared(picked);
                                                set('shareTargets', {});
                                            }}
                                        />
                                        {existingShared && (
                                            <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)' }}>
                                                {FIELD_TYPE_LABELS[existingShared.fieldType] ?? existingShared.fieldType}
                                                {(() => {
                                                    const forms = sharedFieldPlacements(configs, existingShared.id);
                                                    return forms.length ? `, on ${formsPhrase(forms)}` : ', not on any form yet';
                                                })()}
                                                . Its name, type, options, texts and validations are the shared field&apos;s: edit them from any form it is on.
                                            </Typography>
                                        )}
                                    </>
                                )}
                            </Box>
                        )}
                    </Box>
                )}

                {field?.sharedFieldId && (
                    <Box sx={{ mb: 2.5, p: 2, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.25 }}>
                            <ShareOutlinedIcon sx={{ fontSize: 17, color: 'var(--crm-text-blue-600)' }} />
                            <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--mui-palette-text-primary)' }}>
                                Shared field · on {sharedPlacements.length} form{sharedPlacements.length === 1 ? '' : 's'}
                            </Typography>
                        </Box>
                        <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', mb: 1.25 }}>
                            Its label, type, options, placeholder, hint, default value and validations change on every form it is on. Tab, section, width,
                            Required and visibility are each form&apos;s own.
                        </Typography>
                        <SharedFieldFormsList configs={configs} placements={sharedPlacements} currentId={field.id} canEdit={!saving} onRemove={setRemoveTarget} />
                    </Box>
                )}

                {field && !field.sharedFieldId && (
                    <Box sx={{ mb: 2.5, p: 2, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.25 }}>
                            <ShareOutlinedIcon sx={{ fontSize: 17, color: 'var(--mui-palette-text-muted)' }} />
                            <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--mui-palette-text-primary)' }}>
                                {otherPlaces.length ? `On ${otherPlaces.length + 1} forms` : 'Only on this form'}
                            </Typography>
                        </Box>
                        <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', mb: 1.25 }}>
                            {builtIn
                                ? otherPlaces.length
                                    ? "A built-in field, on every form below with the same name and stored value. Each form keeps its own label and settings, and built-in fields can't be added to other forms."
                                    : "A built-in field of this form. Built-in fields can't be added to other forms."
                                : sameKeyForms.length
                                  ? 'The same field (same key and value) is on the forms below, but each keeps its own label and settings. Make it one shared field to keep them the same and add it to more forms.'
                                  : canShareOut
                                    ? 'Share it to place the same field on other forms: its label, type, options, texts and validations then stay the same everywhere.'
                                    : 'Save the new field first (Save Changes), then share it with other forms from here.'}
                        </Typography>
                        <Box sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '8px', overflow: 'hidden', backgroundColor: 'var(--mui-palette-background-paper)' }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', px: 1.5, py: 0.75, minHeight: 40 }}>
                                <FormChip module={module} />
                                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', flex: '1 1 160px', minWidth: 0, overflowWrap: 'anywhere' }}>
                                    {tabLabelOf(configs, field)} › {field.sectionLabel}
                                </Typography>
                                <Badge tone="shared">This form</Badge>
                            </Box>
                            {otherPlaces.map((p) => (
                                <Box key={p.key} sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', px: 1.5, py: 0.75, minHeight: 40, borderTop: '1px solid var(--mui-palette-border-light)' }}>
                                    <FormChip module={p.module === 'convert' ? 'leads' : p.module} label={p.name} />
                                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', flex: '1 1 160px', minWidth: 0, overflowWrap: 'anywhere' }}>
                                        {p.location}
                                        {p.otherLabel ? ` · labelled '${p.otherLabel}'` : ''}
                                    </Typography>
                                    {p.hidden && <Badge tone="neutral">Hidden on form</Badge>}
                                </Box>
                            ))}
                        </Box>
                        {sameKeyForms.length > 0 && (
                            <Button size="small" variant="outlined" startIcon={<ShareOutlinedIcon />} onClick={() => setMakeSharedOpen(true)} disabled={saving} sx={{ ...secondaryButtonSx, mt: 1.25 }}>
                                Make Shared
                            </Button>
                        )}
                    </Box>
                )}

                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
                    {!placingExisting && (
                    <>
                    <Box>
                        {label('Label *')}
                        <TextField size="small" fullWidth value={draft.label} onChange={(e) => set('label', e.target.value)} sx={inputSx} slotProps={{ htmlInput: { maxLength: 120 } }} autoFocus />
                    </Box>
                    <Box>
                        {label('Control Type')}
                        <TextField
                            select
                            size="small"
                            fullWidth
                            value={fieldType}
                            disabled={!isCreate && !canSwitchChoice}
                            onChange={(e) => set('fieldType', e.target.value as CustomFieldType)}
                            sx={inputSx}
                            helperText={canSwitchChoice ? 'Existing values are kept (a multi-select keeps its first pick when made single).' : undefined}
                        >
                            {typeOptions.map((t) => (
                                <MenuItem key={t} value={t} sx={{ fontSize: '0.85rem' }}>
                                    {FIELD_TYPE_LABELS[t]}
                                </MenuItem>
                            ))}
                        </TextField>
                    </Box>

                    </>
                    )}

                    {recordLink && !placingExisting && (
                        <Box>
                            {label(isCreate ? 'Links To *' : 'Links To')}
                            <TextField
                                select
                                size="small"
                                fullWidth
                                value={draft.linkModule}
                                disabled={!isCreate}
                                onChange={(e) => set('linkModule', e.target.value)}
                                sx={inputSx}
                                helperText={
                                    isCreate
                                        ? "Users pick one of this module's records; a click on it opens the record. Can't be changed later."
                                        : 'Fixed: the values stored are records of this module.'
                                }
                                slotProps={{ select: { displayEmpty: true } }}
                            >
                                <MenuItem value="" disabled sx={{ fontSize: '0.85rem' }}>
                                    Choose a module
                                </MenuItem>
                                {RECORD_LINK_TARGETS.map((t) => (
                                    <MenuItem key={t.module} value={t.module} sx={{ fontSize: '0.85rem' }}>
                                        {t.moduleLabel}
                                    </MenuItem>
                                ))}
                            </TextField>
                        </Box>
                    )}

                    <Box>
                        {label('Form Tab')}
                        <TextField select size="small" fullWidth value={draft.tabKey} onChange={(e) => set('tabKey', e.target.value)} sx={inputSx}>
                            {tabs.map((t) => (
                                <MenuItem key={t.key} value={t.key} sx={{ fontSize: '0.85rem' }}>
                                    {t.label}
                                </MenuItem>
                            ))}
                            {(
                                <MenuItem value={NEW_TAB} sx={{ fontSize: '0.85rem', color: 'var(--crm-text-blue-600)', fontWeight: 600 }}>
                                    + New tab…
                                </MenuItem>
                            )}
                        </TextField>
                        {draft.tabKey === NEW_TAB && (
                            <TextField
                                size="small"
                                fullWidth
                                autoFocus
                                value={draft.newTabLabel}
                                onChange={(e) => set('newTabLabel', e.target.value)}
                                placeholder="New tab name, e.g. Compliance & Legal"
                                sx={{ ...inputSx, mt: 1 }}
                                helperText={draft.newTabLabel.trim() ? `Tab key: ${tabKeyFromLabel(draft.newTabLabel)}` : 'The tab appears on the form once it has a field.'}
                                slotProps={{ htmlInput: { maxLength: 60, 'aria-label': 'New tab name' } }}
                            />
                        )}
                    </Box>
                    <Box>
                        {label('Section')}
                        <TextField select size="small" fullWidth value={sectionChoice} onChange={(e) => set('sectionChoice', e.target.value)} sx={inputSx}>
                            {sections.map((s) => (
                                <MenuItem key={s.sectionKey} value={s.sectionKey} sx={{ fontSize: '0.85rem' }}>
                                    {s.sectionLabel}
                                </MenuItem>
                            ))}
                            {(
                                <MenuItem value={NEW_SECTION} sx={{ fontSize: '0.85rem', color: 'var(--crm-text-blue-600)', fontWeight: 600 }}>
                                    + New section…
                                </MenuItem>
                            )}
                        </TextField>
                    </Box>
                    {sectionChoice === NEW_SECTION && (
                        <Box sx={{ gridColumn: '1 / -1' }}>
                            {label('New section name *')}
                            <TextField
                                size="small"
                                fullWidth
                                value={draft.newSectionLabel}
                                onChange={(e) => set('newSectionLabel', e.target.value)}
                                placeholder="e.g. REGIONAL DETAILS"
                                sx={inputSx}
                                slotProps={{ htmlInput: { maxLength: 120 } }}
                            />
                        </Box>
                    )}

                    <Box>
                        {label('Width')}
                        <TextField select size="small" fullWidth value={draft.fieldSize} onChange={(e) => set('fieldSize', e.target.value as ConfigFieldSize | '')} sx={inputSx}>
                            {SIZE_OPTIONS.map((o) => (
                                <MenuItem key={o.value || 'auto'} value={o.value} sx={{ fontSize: '0.85rem' }}>
                                    {o.label}
                                </MenuItem>
                            ))}
                        </TextField>
                    </Box>
                    {!placingExisting && (
                    <>
                    <Box>
                        {label('Placeholder')}
                        <TextField
                            size="small"
                            fullWidth
                            value={draft.placeholder}
                            onChange={(e) => set('placeholder', e.target.value)}
                            placeholder="Text shown inside the empty input"
                            helperText={codedHelper(draft.placeholder, coded.placeholder)}
                            sx={inputSx}
                            slotProps={{ htmlInput: { maxLength: 200 } }}
                        />
                    </Box>
                    <Box>
                        {label('Hint')}
                        <TextField
                            size="small"
                            fullWidth
                            value={draft.hint}
                            onChange={(e) => set('hint', e.target.value)}
                            placeholder="Short helper text beside the label"
                            helperText={codedHelper(draft.hint, coded.hint)}
                            sx={inputSx}
                            slotProps={{ htmlInput: { maxLength: 200 } }}
                        />
                    </Box>
                    {countryField ? (
                        <Box>
                            {label('Default Country')}
                            <Autocomplete<CountryMasterItem>
                                size="small"
                                options={COUNTRY_OPTIONS as CountryMasterItem[]}
                                value={getCountryByCode(draft.defaultValue) ?? null}
                                onChange={(_, c) => set('defaultValue', c?.iso2Code ?? '')}
                                getOptionLabel={(c) => c.countryName}
                                getOptionKey={(c) => c.iso2Code}
                                isOptionEqualToValue={(a, b) => a.iso2Code === b.iso2Code}
                                renderInput={(params) => (
                                    <TextField {...params} placeholder="No default (form's own)" sx={inputSx} helperText="Pre-selected on new records" />
                                )}
                            />
                        </Box>
                    ) : recordLink ? null : (
                        <Box>
                            {label('Default Value')}
                            <TextField
                                size="small"
                                fullWidth
                                value={draft.defaultValue}
                                onChange={(e) => set('defaultValue', e.target.value)}
                                placeholder={
                                    fieldType === 'checkbox' ? 'true / false' : fieldType === 'multiselect' ? 'Comma-separated values' : fieldType === 'date' ? 'YYYY-MM-DD or "today"' : 'Pre-filled on new records'
                                }
                                sx={inputSx}
                                slotProps={{ htmlInput: { maxLength: 500 } }}
                            />
                        </Box>
                    )}
                    </>
                    )}
                </Box>

                {countryField && (
                    <Alert severity="info" sx={{ mt: 2.5, borderRadius: '8px', fontSize: '0.8rem' }}>
                        Countries come from the fixed ISO country list, so options can&apos;t be added or removed here. Pick the
                        default country above.
                    </Alert>
                )}

                {choice && !countryField && !placingExisting && (
                    <Box sx={{ mt: 2.5, p: 2, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                        <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--mui-palette-text-primary)', mb: 1 }}>Dropdown Options</Typography>
                        {isCreate && (
                            <RadioGroup row value={draft.optionsMode} onChange={(e) => set('optionsMode', e.target.value as Draft['optionsMode'])} sx={{ mb: 1 }}>
                                <FormControlLabel value="new" control={<Radio size="small" />} label={<Typography sx={{ fontSize: '0.82rem' }}>Create new options</Typography>} />
                                <FormControlLabel value="existing" control={<Radio size="small" />} label={<Typography sx={{ fontSize: '0.82rem' }}>Use an existing dropdown</Typography>} />
                            </RadioGroup>
                        )}
                        {draft.optionsMode === 'existing' || !isCreate ? (
                            <TextField
                                select
                                size="small"
                                fullWidth
                                value={draft.dropdownCategoryKey}
                                onChange={(e) => set('dropdownCategoryKey', e.target.value)}
                                disabled={builtIn}
                                helperText={builtIn ? "Built-in fields keep their dropdown. Edit its options under Dropdowns." : undefined}
                                sx={inputSx}
                                label="Dropdown"
                            >
                                {categories.map((c) => (
                                    <MenuItem key={c.key} value={c.key} sx={{ fontSize: '0.85rem' }}>
                                        {c.label}
                                        <Typography component="span" sx={{ ml: 1, fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)' }}>
                                            {c.module === 'shared' ? 'Shared' : CRM_MODULE_LABELS[c.module as CrmModuleKey]} • {c.options.filter((o) => o.isActive).length} options
                                        </Typography>
                                    </MenuItem>
                                ))}
                            </TextField>
                        ) : (
                            <LongTextInput
                                label="Options"
                                value={draft.newOptions}
                                onChange={(v) => set('newOptions', v)}
                                placeholder={'One option per line\ne.g.\nNorth\nSouth'}
                                crmFieldStyle={false}
                                sx={inputSx}
                                helperText="A new dropdown is created for this field; manage it later under Dropdowns."
                            />
                        )}
                    </Box>
                )}

                {((isCreate && draft.shared && (!placingExisting || existingShared)) || field?.sharedFieldId || canShareOut) && (
                    <Box sx={{ mt: 2.5, p: 2, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                        {isCreate || addFormsOpen ? (
                            <>
                                <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--mui-palette-text-primary)', mb: 0.25 }}>
                                    {isCreate ? 'Also add it to' : field?.sharedFieldId ? 'Add it to more forms' : 'Share it with'}
                                </Typography>
                                <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', mb: 0.75 }}>
                                    {canShareOut ? 'On Apply it becomes a shared field and is placed on the forms picked. ' : ''}
                                    Each form picked gets it with this form&apos;s Required setting; change Required on that form&apos;s Form Fields tab.
                                </Typography>
                                <ModuleTargetsPicker
                                    configs={configs}
                                    targets={draft.shareTargets}
                                    onChange={(next) => set('shareTargets', next)}
                                    linkedModules={sharedLinkedModules}
                                    linkedReason="The shared field is on this form already"
                                    linkedBadge="On form"
                                />
                            </>
                        ) : (
                            <Button size="small" variant="outlined" startIcon={<AddRoundedIcon />} onClick={() => setAddFormsOpen(true)} disabled={saving} sx={secondaryButtonSx}>
                                {field?.sharedFieldId ? 'Add to More Forms' : 'Share with Other Forms'}
                            </Button>
                        )}
                    </Box>
                )}

                {!placingExisting && (
                    <FieldChecksEditor
                        field={{ fieldKey: field?.fieldKey ?? '', fieldType, isSystem: builtIn, label: draft.label.trim() }}
                        checks={offeredChecks}
                        onChange={(checks) => set('checks', checks)}
                        sameFieldElsewhere={[...new Set(sameFieldElsewhere.map((f) => CRM_MODULE_LABELS[f.module as CrmModuleKey]))]}
                        applyElsewhere={draft.applyChecksElsewhere}
                        onApplyElsewhereChange={(apply) => set('applyChecksElsewhere', apply)}
                    />
                )}

                <Box sx={{ mt: 2.5, display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                    <FormControlLabel
                        control={<Switch size="small" checked={locked ? true : neverRequired ? false : draft.isRequired} disabled={locked || neverRequired} onChange={(e) => set('isRequired', e.target.checked)} />}
                        label={<Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-gray-700)' }}>Required</Typography>}
                        title={neverRequired ? "Can't be required: it depends on the activity's type and the owner's company calendar." : undefined}
                    />
                    <FormControlLabel
                        control={<Switch size="small" checked={locked ? true : draft.isVisibleInForm} disabled={locked} onChange={(e) => set('isVisibleInForm', e.target.checked)} />}
                        label={<Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-gray-700)' }}>Visible in Form</Typography>}
                    />
                    <FormControlLabel
                        control={<Switch size="small" checked={draft.isVisibleInDrawer} onChange={(e) => set('isVisibleInDrawer', e.target.checked)} />}
                        label={<Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-gray-700)' }}>Visible in Drawer</Typography>}
                    />
                    {linksRecord && (
                        <FormControlLabel
                            control={<Switch size="small" checked={draft.opensRecordInNewTab} onChange={(e) => set('opensRecordInNewTab', e.target.checked)} />}
                            label={<Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-gray-700)' }}>Open linked record in new tab</Typography>}
                            title="A click on this field's value, in the list, the drawer or the record page, opens the record it links to in a new tab."
                        />
                    )}
                </Box>
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid var(--mui-palette-border-main)', flexWrap: 'wrap', gap: 1 }}>
                {field?.sharedFieldId && sharedDef && (
                    <Button
                        onClick={() => setDeleteSharedOpen(true)}
                        disabled={saving}
                        variant="outlined"
                        startIcon={<DeleteOutlineOutlinedIcon />}
                        sx={{
                            ...secondaryButtonSx,
                            mr: 'auto',
                            '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
                        }}
                        title="Delete the shared field and take it off every form it is on"
                    >
                        Delete Shared Field
                    </Button>
                )}
                <Button onClick={onClose} disabled={saving} variant="outlined" sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button onClick={() => void save()} disabled={saving} variant="contained" sx={primaryButtonSx}>
                    {isCreate ? (draft.shared ? 'Add Shared Field' : 'Add Field') : 'Apply'}
                </Button>
            </DialogActions>
            {makeSharedOpen && field && <MakeSharedDialog configs={configs} field={field} onClose={() => setMakeSharedOpen(false)} onDone={onClose} notify={notify} />}

            <ConfirmDeleteDialog
                open={Boolean(removeTarget)}
                title={`Remove '${removeTarget?.label ?? ''}' from the ${removeTarget ? CRM_MODULE_LABELS[removeTarget.module] : ''} form?`}
                confirmLabel="Remove"
                onClose={() => setRemoveTarget(null)}
                onConfirm={() => {
                    const target = removeTarget;
                    setRemoveTarget(null);
                    if (!target) return;
                    try {
                        staged.deleteField(target.id);
                        notify(`'${target.label}' removed from the ${CRM_MODULE_LABELS[target.module]} form — click Save Changes to apply it`, 'info');
                    } catch (err) {
                        setError(errorMessage(err));
                    }
                }}
            >
                <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-600)' }}>
                    The shared field stays on its other forms and can be added back later. Values already saved on records stay as they are.
                </Typography>
            </ConfirmDeleteDialog>

            <ConfirmDeleteDialog
                open={deleteSharedOpen}
                title={`Delete the shared field '${sharedDef?.label ?? ''}'?`}
                confirmLabel="Delete Shared Field"
                onClose={() => setDeleteSharedOpen(false)}
                onConfirm={() => {
                    setDeleteSharedOpen(false);
                    if (!sharedDef) return;
                    try {
                        staged.deleteSharedField(sharedDef.id);
                        notify(`Shared field '${sharedDef.label}' deleted — click Save Changes to apply it`, 'info');
                        onClose();
                    } catch (err) {
                        setError(errorMessage(err));
                    }
                }}
            >
                <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-600)' }}>
                    It is taken off every form it is on: {formsPhrase(sharedPlacements)}. Values already saved on records stay as they are but are no
                    longer shown.
                </Typography>
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>The deletion is applied when you click Save Changes.</Typography>
            </ConfirmDeleteDialog>
        </Dialog>
    );
}
