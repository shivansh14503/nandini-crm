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
    Switch,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import ShareOutlinedIcon from '@mui/icons-material/ShareOutlined';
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
import { allFields, findCategoryByKey, isTempId, makeSharedGroup, sharedFieldPlacements } from './configDraft';
import { useConfigDraftActions, type ConfigDraftActions } from './useConfigDraft';
import {
    defaultPlacement,
    ModuleTargetsPicker,
    PlacementFields,
    placementError,
    resolvePlacement,
    type Placement,
    type PlacementTargets,
} from './DropdownPlacement';
import { EmptyState, errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from './builderUi';

export type Notify = (message: string, severity?: 'success' | 'error' | 'info' | 'warning') => void;

/** Shared Fields (CRM-471): the dialogs and helpers that place, create and convert shared fields. */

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

/**
 * Same-key custom fields on two or more forms that aren't shared yet: each group can be made one shared field
 * (Make shared), so the same field stops being silent duplicates.
 */
export function sameFieldSuggestions(configs: FormConfigsPayload): FormFieldDefinitionDto[][] {
    const groups = new Map<string, FormFieldDefinitionDto[]>();
    for (const f of allFields(configs)) {
        if (f.isSystem || f.isDeleted || f.sharedFieldId || isTempId(f.id)) continue;
        const key = f.fieldKey.toLowerCase();
        groups.set(key, [...(groups.get(key) ?? []), f]);
    }
    return [...groups.values()].filter((g) => new Set(g.map((f) => f.module)).size > 1).sort((a, b) => a[0].label.localeCompare(b[0].label));
}

/** A form's name in its module tint (the forms a shared field is on). */
export function FormChip({ module, hidden, title }: { module: CrmModuleKey; hidden?: boolean; title?: string }) {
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
                {CRM_MODULE_LABELS[module]}
                {hidden && <VisibilityOffOutlinedIcon sx={{ fontSize: 11 }} />}
            </Box>
        </Tooltip>
    );
}

// ── Dialogs ──────────────────────────────────────────────────────────────────

/** Places a shared field on one or more forms (Shared Fields › Add to forms). */
export function PlaceSharedFieldDialog({ shared, configs, module, onClose, notify }: { shared: SharedFieldDto; configs: FormConfigsPayload; module: CrmModuleKey; onClose: () => void; notify: Notify }) {
    const draft = useConfigDraftActions();
    const linkedModules = useMemo(() => new Set<string>(sharedFieldPlacements(configs, shared.id).map((f) => f.module)), [configs, shared.id]);
    const [isRequired, setIsRequired] = useState(false);
    const [targets, setTargets] = useState<PlacementTargets>(() => (linkedModules.has(module) ? {} : { [module]: defaultPlacement(configs, module) }));
    const count = Object.keys(targets).length;
    const error = count === 0 ? undefined : placementError(configs, targets);

    const save = () => {
        try {
            const added = stageSharedFieldPlacements(draft, configs, shared, isRequired, targets);
            notify(`'${shared.label}' added to ${added} form${added === 1 ? '' : 's'} — click Save Changes to apply it`, 'info');
            onClose();
        } catch (err) {
            notify(errorMessage(err), 'error');
        }
    };

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="md" slotProps={{ paper: { sx: { borderRadius: '12px', m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: undefined } } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', borderBottom: '1px solid var(--mui-palette-border-main)' }}>
                Add &lsquo;{shared.label}&rsquo; to Forms
            </DialogTitle>
            <DialogContent sx={{ pt: '20px !important', display: 'flex', flexDirection: 'column', gap: 2 }}>
                <FormControlLabel
                    sx={{ m: 0 }}
                    control={<Switch size="small" checked={isRequired} onChange={(e) => setIsRequired(e.target.checked)} />}
                    label={<Typography sx={{ fontSize: '0.84rem' }}>Required on these forms</Typography>}
                />
                <ModuleTargetsPicker
                    configs={configs}
                    targets={targets}
                    onChange={setTargets}
                    linkedModules={linkedModules}
                    linkedReason="The shared field is already on this form"
                    linkedBadge="On form"
                />
                {error && <Typography sx={{ fontSize: '0.78rem', color: 'var(--crm-red-700)' }}>{error}</Typography>}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid var(--mui-palette-border-main)' }}>
                <Button onClick={onClose} variant="outlined" sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button onClick={save} disabled={count === 0 || Boolean(error)} variant="contained" sx={primaryButtonSx}>
                    Add to {count || ''} Form{count === 1 ? '' : 's'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}

/** Form Builder › Fields › Add Shared Field: places an existing shared field on this form. */
export function AddSharedFieldDialog({
    module,
    configs,
    tabKey,
    onClose,
    notify,
}: {
    module: CrmModuleKey;
    configs: FormConfigsPayload;
    /** The tab open in the builder: the field goes there unless another is picked. */
    tabKey: string;
    onClose: () => void;
    notify: Notify;
}) {
    const draft = useConfigDraftActions();
    const options = configs.sharedFields ?? [];
    const onForm = (f: SharedFieldDto) => sharedFieldPlacements(configs, f.id).some((p) => p.module === module);
    const [picked, setPicked] = useState<SharedFieldDto | null>(() => options.find((f) => !onForm(f)) ?? null);
    const [placement, setPlacement] = useState<Placement>(() => defaultPlacement(configs, module, tabKey));
    const [isRequired, setIsRequired] = useState(false);
    const error = picked ? placementError(configs, { [module]: placement }) : 'Pick a shared field.';

    const save = () => {
        if (!picked) return;
        try {
            stageSharedFieldPlacements(draft, configs, picked, isRequired, { [module]: placement });
            notify(`Shared field '${picked.label}' added — click Save Changes to apply it`, 'info');
            onClose();
        } catch (err) {
            notify(errorMessage(err), 'error');
        }
    };

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="sm" slotProps={{ paper: { sx: { borderRadius: '12px', m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: undefined } } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', borderBottom: '1px solid var(--mui-palette-border-main)' }}>
                Add Shared Field — {CRM_MODULE_LABELS[module]}
            </DialogTitle>
            <DialogContent sx={{ pt: '20px !important', display: 'flex', flexDirection: 'column', gap: 2 }}>
                {options.length === 0 ? (
                    <EmptyState
                        icon={<ShareOutlinedIcon />}
                        title="No shared fields yet"
                        description="Create one on the Shared Fields tab, or switch on 'Shared field' when you add a field."
                    />
                ) : (
                    <>
                        <Autocomplete<SharedFieldDto>
                            size="small"
                            options={options}
                            value={picked}
                            onChange={(_, value) => setPicked(value)}
                            getOptionLabel={(f) => f.label}
                            getOptionDisabled={onForm}
                            isOptionEqualToValue={(a, b) => a.id === b.id}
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
                                        <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>
                                            {forms.length ? `On ${formsPhrase(forms)}` : 'Not on any form yet'}
                                        </Typography>
                                    </Box>
                                );
                            }}
                            renderInput={(params) => <TextField {...params} label="Shared field" sx={inputSx} />}
                        />
                        <PlacementFields configs={configs} module={module} value={placement} onChange={setPlacement} />
                        <FormControlLabel
                            sx={{ m: 0 }}
                            control={<Switch size="small" checked={isRequired} onChange={(e) => setIsRequired(e.target.checked)} />}
                            label={<Typography sx={{ fontSize: '0.84rem' }}>Required on this form</Typography>}
                        />
                        <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>
                            Its name, type, options, texts and validations are the shared field&apos;s. Where it sits, its width, Required and visibility
                            are this form&apos;s own.
                        </Typography>
                    </>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid var(--mui-palette-border-main)' }}>
                <Button onClick={onClose} variant="outlined" sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button onClick={save} disabled={!picked || Boolean(error) || onForm(picked)} variant="contained" sx={primaryButtonSx}>
                    Add Field
                </Button>
            </DialogActions>
        </Dialog>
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

