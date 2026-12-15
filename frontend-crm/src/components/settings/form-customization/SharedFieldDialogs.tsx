'use client';

import React, { useMemo, useState } from 'react';
import {
    Autocomplete,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    Radio,
    RadioGroup,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import RemoveCircleOutlineRoundedIcon from '@mui/icons-material/RemoveCircleOutlineRounded';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import {
    CRM_MODULE_LABELS,
    FIELD_TYPE_LABELS,
    type CrmModuleKey,
    type CustomFieldType,
    type FormConfigsPayload,
    type FormFieldDefinitionDto,
    type SharedFieldDto,
} from '@/types/formConfig.types';
import { activeFieldChecks } from '@/lib/field-checks/fieldChecks';
import { getModuleColor } from '@/theme/moduleColors';
import { findCategoryByKey, makeSharedGroup, sharedFieldPlacements } from './configDraft';
import { useConfigDraftActions, useHasUnsavedChanges, type ConfigDraftActions } from './useConfigDraft';
import { resolvePlacement, type Placement, type PlacementTargets } from './DropdownPlacement';
import { Badge, errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from './builderUi';

export type Notify = (message: string, severity?: 'success' | 'error' | 'info' | 'warning') => void;

/** Shared fields (CRM-471, managed in the field editor since CRM-531): the pieces that place, list and convert them. */

export const tabLabelOf = (configs: FormConfigsPayload, field: FormFieldDefinitionDto) =>
    configs.moduleTabs[field.module]?.find((t) => t.key === field.tabKey)?.label ?? field.tabLabel ?? field.tabKey;

/** "Leads, Opportunities". */
export const formsPhrase = (fields: FormFieldDefinitionDto[]) => fields.map((f) => CRM_MODULE_LABELS[f.module]).join(', ');

/**
 * Stages the shared field on each target form (one copy per form). Every placement is checked before anything is
 * staged, so an invalid row doesn't leave half the forms added. Returns the number of forms.
 */
export function stageSharedFieldPlacements(
    draft: ConfigDraftActions,
    configs: FormConfigsPayload,
    shared: Pick<SharedFieldDto, 'id' | 'label' | 'fieldType'>,
    isRequired: boolean,
    targets: PlacementTargets,
): number {
    const resolved = (Object.entries(targets) as [CrmModuleKey, Placement][]).map(([module, p]) => {
        const r = resolvePlacement(configs, module, p);
        if (typeof r === 'string') throw new Error(r);
        return { module, ...r };
    });
    for (const target of resolved) {
        // A new tab is staged first; the field then carries its key and name.
        const tab = target.newTabLabel ? draft.createTab(target.module, target.newTabLabel) : undefined;
        draft.createField({
            module: target.module,
            label: shared.label,
            fieldType: shared.fieldType as CustomFieldType,
            tabKey: tab?.key ?? target.tabKey,
            ...(tab ? { tabLabel: tab.label } : {}),
            sectionKey: target.sectionKey,
            sectionLabel: target.sectionLabel,
            isRequired,
            sharedFieldId: shared.id,
        });
    }
    return resolved.length;
}

/** A form's name in its module tint (the forms a shared field is on). */
export function FormChip({ module, hidden, title, label }: { module: CrmModuleKey; hidden?: boolean; title?: string; /** Shown instead of the module's name (e.g. Convert Lead). */ label?: string }) {
    const color = getModuleColor(module);
    return (
        <Tooltip title={title ?? ''} arrow>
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
                    opacity: hidden ? 0.65 : 1,
                }}
            >
                <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: color.main, flexShrink: 0 }} />
                {label ?? CRM_MODULE_LABELS[module]}
                {hidden && <VisibilityOffOutlinedIcon sx={{ fontSize: 11 }} />}
            </Box>
        </Tooltip>
    );
}

// ── Dialogs ──────────────────────────────────────────────────────────────────

/** The shared fields an admin can place on a form (Add Field › Shared field › Use an existing one). */
export function SharedFieldPicker({
    configs,
    module,
    value,
    onChange,
}: {
    configs: FormConfigsPayload;
    module: CrmModuleKey;
    value: SharedFieldDto | null;
    onChange: (value: SharedFieldDto | null) => void;
}) {
    const options = configs.sharedFields ?? [];
    const onForm = (f: SharedFieldDto) => sharedFieldPlacements(configs, f.id).some((p) => p.module === module);
    return (
        <Autocomplete<SharedFieldDto>
            size="small"
            options={options}
            value={value}
            onChange={(_, picked) => onChange(picked)}
            getOptionLabel={(f) => f.label}
            getOptionDisabled={onForm}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            noOptionsText="No shared fields yet"
            renderOption={(props, f) => {
                const { key, ...rest } = props as React.HTMLAttributes<HTMLLIElement> & { key: string };
                const forms = sharedFieldPlacements(configs, f.id);
                return (
                    <Box component="li" key={key} {...rest} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start !important', gap: 0.25 }}>
                        <Typography sx={{ fontSize: '0.85rem', fontWeight: 600 }}>
                            {f.label}
                            <Typography component="span" sx={{ ml: 1, fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)' }}>
                                {FIELD_TYPE_LABELS[f.fieldType] ?? f.fieldType}
                                {onForm(f) ? ' · already on this form' : ''}
                            </Typography>
                        </Typography>
                        <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>{forms.length ? `On ${formsPhrase(forms)}` : 'Not on any form yet'}</Typography>
                    </Box>
                );
            }}
            renderInput={(params) => <TextField {...params} label="Shared field" placeholder="Search shared fields…" sx={inputSx} />}
        />
    );
}

/**
 * The forms a shared field is on (Edit Field of a shared field): where it sits on each, that form's Required and
 * visibility, and Remove for the other forms (this form's copy is removed from its row on the Form Fields tab).
 */
export function SharedFieldFormsList({
    configs,
    placements,
    currentId,
    canEdit,
    onRemove,
}: {
    configs: FormConfigsPayload;
    placements: FormFieldDefinitionDto[];
    /** This form's copy. */
    currentId: string;
    canEdit: boolean;
    onRemove: (field: FormFieldDefinitionDto) => void;
}) {
    return (
        <Box sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '8px', overflow: 'hidden', backgroundColor: 'var(--mui-palette-background-paper)' }}>
            {placements.map((f, i) => (
                <SharedFieldFormRow key={f.id} field={f} configs={configs} first={i === 0} current={f.id === currentId} canEdit={canEdit} onRemove={() => onRemove(f)} />
            ))}
        </Box>
    );
}

function SharedFieldFormRow({
    field,
    configs,
    first,
    current,
    canEdit,
    onRemove,
}: {
    field: FormFieldDefinitionDto;
    configs: FormConfigsPayload;
    first: boolean;
    current: boolean;
    canEdit: boolean;
    onRemove: () => void;
}) {
    const unsaved = useHasUnsavedChanges(field.id);
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', px: 1.5, py: 0.75, minHeight: 40, borderTop: first ? 'none' : '1px solid var(--mui-palette-border-light)' }}>
            <FormChip module={field.module} />
            <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', flex: '1 1 160px', minWidth: 0, overflowWrap: 'anywhere' }}>
                {tabLabelOf(configs, field)} › {field.sectionLabel}
            </Typography>
            <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                {current && <Badge tone="shared">This form</Badge>}
                {field.isRequired && <Badge tone="active">Required</Badge>}
                {!field.isVisibleInForm && <Badge tone="neutral">Hidden on form</Badge>}
                {unsaved && <Badge tone="unsaved">Unsaved</Badge>}
            </Box>
            {canEdit && !current && (
                <Button
                    size="small"
                    variant="outlined"
                    startIcon={<RemoveCircleOutlineRoundedIcon />}
                    onClick={onRemove}
                    sx={{ ...secondaryButtonSx, py: 0.2, '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' } }}
                >
                    Remove
                </Button>
            )}
        </Box>
    );
}

/**
 * Makes a field and the same field on other forms one shared field. The admin picks whose settings (name, type,
 * options, texts, validations) every form takes; fields of another kind of input stay separate.
 */
export function MakeSharedDialog({
    configs,
    field,
    onClose,
    onDone,
    notify,
}: {
    configs: FormConfigsPayload;
    /** The field the admin started from (its settings are offered first). */
    field: FormFieldDefinitionDto;
    onClose: () => void;
    onDone?: () => void;
    notify: Notify;
}) {
    const draft = useConfigDraftActions();
    const candidates = useMemo(() => makeSharedGroup(configs, field).group, [configs, field]);
    const [sourceId, setSourceId] = useState(field.id);
    const source = candidates.find((f) => f.id === sourceId) ?? field;
    const { group, leftOut } = useMemo(() => makeSharedGroup(configs, source), [configs, source]);

    const describe = (f: FormFieldDefinitionDto) => {
        const dropdown = f.dropdownCategoryKey ? findCategoryByKey(configs, f.dropdownCategoryKey)?.label : undefined;
        const checks = activeFieldChecks(f).length;
        return [
            FIELD_TYPE_LABELS[f.fieldType] ?? f.fieldType,
            dropdown && `options from '${dropdown}'`,
            f.hint && `hint '${f.hint}'`,
            f.defaultValue && `default '${f.defaultValue}'`,
            checks > 0 && `${checks} check${checks === 1 ? '' : 's'}`,
        ]
            .filter(Boolean)
            .join(' · ');
    };

    const save = () => {
        try {
            draft.makeShared(source.id);
            notify(`'${source.label}' is now a shared field on ${group.length} form${group.length === 1 ? '' : 's'} — click Save Changes to apply it`, 'info');
            onDone?.();
            onClose();
        } catch (err) {
            notify(errorMessage(err), 'error');
        }
    };

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="sm" slotProps={{ paper: { sx: { borderRadius: '12px', m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: undefined } } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', borderBottom: '1px solid var(--mui-palette-border-main)' }}>
                Make &lsquo;{field.label}&rsquo; a Shared Field
            </DialogTitle>
            <DialogContent sx={{ pt: '20px !important', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <Typography sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-600)' }}>
                    {group.length > 1
                        ? `The same field on ${formsPhrase(group)} becomes one shared field. Every form takes the name, type, options, texts and validations of the one you pick; where it sits, its width, Required and visibility stay each form's own. Saved values stay as they are.`
                        : 'The field becomes a shared field you can add to other forms. Where it sits, its width, Required and visibility stay each form’s own.'}
                </Typography>
                {candidates.length > 1 && (
                    <Box>
                        <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--mui-palette-text-primary)', mb: 0.5 }}>Keep the settings of</Typography>
                        <RadioGroup value={source.id} onChange={(e) => setSourceId(e.target.value)}>
                            {candidates.map((f) => (
                                <FormControlLabel
                                    key={f.id}
                                    value={f.id}
                                    sx={{ alignItems: 'flex-start', m: 0, py: 0.25 }}
                                    control={<Radio size="small" sx={{ mt: -0.5 }} />}
                                    label={
                                        <Box sx={{ minWidth: 0 }}>
                                            <Typography sx={{ fontSize: '0.84rem', fontWeight: 600 }}>
                                                {CRM_MODULE_LABELS[f.module]} — {f.label}
                                            </Typography>
                                            <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{describe(f)}</Typography>
                                        </Box>
                                    }
                                />
                            ))}
                        </RadioGroup>
                    </Box>
                )}
                {leftOut.length > 0 && (
                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--crm-amber-700)' }}>
                        Stays separate (another kind of input, so its values can&apos;t be shared):{' '}
                        {leftOut.map((f) => `${CRM_MODULE_LABELS[f.module]} — ${f.label} (${FIELD_TYPE_LABELS[f.fieldType] ?? f.fieldType})`).join(', ')}
                    </Typography>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid var(--mui-palette-border-main)' }}>
                <Button onClick={onClose} variant="outlined" sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button onClick={save} variant="contained" sx={primaryButtonSx}>
                    Make Shared
                </Button>
            </DialogActions>
        </Dialog>
    );
}

