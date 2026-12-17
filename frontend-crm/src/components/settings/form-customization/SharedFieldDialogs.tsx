'use client';

import React, { useMemo, useState } from 'react';
import {
    Box,
    Button,
    Checkbox,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    Radio,
    RadioGroup,
    Tooltip,
    Typography,
} from '@mui/material';
import LinkOffRoundedIcon from '@mui/icons-material/LinkOffRounded';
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
import { canGoOnOtherForms, findCategoryByKey, makeSharedGroup, modulesWithKey, sharedFieldPlacements } from './configDraft';
import { fieldDifferences } from './sameField';
import { useConfigDraftActions, useHasUnsavedChanges, type ConfigDraftActions } from './useConfigDraft';
import { ModuleTargetsPicker, placementError, resolvePlacement, type Placement, type PlacementTargets } from './DropdownPlacement';
import { Badge, errorMessage, primaryButtonSx, secondaryButtonSx } from './builderUi';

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

/**
 * The forms a shared field is on (Edit Field of a shared field): where it sits on each, that form's Required and
 * visibility, and Remove for the other forms (this form's copy is removed from its row on the Form Fields tab).
 */
export function SharedFieldFormsList({
    configs,
    placements,
    currentId,
    canEdit,
    canRemove = () => true,
    onRemove,
    onUnshare,
}: {
    configs: FormConfigsPayload;
    placements: FormFieldDefinitionDto[];
    /** This form's copy. */
    currentId: string;
    canEdit: boolean;
    /** Whether a form's copy can be removed here (default: every other form's). */
    canRemove?: (field: FormFieldDefinitionDto) => boolean;
    onRemove: (field: FormFieldDefinitionDto) => void;
    /** Unshares it from that form only (CRM-549): the form keeps the field as its own. Every form's row offers it. */
    onUnshare?: (field: FormFieldDefinitionDto) => void;
}) {
    return (
        <Box sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '8px', overflow: 'hidden', backgroundColor: 'var(--mui-palette-background-paper)' }}>
            {placements.map((f, i) => (
                <SharedFieldFormRow
                    key={f.id}
                    field={f}
                    configs={configs}
                    first={i === 0}
                    current={f.id === currentId}
                    canEdit={canEdit && canRemove(f)}
                    onRemove={() => onRemove(f)}
                    onUnshare={canEdit && onUnshare ? () => onUnshare(f) : undefined}
                />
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
    onUnshare,
}: {
    field: FormFieldDefinitionDto;
    configs: FormConfigsPayload;
    first: boolean;
    current: boolean;
    canEdit: boolean;
    onRemove: () => void;
    onUnshare?: () => void;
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
            {onUnshare && (
                <Tooltip title={`Stop sharing it on the ${CRM_MODULE_LABELS[field.module]} form: that form keeps the field as its own, the others stay shared`} arrow>
                    <Button size="small" variant="outlined" startIcon={<LinkOffRoundedIcon />} onClick={onUnshare} sx={{ ...secondaryButtonSx, py: 0.2 }}>
                        Unshare
                    </Button>
                </Tooltip>
            )}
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
 * Makes a field and the same field on other forms one shared field. The admin picks which forms join (CRM-535) and
 * whose settings every form takes; fields of another kind of input stay separate. Every other form is offered too
 * (CRM-539): the ones picked there get the field added. A built-in field shares only its label, placeholder, hint
 * and default value; on a form without it, it is added as a custom field of the same kind and key.
 */
export function MakeSharedDialog({
    configs,
    field,
    onClose,
    onDone,
    notify,
}: {
    configs: FormConfigsPayload;
    /** The field the admin started from (always joins; its settings are offered first). */
    field: FormFieldDefinitionDto;
    onClose: () => void;
    onDone?: () => void;
    notify: Notify;
}) {
    const draft = useConfigDraftActions();
    const builtIn = field.isSystem;
    const { group: candidates, leftOut } = useMemo(() => makeSharedGroup(configs, field), [configs, field]);
    /**
     * The forms listed are only those where the field is the same field (CRM-546, its row's "Also on"), so they start
     * ticked (CRM-548); the admin can untick any but this one. (CRM-545 started with this form alone while same-name
     * fields were listed too.)
     */
    const [picked, setPicked] = useState<Set<string>>(() => new Set([field.id, ...candidates.map((f) => f.id)]));
    const [sourceId, setSourceId] = useState(field.id);
    const joining = candidates.filter((f) => picked.has(f.id));
    const source = joining.find((f) => f.id === sourceId) ?? field;
    /** Forms without the field, picked to get it (with a tab / section each). */
    const [targets, setTargets] = useState<PlacementTargets>({});
    const offerOthers = canGoOnOtherForms(field);
    const hasKey = useMemo(() => modulesWithKey(configs, field.fieldKey), [configs, field.fieldKey]);
    const adding = Object.keys(targets).length;
    const forms = joining.length + adding;
    /** Sharing needs this form and at least one more (ticked above, or added below). */
    const tooFew = forms < 2;
    const placement = adding ? placementError(configs, targets) : undefined;

    const toggle = (id: string, on: boolean) =>
        setPicked((prev) => {
            const next = new Set(prev);
            if (on) next.add(id);
            else next.delete(id);
            return next;
        });

    const describe = (f: FormFieldDefinitionDto) => {
        if (builtIn) {
            return [f.label !== source.label && `labelled '${f.label}'`, f.placeholder && `placeholder '${f.placeholder}'`, f.hint && `hint '${f.hint}'`, f.defaultValue && `default '${f.defaultValue}'`]
                .filter(Boolean)
                .join(' · ');
        }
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
            if (placement) throw new Error(placement);
            const shared = draft.makeShared(source.id, joining.map((f) => f.id));
            if (adding) stageSharedFieldPlacements(draft, configs, { id: shared.id, label: source.label, fieldType: source.fieldType }, false, targets);
            notify(`'${source.label}' will be shared on ${forms} form${forms === 1 ? '' : 's'} — click Save changes to apply it`, 'info');
            onDone?.();
            onClose();
        } catch (err) {
            notify(errorMessage(err), 'error');
        }
    };

    const heading = (text: string) => <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--mui-palette-text-primary)', mb: 0.5 }}>{text}</Typography>;

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth={offerOthers ? 'md' : 'sm'} slotProps={{ paper: { sx: { borderRadius: '12px', m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: undefined } } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', borderBottom: '1px solid var(--mui-palette-border-main)' }}>
                Share &lsquo;{field.label}&rsquo; with Other Forms
            </DialogTitle>
            <DialogContent sx={{ pt: '20px !important', display: 'flex', flexDirection: 'column', gap: 1.75 }}>
                <Typography sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-600)' }}>
                    {builtIn
                        ? 'A built-in field: the forms you tick share its label, placeholder, hint and default value. Each keeps its own dropdown list, checks, place on the form, width, Required and visibility. Saved values stay as they are.'
                        : 'The forms you tick share one field: every one takes the name, type, options, texts and validations of the one you keep. Where it sits, its width, Required and visibility stay each form’s own. Saved values stay as they are.'}
                </Typography>
                <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-text-blue-700)' }}>
                    {candidates.length > 1
                        ? `'${field.label}' is the same field on ${formsPhrase(candidates)} (its "Also on" forms), but they aren't linked yet: each form keeps its own copy, so a change on one form doesn't reach the others. Make Shared and then Save changes links the forms you tick.`
                        : `'${field.label}' is only on this form. Make Shared and then Save changes puts it on the forms you pick as one linked field.`}{' '}
                    To leave the forms as they are, press Cancel.
                </Typography>
                {candidates.length > 1 && (
                    <Box>
                        {heading('Forms with the same field (ticked forms get linked)')}
                        <Box sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '8px', overflow: 'hidden' }}>
                            {candidates.map((f, i) => (
                                <FormControlLabel
                                    key={f.id}
                                    sx={{ m: 0, px: 1, py: 0.25, width: '100%', alignItems: 'center', borderTop: i ? '1px solid var(--mui-palette-border-light)' : 'none' }}
                                    control={<Checkbox size="small" checked={picked.has(f.id)} disabled={f.id === field.id} onChange={(e) => toggle(f.id, e.target.checked)} />}
                                    label={
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', minWidth: 0, py: 0.5 }}>
                                            <FormChip module={f.module} hidden={!f.isVisibleInForm} />
                                            {f.id === field.id && <Badge tone="shared">This form</Badge>}
                                            <Typography component="span" sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                                                {tabLabelOf(configs, f)} › {f.sectionLabel}
                                            </Typography>
                                        </Box>
                                    }
                                />
                            ))}
                        </Box>
                    </Box>
                )}
                {offerOthers && (
                    <Box>
                        {heading(candidates.length > 1 ? 'Also add it to other forms' : 'Share it on')}
                        <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', mb: 0.75 }}>
                            Pick a form and where the field goes on it.
                            {builtIn ? ' There it is added as a custom field, with the values saved on its own records.' : ''} Required starts off; change it on that form&apos;s Form Fields tab.
                        </Typography>
                        <Box sx={{ maxHeight: 340, overflowY: 'auto', borderRadius: '8px' }}>
                            <ModuleTargetsPicker
                                configs={configs}
                                targets={targets}
                                onChange={setTargets}
                                linkedModules={hasKey}
                                linkedReason="This form already has a field under this name (listed above when it can join)"
                                linkedBadge="Has it"
                            />
                        </Box>
                        {placement && <Typography sx={{ fontSize: '0.76rem', color: 'var(--crm-red-700)', mt: 0.5 }}>{placement}</Typography>}
                    </Box>
                )}
                {joining.length > 1 && (
                    <Box>
                        {heading('Keep the settings of')}
                        <RadioGroup value={source.id} onChange={(e) => setSourceId(e.target.value)}>
                            {joining.map((f) => (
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
                                            <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{describe(f) || 'No placeholder, hint or default value'}</Typography>
                                        </Box>
                                    }
                                />
                            ))}
                        </RadioGroup>
                    </Box>
                )}
                {leftOut.length > 0 && (
                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--crm-amber-700)' }}>
                        Stays separate (same name, but not the same field, CRM-546):{' '}
                        {leftOut.map((f) => `${CRM_MODULE_LABELS[f.module]} — ${f.label} (${fieldDifferences(configs, field, f).join(', ')})`).join('; ')}. Make
                        them work the same way first to share them.
                    </Typography>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid var(--mui-palette-border-main)', flexWrap: 'wrap', gap: 1 }}>
                {tooFew && (
                    <Typography id="make-shared-disabled-reason" role="status" sx={{ mr: 'auto', flex: '1 1 220px', minWidth: 0, fontSize: '0.78rem', color: 'var(--crm-amber-700)' }}>
                        {offerOthers ? 'Tick at least one more form to share this field with.' : 'Tick at least one more form that has this field.'} Sharing needs two forms or
                        more; to leave it unshared, press Cancel.
                    </Typography>
                )}
                <Button onClick={onClose} variant="outlined" sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button onClick={save} disabled={tooFew || Boolean(placement)} aria-describedby={tooFew ? 'make-shared-disabled-reason' : undefined} variant="contained" sx={primaryButtonSx}>
                    Make Shared
                </Button>
            </DialogActions>
        </Dialog>
    );
}

/**
 * Ends a shared field (CRM-536). The form the admin is on keeps it as its own field; for the other forms they pick
 * keeping it there (a separate field on each, with the settings it has now) or removing it from them.
 */
export function UnshareFieldDialog({
    configs,
    field,
    onClose,
    onDone,
    notify,
}: {
    configs: FormConfigsPayload;
    /** This form's copy: it stays. */
    field: FormFieldDefinitionDto;
    onClose: () => void;
    onDone?: () => void;
    notify: Notify;
}) {
    const draft = useConfigDraftActions();
    const others = field.sharedFieldId ? sharedFieldPlacements(configs, field.sharedFieldId).filter((f) => f.id !== field.id) : [];
    const locked = others.filter((f) => f.isCoreLocked);
    const [choice, setChoice] = useState<'keep' | 'remove'>('keep');
    const where = formsPhrase(others);

    const save = () => {
        if (!field.sharedFieldId) return;
        try {
            draft.unshareField(field.sharedFieldId, field.id, choice === 'remove');
            notify(
                `'${field.label}' is no longer shared${others.length ? (choice === 'remove' ? `; removed from ${where}` : `; kept on ${where}`) : ''} — click Save changes to apply it`,
                'info',
            );
            onDone?.();
            onClose();
        } catch (err) {
            notify(errorMessage(err), 'error');
        }
    };

    return (
        <Dialog open onClose={onClose} fullWidth maxWidth="sm" slotProps={{ paper: { sx: { borderRadius: '12px', m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: undefined } } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', borderBottom: '1px solid var(--mui-palette-border-main)' }}>
                Unshare &lsquo;{field.label}&rsquo;
            </DialogTitle>
            <DialogContent sx={{ pt: '20px !important', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <Typography sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-600)' }}>
                    It stays on the {CRM_MODULE_LABELS[field.module]} form as that form&apos;s own field, with its settings as they are now.
                    {others.length ? ' What should happen on the other forms?' : ''}
                </Typography>
                {others.length > 0 && (
                    <RadioGroup value={choice} onChange={(e) => setChoice(e.target.value as 'keep' | 'remove')}>
                        <FormControlLabel
                            value="keep"
                            sx={{ alignItems: 'flex-start', m: 0, py: 0.5 }}
                            control={<Radio size="small" sx={{ mt: -0.5 }} />}
                            label={
                                <Box>
                                    <Typography sx={{ fontSize: '0.84rem', fontWeight: 600 }}>Keep it on {where}</Typography>
                                    <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)' }}>
                                        Each form keeps it as a separate field. Changing it on one form no longer changes the others.
                                    </Typography>
                                </Box>
                            }
                        />
                        <FormControlLabel
                            value="remove"
                            disabled={locked.length > 0}
                            sx={{ alignItems: 'flex-start', m: 0, py: 0.5 }}
                            control={<Radio size="small" sx={{ mt: -0.5 }} />}
                            label={
                                <Box>
                                    <Typography sx={{ fontSize: '0.84rem', fontWeight: 600 }}>Remove it from {where}</Typography>
                                    <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)' }}>
                                        {locked.length
                                            ? `Not possible: it is locked on ${formsPhrase(locked)}.`
                                            : 'It is taken off those forms and drawers. Values already saved on records stay as they are.'}
                                    </Typography>
                                </Box>
                            }
                        />
                    </RadioGroup>
                )}
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>The change is applied when you click Save changes.</Typography>
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid var(--mui-palette-border-main)' }}>
                <Button onClick={onClose} variant="outlined" sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button onClick={save} variant="contained" sx={primaryButtonSx}>
                    Unshare
                </Button>
            </DialogActions>
        </Dialog>
    );
}
