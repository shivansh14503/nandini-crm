'use client';

import React, { useMemo, useRef, useState } from 'react';
import { Autocomplete, Box, Button, Checkbox, FormControlLabel, IconButton, MenuItem, Radio, RadioGroup, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { insertAt, MergeFieldPicker } from '@/components/customer-emails/MergeFieldPicker';
import { isMassValueReady, MassValueInput } from '@/components/settings/mass-update/MassValueInput';
import { errorMessage, inputSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { deleteIconButtonSx } from '@/components/settings/duplicate-rules/duplicateRulesUi';
import { mergeFieldIndex, unknownMergePaths, type MergeCatalog } from '@/lib/merge-fields/mergeFields';
import type { CrmUser } from '@/types/user.types';
import type { MassFieldValue } from '@/types/massActions.types';
import { workflowService } from '@/services/workflow.service';
import {
    MAX_CREATE_FIELDS,
    MAX_DUE_DAYS,
    MAX_WAIT_DAYS,
    MAX_WAIT_HOURS,
    WAIT_UNITS,
    MAX_EMAIL_ADDRESSES,
    MAX_NOTIFY_ROLES,
    MAX_NOTIFY_USERS,
    MAX_ROUND_ROBIN_USERS,
    MAX_TODAY_OFFSET_DAYS,
    MAX_WEBHOOK_HEADERS,
    WEBHOOK_METHODS,
    type AssignMode,
    type CreatableField,
    type CreateTarget,
    type RunBranch,
    type WaitUnit,
    type SetFieldSource,
    type WebhookMethod,
    type WorkflowAction,
    type WorkflowActionType,
    type WorkflowModule,
    type WorkflowOptions,
    type WorkflowRule,
} from '@/types/workflow.types';
import { formModuleOf, hintSx, withArticle } from './workflowUi';
import { keyedOption } from '@/components/common/keyedOption';
import { WorkflowProductsField } from './WorkflowProductsField';

/** An action whose value may not be picked yet. */
type Draftable<T> = T extends { value: MassFieldValue } ? Omit<T, 'value'> & { value: MassFieldValue | undefined } : T;

/** An action as the editor holds it: "Set a field" / "Update a related record" may have no value picked yet; `key` identifies the row while dragging. */
export type DraftAction = Draftable<WorkflowAction> & { key: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isEmail = (text: string) => EMAIL_PATTERN.test(text.trim());
/** The record's own fields (related records' and the change's have a dot). */
const ownFieldsOf = (options: WorkflowOptions) => options.fields.filter((f) => !f.key.includes('.'));

const DATE_TYPES = new Set(['date', 'datetime']);
const OWNER_FIELD = 'assignedTo';

/**
 * A new "Create a record": a row for each required field, except the owner (from the record when it has one) and what
 * "Copy from this record" fills (CRM-645), on for a new action wherever it is offered.
 */
function startingCreate(target: CreateTarget, hasOwner: boolean) {
    const covered = new Set(target.copy?.covers ?? []);
    const fields = target.fields.filter((f) => f.isRequired && !(hasOwner && f.key === OWNER_FIELD) && !covered.has(f.key)).map((f) => ({ fieldKey: f.key, value: '', days: null }));
    return { targetModule: target.module, fields, copy: Boolean(target.copy), products: [] };
}

let nextKey = 0;
export const draftKey = (): string => `a${++nextKey}`;

/** The action types a module offers: no owner change without an owner field of its own, no activity or email where records can't have one. */
export function actionTypesFor(options: WorkflowOptions): WorkflowActionType[] {
    return [
        'setField',
        ...(options.relations.some((r) => r.settableFields.length) ? (['updateRelated'] as const) : []),
        ...(options.ownerSettable ? (['assign'] as const) : []),
        ...(options.activityTypes.length ? (['createActivity'] as const) : []),
        ...(options.notes && options.ownerLabel ? (['addNote'] as const) : []),
        ...(options.createTargets.length ? (['createRecord'] as const) : []),
        'sendEmail',
        'notify',
        'webhook',
        'wait',
    ];
}

export function newDraftAction(type: WorkflowActionType, options: WorkflowOptions): DraftAction {
    const key = draftKey();
    switch (type) {
        case 'setField':
            return { key, type, fieldKey: '', value: undefined, from: 'value', sourceField: null, days: null };
        case 'updateRelated':
            return { key, type, relation: options.relations.find((r) => r.settableFields.length)?.key ?? '', fieldKey: '', value: undefined };
        case 'assign':
            return { key, type, mode: 'user', username: '', users: [], relation: null };
        case 'addNote':
            return { key, type, text: '' };
        case 'wait':
            return { key, type, amount: 1, unit: 'days', recheck: true };
        case 'createRecord':
            return { key, type, ...startingCreate(options.createTargets[0], Boolean(options.ownerLabel)) };
        case 'createActivity':
            return { key, type, activityType: options.activityTypes[0]?.value ?? '', subject: '', dueInDays: 0, assignTo: options.ownerLabel ? 'owner' : 'user', username: null, remarks: null };
        case 'sendEmail':
            return { key, type, templateId: '', customer: options.customerEmail, owner: false, manager: false, users: [], roleIds: [], addresses: [], cc: [], fromOwner: false };
        case 'notify':
            return { key, type, owner: Boolean(options.ownerLabel), manager: false, users: [], roleIds: [], title: '', message: '' };
        case 'webhook':
            return { key, type, url: '', method: 'POST', headers: [], body: null, signed: false, signingId: null, signingKid: null };
    }
}

const unknownText = (text: string | null | undefined, known: ReadonlyMap<string, unknown> | null): string | null => {
    if (!known) return null;
    const paths = unknownMergePaths(text, known);
    return paths.length ? `Not a field of this record: ${paths.map((p) => `{{${p}}}`).join(', ')}` : null;
};

/** What is wrong with an action, or null. */
export function actionIssue(action: DraftAction, options: WorkflowOptions, catalog: MergeCatalog | undefined): string | null {
    const known = catalog ? mergeFieldIndex(catalog) : null;
    switch (action.type) {
        case 'setField': {
            const field = options.settableFields.find((f) => f.key === action.fieldKey);
            if (!field) return 'Pick the field to set.';
            if (action.from === 'field') return action.sourceField ? null : 'Pick the field to copy the value from.';
            if (action.from === 'today') {
                if (field.fieldType !== 'date') return `${field.label} is not a date field.`;
                const days = action.days ?? 0;
                return Number.isInteger(days) && Math.abs(days) <= MAX_TODAY_OFFSET_DAYS ? null : `Enter -${MAX_TODAY_OFFSET_DAYS} to ${MAX_TODAY_OFFSET_DAYS} days.`;
            }
            if (action.value === null) return field.isRequired ? `${field.label} is required, so it can't be cleared.` : null;
            return isMassValueReady(field, action.value) ? null : `Pick the new ${field.label}.`;
        }
        case 'updateRelated': {
            const relation = options.relations.find((r) => r.key === action.relation);
            if (!relation) return 'Pick the related record.';
            const field = relation.settableFields.find((f) => f.key === action.fieldKey);
            if (!field) return 'Pick the field to set.';
            if (action.value === null) return field.isRequired ? `${field.label} is required, so it can't be cleared.` : null;
            return isMassValueReady(field, action.value) ? null : `Pick the new ${field.label}.`;
        }
        case 'assign':
            if (action.mode === 'roundRobin') return action.users.length >= 2 ? null : 'Pick at least two people to take turns.';
            if (action.mode === 'relatedOwner') return action.relation ? null : 'Pick whose owner gets the record.';
            return action.username ? null : 'Pick the person.';
        case 'addNote':
            return action.text.trim() ? unknownText(action.text, known) : 'Write the note.';
        case 'wait': {
            const max = action.unit === 'hours' ? MAX_WAIT_HOURS : MAX_WAIT_DAYS;
            return Number.isInteger(action.amount) && action.amount >= 1 && action.amount <= max ? null : `Wait 1 to ${max} ${action.unit}.`;
        }
        case 'createRecord': {
            const target = options.createTargets.find((t) => t.module === action.targetModule);
            if (!target) return 'Pick what kind of record to create.';
            const byKey = new Map(target.fields.map((f) => [f.key, f]));
            const copy = action.copy ? target.copy : null;
            if (target.products) {
                if (!copy && action.products.length === 0) return `Add a product: the new ${target.label.toLowerCase()} needs at least one line item.`;
                if (action.products.some((p) => !p.productId)) return 'Pick the product of each row.';
                if (action.products.some((p) => !(p.quantity >= 1))) return 'Each quantity must be at least 1.';
                if (new Set(action.products.map((p) => p.productId)).size < action.products.length) return 'A product is added twice: set its quantity instead.';
            }
            if (!copy && !action.products.length && !action.fields.length) return 'Fill in at least one field of the new record.';
            const seen = new Set<string>();
            for (const row of action.fields) {
                const field = byKey.get(row.fieldKey);
                if (!field) return 'Pick the field of each row.';
                if (seen.has(row.fieldKey)) return `${field.label} is set twice.`;
                seen.add(row.fieldKey);
                if (row.days === null && !row.value.trim()) return `Enter the ${field.label}.`;
                const unknown = row.days === null ? unknownText(row.value, known) : null;
                if (unknown) return unknown;
            }
            const covered = new Set(copy?.covers ?? []);
            const missing = target.fields.filter((f) => f.isRequired && !seen.has(f.key) && !covered.has(f.key) && !(options.ownerLabel && f.key === OWNER_FIELD));
            return missing.length ? `The ${target.label.toLowerCase()} form needs: ${missing.map((f) => f.label).join(', ')}.` : null;
        }
        case 'createActivity':
            if (!action.activityType) return 'Pick the activity type.';
            if (!action.subject.trim()) return 'Write the subject.';
            if (action.assignTo === 'user' && !action.username) return 'Pick who the activity is for.';
            if (!Number.isInteger(action.dueInDays) || action.dueInDays < 0 || action.dueInDays > MAX_DUE_DAYS) return `Due in 0 to ${MAX_DUE_DAYS} days.`;
            return unknownText(action.subject, known) ?? unknownText(action.remarks, known);
        case 'sendEmail':
            if (!action.templateId) return 'Pick the email template.';
            if (!action.customer && !action.owner && !action.manager && !action.users.length && !action.roleIds.length && !action.addresses.length) return 'Pick who gets the email.';
            return null;
        case 'notify':
            if (!action.owner && !action.manager && !action.users.length && !action.roleIds.length) return 'Pick who gets the alert.';
            if (!action.title.trim()) return 'Write the alert title.';
            return unknownText(action.title, known) ?? unknownText(action.message, known);
        case 'webhook':
            if (!/^https:\/\/[^\s/]+/i.test(action.url.trim())) return 'Enter an address that starts with https://';
            if (action.headers.some((h) => !/^[A-Za-z0-9-]+$/.test(h.name.trim()))) return 'A header name has letters, digits and dashes only.';
            if (action.signed && !action.signingId && !options.signing) return "Signed calls need the server's encryption key (INTEGRATIONS_ENCRYPTION_KEY).";
            return unknownText(action.body, known);
    }
}

/** The action as the API takes it. */
export function actionForApi(a: DraftAction): WorkflowAction {
    switch (a.type) {
        case 'setField':
            return {
                type: 'setField',
                fieldKey: a.fieldKey,
                value: a.from !== 'value' || a.value === undefined ? null : typeof a.value === 'string' ? a.value.trim() : a.value,
                from: a.from,
                sourceField: a.from === 'field' ? a.sourceField : null,
                days: a.from === 'today' ? (a.days ?? 0) : null,
            };
        case 'updateRelated':
            return { type: 'updateRelated', relation: a.relation, fieldKey: a.fieldKey, value: a.value === undefined ? null : typeof a.value === 'string' ? a.value.trim() : a.value };
        case 'assign':
            return {
                type: 'assign',
                mode: a.mode,
                username: a.mode === 'user' ? a.username : '',
                users: a.mode === 'roundRobin' ? a.users : [],
                relation: a.mode === 'relatedOwner' ? a.relation : null,
            };
        case 'addNote':
            return { type: 'addNote', text: a.text };
        case 'wait':
            return { type: 'wait', amount: a.amount, unit: a.unit, recheck: a.recheck };
        case 'createRecord':
            return {
                type: 'createRecord',
                targetModule: a.targetModule,
                fields: a.fields.map((f) => ({ fieldKey: f.fieldKey, value: f.days === null ? f.value : '', days: f.days })),
                copy: a.copy,
                products: a.products.map((p) => ({ productId: p.productId, quantity: p.quantity })),
            };
        case 'createActivity':
            return {
                type: 'createActivity',
                activityType: a.activityType,
                subject: a.subject.trim(),
                dueInDays: a.dueInDays,
                assignTo: a.assignTo,
                username: a.assignTo === 'user' ? a.username : null,
                remarks: a.remarks?.trim() ? a.remarks : null,
            };
        case 'sendEmail':
            return {
                type: 'sendEmail',
                templateId: a.templateId,
                customer: a.customer,
                owner: a.owner,
                manager: a.manager,
                users: a.users,
                roleIds: a.roleIds,
                addresses: a.addresses,
                cc: a.cc,
                fromOwner: a.fromOwner,
            };
        case 'notify':
            return { type: 'notify', owner: a.owner, manager: a.manager, users: a.users, roleIds: a.roleIds, title: a.title.trim(), message: a.message };
        case 'webhook':
            return {
                type: 'webhook',
                url: a.url.trim(),
                method: a.method,
                headers: a.headers.filter((h) => h.name.trim()).map((h) => ({ name: h.name.trim(), value: h.value.trim() })),
                body: a.body?.trim() ? a.body : null,
                signed: a.signed,
                signingId: a.signed ? a.signingId : null,
                signingKid: a.signed ? a.signingKid : null,
            };
    }
}

interface WorkflowActionEditorProps {
    module: WorkflowModule;
    action: DraftAction;
    options: WorkflowOptions;
    catalog: MergeCatalog | undefined;
    catalogLoading: boolean;
    users: readonly CrmUser[];
    issue: string | null;
    /** The rule as saved (null: a new rule): a signed webhook's secret can be shown once the rule holds it. */
    savedRule: WorkflowRule | null;
    /** The list the action is in: the rule's actions or "Otherwise". */
    branch: RunBranch;
    onChange: (next: DraftAction) => void;
}

const radioSx = { '& .MuiFormControlLabel-label': { fontSize: '0.84rem' } } as const;
const checkLabel = (text: string) => <Typography sx={{ fontSize: '0.84rem' }}>{text}</Typography>;

const userLabel = (u: CrmUser) => (u.status && u.status !== 'Active' ? `${u.name || u.username} (inactive)` : u.name || u.username);

/** The settings of one action, by its type. */
export function WorkflowActionEditor({ module, action, options, catalog, catalogLoading, users, issue, savedRule, branch, onChange }: WorkflowActionEditorProps) {
    const activeUsers = useMemo(() => users.filter((u) => u.status === 'Active'), [users]);
    const findUser = (username: string | null) => users.find((u) => u.username.toLowerCase() === (username ?? '').toLowerCase()) ?? null;
    const shortRef = useRef<HTMLInputElement | null>(null);
    const longRef = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);
    const lastFocus = useRef<'short' | 'long'>('short');
    /** "Create a record": the value inputs, and the row "Insert field" puts a tag in. */
    const rowRefs = useRef<(HTMLInputElement | null)[]>([]);
    const lastRow = useRef(0);
    const [secret, setSecret] = useState<{ value: string | null; loading: boolean; error: string | null }>({ value: null, loading: false, error: null });
    const set = (patch: Partial<DraftAction>) => onChange({ ...action, ...patch } as DraftAction);

    /** Merge text actions: "Insert field" puts a tag where the cursor was, in the short (subject / title) or long text. */
    const mergePicker = (shortKey: 'subject' | 'title' | null, longKey: 'remarks' | 'message' | 'text' | 'body') => {
        const insert = (tag: string) => {
            const a = action as Record<string, unknown>;
            const which = shortKey ? lastFocus.current : 'long';
            const el = which === 'short' ? shortRef.current : longRef.current;
            const key = which === 'short' && shortKey ? shortKey : longKey;
            const { value, caret } = insertAt(String(a[key] ?? ''), tag, el);
            set({ [key]: value } as Partial<DraftAction>);
            requestAnimationFrame(() => {
                el?.focus();
                el?.setSelectionRange(caret, caret);
            });
        };
        return (
            <Box sx={{ display: 'flex', alignItems: { xs: 'stretch', sm: 'center' }, gap: 1, flexDirection: { xs: 'column', sm: 'row' } }}>
                <MergeFieldPicker catalog={catalog} loading={catalogLoading} onInsert={insert} />
                <Typography sx={hintSx}>Puts a field of the record, such as its name, where the cursor is.</Typography>
            </Box>
        );
    };

    /** People and roles to notify or email (each person once; inactive people are skipped when the rule runs). */
    const recipientPickers = (maxUsers: number) => {
        if (action.type !== 'notify' && action.type !== 'sendEmail') return null;
        const roleValue = action.roleIds.map((id) => options.roles.find((r) => r.id === id) ?? { id, name: `Role ${id}` });
        return (
            <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' } }}>
                <Autocomplete
                    multiple
                    size="small"
                    options={activeUsers}
                    value={action.users.map((u) => findUser(u) ?? ({ username: u, name: u } as CrmUser))}
                    getOptionLabel={userLabel}
                    isOptionEqualToValue={(a, b) => a.username === b.username}
                    renderOption={(props, o) => keyedOption(props, o.username, userLabel(o))}
                    onChange={(_, next) => set({ users: next.slice(0, maxUsers).map((u) => u.username) })}
                    renderInput={(params) => <TextField {...params} label="People" sx={inputSx} />}
                />
                <Autocomplete
                    multiple
                    size="small"
                    options={options.roles}
                    value={roleValue}
                    getOptionLabel={(r) => r.name}
                    isOptionEqualToValue={(a, b) => a.id === b.id}
                    renderOption={(props, r) => keyedOption(props, r.id, r.name)}
                    onChange={(_, next) => set({ roleIds: next.slice(0, MAX_NOTIFY_ROLES).map((r) => r.id) })}
                    renderInput={(params) => <TextField {...params} label="Everyone with these roles" sx={inputSx} />}
                />
            </Box>
        );
    };

    /** Typed email addresses as chips: Enter or leaving the field adds what was typed; text that isn't an address is dropped. */
    const addressInput = (label: string, value: string[], onValue: (next: string[]) => void) => (
        <Autocomplete<string, true, false, true>
            multiple
            freeSolo
            autoSelect
            size="small"
            options={[]}
            value={value}
            onChange={(_, next) => onValue([...new Set(next.map((t) => t.trim().toLowerCase()).filter(isEmail))].slice(0, MAX_EMAIL_ADDRESSES))}
            renderInput={(params) => <TextField {...params} label={label} placeholder={value.length ? '' : 'name@example.com'} sx={inputSx} />}
        />
    );

    let body: React.ReactNode = null;
    switch (action.type) {
        case 'setField': {
            const field = options.settableFields.find((f) => f.key === action.fieldKey) ?? null;
            const ownFields = ownFieldsOf(options);
            const source = ownFields.find((f) => f.key === action.sourceField) ?? null;
            body = (
                <>
                    <Autocomplete
                        size="small"
                        options={options.settableFields}
                        value={field}
                        getOptionLabel={(f) => f.label}
                        isOptionEqualToValue={(a, b) => a.key === b.key}
                        renderOption={(props, f) => keyedOption(props, f.key, f.label)}
                        onChange={(_, f) => set({ fieldKey: f?.key ?? '', value: undefined, from: action.from === 'today' && f?.fieldType !== 'date' ? 'value' : action.from })}
                        renderInput={(params) => <TextField {...params} label="Field" placeholder="Pick a field" sx={inputSx} />}
                        sx={{ width: '100%', maxWidth: 420 }}
                    />
                    {field && (
                        <>
                            <RadioGroup row value={action.from} onChange={(e) => set({ from: e.target.value as SetFieldSource })}>
                                <FormControlLabel value="value" control={<Radio size="small" />} label="A value" sx={radioSx} />
                                <FormControlLabel value="field" control={<Radio size="small" />} label="Another field of the record" sx={radioSx} />
                                {field.fieldType === 'date' && <FormControlLabel value="today" control={<Radio size="small" />} label="Today plus or minus days" sx={radioSx} />}
                            </RadioGroup>
                            {module === 'opportunities' && field.key === 'salesStage' && (
                                <Typography sx={hintSx}>
                                    Like a bulk update, the stage changes without a Customer Response: no follow-up is recorded and the next follow-up stays. A closed stage clears it.
                                </Typography>
                            )}
                            {action.from === 'value' && (
                                <>
                                    {action.value !== null && <MassValueInput key={field.key} module={formModuleOf(module)} field={field} value={action.value} onChange={(value) => set({ value })} />}
                                    {!field.isRequired && (
                                        <FormControlLabel
                                            control={<Checkbox size="small" checked={action.value === null} onChange={(e) => set({ value: e.target.checked ? null : undefined })} />}
                                            label={<Typography sx={{ fontSize: '0.84rem' }}>Clear the value</Typography>}
                                        />
                                    )}
                                </>
                            )}
                            {action.from === 'field' && (
                                <>
                                    <Autocomplete
                                        size="small"
                                        options={ownFields}
                                        value={source}
                                        getOptionLabel={(f) => f.label}
                                        isOptionEqualToValue={(a, b) => a.key === b.key}
                                        renderOption={(props, f) => keyedOption(props, f.key, f.label)}
                                        onChange={(_, f) => set({ sourceField: f?.key ?? null })}
                                        renderInput={(params) => <TextField {...params} label="Copy the value of" sx={inputSx} />}
                                        sx={{ width: '100%', maxWidth: 420 }}
                                    />
                                    <Typography sx={hintSx}>When the value doesn&apos;t fit {field.label} (another kind of field, not an option of its list), the action fails and the run log says why.</Typography>
                                </>
                            )}
                            {action.from === 'today' && (
                                <TextField
                                    size="small"
                                    type="number"
                                    label="Days from today"
                                    value={action.days ?? 0}
                                    onChange={(e) => set({ days: e.target.value === '' ? 0 : Math.trunc(Number(e.target.value)) })}
                                    helperText="0 = the day the rule runs; 7 = a week later; -1 = the day before"
                                    slotProps={{ htmlInput: { min: -MAX_TODAY_OFFSET_DAYS, max: MAX_TODAY_OFFSET_DAYS } }}
                                    sx={{ ...inputSx, maxWidth: 260 }}
                                />
                            )}
                        </>
                    )}
                </>
            );
            break;
        }
        case 'updateRelated': {
            const relation = options.relations.find((r) => r.key === action.relation) ?? null;
            const field = relation?.settableFields.find((f) => f.key === action.fieldKey) ?? null;
            body = (
                <>
                    <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 0.6fr) minmax(0, 1fr)' } }}>
                        <TextField select size="small" label="Related record" value={action.relation} slotProps={{ select: { clearTo: '' } }} onChange={(e) => set({ relation: e.target.value, fieldKey: '', value: undefined })} sx={inputSx}>
                            {options.relations
                                .filter((r) => r.settableFields.length)
                                .map((r) => (
                                    <MenuItem key={r.key} value={r.key}>
                                        Its {r.label.toLowerCase()}
                                    </MenuItem>
                                ))}
                        </TextField>
                        <Autocomplete
                            size="small"
                            options={relation?.settableFields ?? []}
                            value={field}
                            disabled={!relation}
                            getOptionLabel={(f) => f.label}
                            isOptionEqualToValue={(a, b) => a.key === b.key}
                            renderOption={(props, f) => keyedOption(props, f.key, f.label)}
                            onChange={(_, f) => set({ fieldKey: f?.key ?? '', value: undefined })}
                            renderInput={(params) => <TextField {...params} label="Field" placeholder="Pick a field" sx={inputSx} />}
                        />
                    </Box>
                    {relation && field && (
                        <>
                            {action.value !== null && (
                                <MassValueInput key={`${relation.key}.${field.key}`} module={formModuleOf(relation.module as WorkflowModule)} field={field} value={action.value} onChange={(value) => set({ value })} />
                            )}
                            {!field.isRequired && (
                                <FormControlLabel
                                    control={<Checkbox size="small" checked={action.value === null} onChange={(e) => set({ value: e.target.checked ? null : undefined })} />}
                                    label={<Typography sx={{ fontSize: '0.84rem' }}>Clear the value</Typography>}
                                />
                            )}
                        </>
                    )}
                    <Typography sx={hintSx}>Saved on the linked {relation?.label.toLowerCase() ?? 'record'} with its own rules, as the user &quot;workflow&quot;. Skipped when the record has none.</Typography>
                </>
            );
            break;
        }
        case 'assign': {
            const ownerRelations = options.relations.filter((r) => r.hasOwner);
            body = (
                <>
                    <RadioGroup row value={action.mode} onChange={(e) => set({ mode: e.target.value as AssignMode })}>
                        <FormControlLabel value="user" control={<Radio size="small" />} label="This person" sx={radioSx} />
                        <FormControlLabel value="roundRobin" control={<Radio size="small" />} label="Take turns between people" sx={radioSx} />
                        {ownerRelations.length > 0 && <FormControlLabel value="relatedOwner" control={<Radio size="small" />} label="The related record's owner" sx={radioSx} />}
                    </RadioGroup>
                    {action.mode === 'user' && (
                        <Autocomplete
                            size="small"
                            options={activeUsers}
                            value={findUser(action.username)}
                            getOptionLabel={userLabel}
                            isOptionEqualToValue={(a, b) => a.username === b.username}
                            renderOption={(props, o) => keyedOption(props, o.username, userLabel(o))}
                            onChange={(_, u) => set({ username: u?.username ?? '' })}
                            renderInput={(params) => <TextField {...params} label={`New ${options.ownerLabel ?? 'owner'}`} sx={inputSx} />}
                            sx={{ width: '100%', maxWidth: 420 }}
                        />
                    )}
                    {action.mode === 'roundRobin' && (
                        <>
                            <Autocomplete
                                multiple
                                size="small"
                                options={activeUsers}
                                value={action.users.map((u) => findUser(u) ?? ({ username: u, name: u } as CrmUser))}
                                getOptionLabel={userLabel}
                                isOptionEqualToValue={(a, b) => a.username === b.username}
                                renderOption={(props, o) => keyedOption(props, o.username, userLabel(o))}
                                onChange={(_, next) => set({ users: next.slice(0, MAX_ROUND_ROBIN_USERS).map((u) => u.username) })}
                                renderInput={(params) => <TextField {...params} label="People who take turns" sx={inputSx} />}
                            />
                            <Typography sx={hintSx}>Each run gives the record to the next person in this order, skipping anyone no longer active. Changing the actions starts again from the first.</Typography>
                        </>
                    )}
                    {action.mode === 'relatedOwner' && (
                        <TextField select size="small" label="Whose owner" value={action.relation ?? ''} slotProps={{ select: { clearTo: '' } }} onChange={(e) => set({ relation: e.target.value })} sx={{ ...inputSx, maxWidth: 320 }}>
                            {ownerRelations.map((r) => (
                                <MenuItem key={r.key} value={r.key}>
                                    The {r.label.toLowerCase()}&apos;s owner
                                </MenuItem>
                            ))}
                        </TextField>
                    )}
                </>
            );
            break;
        }
        case 'addNote':
            body = (
                <>
                    {mergePicker(null, 'text')}
                    <LongTextInput label="Note" inputLabel="Note" value={action.text} inputRef={longRef} onChange={(text) => set({ text })} size="small" />
                    <Typography sx={hintSx}>Added to the record&apos;s activities as a Note, under its {options.ownerLabel ?? 'owner'}. The first line is the note&apos;s subject.</Typography>
                </>
            );
            break;
        case 'wait': {
            const max = action.unit === 'hours' ? MAX_WAIT_HOURS : MAX_WAIT_DAYS;
            body = (
                <>
                    <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
                        <TextField
                            size="small"
                            type="number"
                            label="Wait"
                            value={Number.isFinite(action.amount) ? action.amount : ''}
                            onChange={(e) => set({ amount: e.target.value === '' ? Number.NaN : Math.trunc(Number(e.target.value)) })}
                            slotProps={{ htmlInput: { min: 1, max } }}
                            sx={{ ...inputSx, width: 140 }}
                        />
                        <TextField select size="small" label="Unit" value={action.unit} onChange={(e) => set({ unit: e.target.value as WaitUnit })} sx={{ ...inputSx, width: 140 }}>
                            {WAIT_UNITS.map((u) => (
                                <MenuItem key={u} value={u}>
                                    {u === 'hours' ? 'Hours' : 'Days'}
                                </MenuItem>
                            ))}
                        </TextField>
                    </Box>
                    <FormControlLabel
                        control={<Checkbox size="small" checked={action.recheck} onChange={(e) => set({ recheck: e.target.checked })} />}
                        label={checkLabel(branch === 'else' ? "Then go on only if the conditions still don't hold" : 'Then go on only if the conditions still hold')}
                    />
                    <Typography sx={hintSx}>
                        The actions below this one run after the wait (checked every 15 minutes). The wait is dropped when the rule&apos;s actions change, the rule is turned off or the record is
                        deleted. &quot;Changed&quot; conditions count as not met when checked again.
                    </Typography>
                </>
            );
            break;
        }
        case 'createRecord': {
            const target = options.createTargets.find((t) => t.module === action.targetModule) ?? null;
            const byKey = new Map((target?.fields ?? []).map((f) => [f.key, f]));
            const setRow = (index: number, patch: Partial<(typeof action.fields)[number]>) => set({ fields: action.fields.map((f, i) => (i === index ? { ...f, ...patch } : f)) });
            const insertTag = (tag: string) => {
                const index = Math.min(lastRow.current, action.fields.length - 1);
                const row = action.fields[index];
                if (!row || row.days !== null) return;
                const el = rowRefs.current[index] ?? null;
                const { value, caret } = insertAt(row.value, tag, el);
                setRow(index, { value });
                requestAnimationFrame(() => {
                    el?.focus();
                    el?.setSelectionRange(caret, caret);
                });
            };
            const valueInput = (row: (typeof action.fields)[number], index: number, field: CreatableField | undefined) => {
                const common = {
                    inputRef: (el: HTMLInputElement | null) => {
                        rowRefs.current[index] = el;
                    },
                    onFocus: () => (lastRow.current = index),
                };
                if (field && DATE_TYPES.has(field.fieldType) && row.days !== null) {
                    return (
                        <TextField
                            size="small"
                            type="number"
                            label="Days from today"
                            value={row.days}
                            onChange={(e) => setRow(index, { days: e.target.value === '' ? 0 : Math.trunc(Number(e.target.value)) })}
                            slotProps={{ htmlInput: { min: -MAX_TODAY_OFFSET_DAYS, max: MAX_TODAY_OFFSET_DAYS } }}
                            sx={inputSx}
                        />
                    );
                }
                if (field?.options.length) {
                    return (
                        <Autocomplete<string, false, false, true>
                            freeSolo
                            size="small"
                            options={field.options}
                            value={row.value}
                            inputValue={row.value}
                            onInputChange={(_, value) => setRow(index, { value })}
                            renderInput={(params) => (
                                <TextField {...params} label="Value" inputRef={common.inputRef} onFocus={common.onFocus} placeholder={field.fieldType === 'multiselect' ? 'Options, separated by commas' : 'Pick or type'} sx={inputSx} />
                            )}
                        />
                    );
                }
                return (
                    <TextField
                        size="small"
                        label="Value"
                        value={row.value}
                        inputRef={common.inputRef}
                        onFocus={common.onFocus}
                        onChange={(e) => setRow(index, { value: e.target.value })}
                        placeholder={field && DATE_TYPES.has(field.fieldType) ? 'DD-MM-YYYY, or a date field' : field?.fieldType === 'checkbox' ? 'Yes or No' : ''}
                        sx={inputSx}
                    />
                );
            };
            body = (
                <>
                    <TextField
                        select
                        size="small"
                        label="New record"
                        value={action.targetModule}
                        onChange={(e) => {
                            const next = options.createTargets.find((t) => t.module === e.target.value);
                            if (next) set(startingCreate(next, Boolean(options.ownerLabel)));
                        }}
                        sx={{ ...inputSx, maxWidth: 320 }}
                    >
                        {options.createTargets.map((t) => (
                            <MenuItem key={t.module} value={t.module}>
                                {withArticle(t.label.toLowerCase()).replace(/^./, (c) => c.toUpperCase())}
                            </MenuItem>
                        ))}
                    </TextField>
                    {target?.copy && (
                        <Box>
                            <FormControlLabel
                                control={<Checkbox size="small" checked={action.copy} onChange={(e) => set({ copy: e.target.checked })} />}
                                label={checkLabel(target.copy.label)}
                            />
                            <Typography sx={hintSx}>{action.copy ? target.copy.description : 'Off: the new record takes only the values set below.'}</Typography>
                        </Box>
                    )}
                    {target?.products && <WorkflowProductsField products={action.products} onChange={(products) => set({ products })} />}
                    <Box sx={{ display: 'flex', alignItems: { xs: 'stretch', sm: 'center' }, gap: 1, flexDirection: { xs: 'column', sm: 'row' } }}>
                        <MergeFieldPicker catalog={catalog} loading={catalogLoading} onInsert={insertTag} />
                        <Typography sx={hintSx}>Puts a field of this record (its name, organization, contact…) in the value you were typing.</Typography>
                    </Box>
                    {action.fields.map((row, index) => {
                        const field = byKey.get(row.fieldKey);
                        const used = new Set(action.fields.filter((_, j) => j !== index).map((f) => f.fieldKey));
                        return (
                            <Box key={index} sx={{ display: 'grid', gap: 1, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr) auto', sm: 'minmax(0, 0.8fr) minmax(0, 1fr) auto' } }}>
                                <Autocomplete
                                    size="small"
                                    options={(target?.fields ?? []).filter((f) => !used.has(f.key))}
                                    value={field ?? null}
                                    getOptionLabel={(f) => `${f.label}${f.isRequired ? ' *' : ''}`}
                                    isOptionEqualToValue={(a, b) => a.key === b.key}
                                    renderOption={(props, f) => keyedOption(props, f.key, `${f.label}${f.isRequired ? ' *' : ''}`)}
                                    onChange={(_, f) => setRow(index, { fieldKey: f?.key ?? '', value: '', days: null })}
                                    renderInput={(params) => <TextField {...params} label="Field" sx={inputSx} />}
                                />
                                <Box sx={{ gridColumn: { xs: '1 / 2', sm: 'auto' }, gridRow: { xs: 2, sm: 'auto' }, minWidth: 0 }}>
                                    {valueInput(row, index, field)}
                                    {field && DATE_TYPES.has(field.fieldType) && (
                                        <FormControlLabel
                                            control={<Checkbox size="small" checked={row.days !== null} onChange={(e) => setRow(index, { days: e.target.checked ? 0 : null, value: '' })} />}
                                            label={checkLabel('Today plus or minus days')}
                                        />
                                    )}
                                </Box>
                                <Tooltip title="Remove field">
                                    <IconButton size="small" aria-label="Remove field" onClick={() => set({ fields: action.fields.filter((_, j) => j !== index) })} sx={{ ...deleteIconButtonSx, gridRow: { xs: '1 / 3', sm: 'auto' } }}>
                                        <CloseRoundedIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                            </Box>
                        );
                    })}
                    {action.fields.length < MAX_CREATE_FIELDS && (
                        <Box>
                            <Button size="small" startIcon={<AddRoundedIcon />} onClick={() => set({ fields: [...action.fields, { fieldKey: '', value: '', days: null }] })} sx={secondaryButtonSx}>
                                Add field
                            </Button>
                        </Box>
                    )}
                    <Typography sx={hintSx}>
                        Saved like a record added on its form, with its required fields (marked *) and rules; values are read as in an import (a list option by its name, dates as DD-MM-YYYY, Yes / No).
                        {options.ownerLabel ? ` Without an Assigned To row it goes to this record's ${options.ownerLabel}.` : ''} When a value is refused, the action fails and the run log
                        says why.
                    </Typography>
                </>
            );
            break;
        }
        case 'createActivity':
            body = (
                <>
                    <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) minmax(0, 1fr)' } }}>
                        <TextField select size="small" label="Activity type" value={action.activityType} slotProps={{ select: { clearTo: '' } }} onChange={(e) => set({ activityType: e.target.value })} sx={inputSx}>
                            {options.activityTypes.map((t) => (
                                <MenuItem key={t.value} value={t.value}>
                                    {t.label}
                                </MenuItem>
                            ))}
                        </TextField>
                        <TextField
                            size="small"
                            type="number"
                            label="Due in (days)"
                            value={Number.isFinite(action.dueInDays) ? action.dueInDays : ''}
                            onChange={(e) => set({ dueInDays: e.target.value === '' ? Number.NaN : Math.trunc(Number(e.target.value)) })}
                            helperText="0 = the day the rule runs"
                            slotProps={{ htmlInput: { min: 0, max: MAX_DUE_DAYS } }}
                            sx={inputSx}
                        />
                    </Box>
                    {mergePicker('subject', 'remarks')}
                    <TextField
                        size="small"
                        label="Subject"
                        value={action.subject}
                        inputRef={shortRef}
                        onFocus={() => (lastFocus.current = 'short')}
                        onChange={(e) => set({ subject: e.target.value })}
                        slotProps={{ htmlInput: { maxLength: 300 } }}
                        sx={inputSx}
                    />
                    <Box onFocusCapture={() => (lastFocus.current = 'long')}>
                        <LongTextInput label="Remarks" inputLabel="Remarks" value={action.remarks ?? ''} inputRef={longRef} onChange={(remarks) => set({ remarks })} size="small" />
                    </Box>
                    <RadioGroup row value={action.assignTo} onChange={(e) => set({ assignTo: e.target.value as 'owner' | 'user' })}>
                        {options.ownerLabel && (
                            <FormControlLabel value="owner" control={<Radio size="small" />} label={`The record's ${options.ownerLabel}`} sx={radioSx} />
                        )}
                        <FormControlLabel value="user" control={<Radio size="small" />} label="This person" sx={radioSx} />
                    </RadioGroup>
                    {action.assignTo === 'user' && (
                        <Autocomplete
                            size="small"
                            options={activeUsers}
                            value={findUser(action.username)}
                            getOptionLabel={userLabel}
                            isOptionEqualToValue={(a, b) => a.username === b.username}
                            renderOption={(props, o) => keyedOption(props, o.username, userLabel(o))}
                            onChange={(_, u) => set({ username: u?.username ?? null })}
                            renderInput={(params) => <TextField {...params} label="Person" sx={inputSx} />}
                            sx={{ width: '100%', maxWidth: 420 }}
                        />
                    )}
                </>
            );
            break;
        case 'sendEmail': {
            const templates = options.emailTemplates;
            body = templates.length ? (
                <>
                    <TextField select size="small" label="Email template" value={action.templateId} slotProps={{ select: { clearTo: '' } }} onChange={(e) => set({ templateId: e.target.value })} sx={{ ...inputSx, maxWidth: 420 }}>
                        {templates.map((t) => (
                            <MenuItem key={t.id} value={t.id}>
                                {t.name}
                                {t.module === 'general' ? ' (general)' : ''}
                            </MenuItem>
                        ))}
                    </TextField>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2 }}>
                        {options.customerEmail && (
                            <FormControlLabel control={<Checkbox size="small" checked={action.customer} onChange={(e) => set({ customer: e.target.checked })} />} label={checkLabel('The customer')} />
                        )}
                        {options.ownerLabel && (
                            <>
                                <FormControlLabel
                                    control={<Checkbox size="small" checked={action.owner} onChange={(e) => set({ owner: e.target.checked })} />}
                                    label={checkLabel(`The record's ${options.ownerLabel}`)}
                                />
                                <FormControlLabel control={<Checkbox size="small" checked={action.manager} onChange={(e) => set({ manager: e.target.checked })} />} label={checkLabel('Their manager')} />
                            </>
                        )}
                    </Box>
                    {recipientPickers(MAX_NOTIFY_USERS)}
                    <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' } }}>
                        {addressInput('Other addresses (To)', action.addresses, (addresses) => set({ addresses }))}
                        {addressInput('CC', action.cc, (cc) => set({ cc }))}
                    </Box>
                    {options.ownerLabel && (
                        <FormControlLabel
                            control={<Checkbox size="small" checked={action.fromOwner} onChange={(e) => set({ fromOwner: e.target.checked })} />}
                            label={checkLabel(`Send from the ${options.ownerLabel}'s own Gmail`)}
                        />
                    )}
                    <Typography sx={hintSx}>
                        {action.fromOwner
                            ? `Goes out from the Gmail the ${options.ownerLabel ?? 'owner'} saved on My Profile; when they have none, from the CRM mailbox. `
                            : 'Goes out from the CRM mailbox, with replies to the owner. '}
                        The customer is the record&apos;s email (or its contact&apos;s). Quotations attach their PDF. Addresses that opted out are skipped. Type an address and press Enter
                        to add it.
                    </Typography>
                </>
            ) : (
                <Typography sx={hintSx}>There are no shared email templates for this module yet. Add one on the Email templates page and share it.</Typography>
            );
            break;
        }
        case 'notify': {
            body = (
                <>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2 }}>
                        {options.ownerLabel && (
                            <>
                                <FormControlLabel
                                    control={<Checkbox size="small" checked={action.owner} onChange={(e) => set({ owner: e.target.checked })} />}
                                    label={checkLabel(`The record's ${options.ownerLabel}`)}
                                />
                                <FormControlLabel control={<Checkbox size="small" checked={action.manager} onChange={(e) => set({ manager: e.target.checked })} />} label={checkLabel('Their manager')} />
                            </>
                        )}
                    </Box>
                    {recipientPickers(MAX_NOTIFY_USERS)}
                    {mergePicker('title', 'message')}
                    <TextField
                        size="small"
                        label="Alert title"
                        value={action.title}
                        inputRef={shortRef}
                        onFocus={() => (lastFocus.current = 'short')}
                        onChange={(e) => set({ title: e.target.value })}
                        slotProps={{ htmlInput: { maxLength: 200 } }}
                        sx={inputSx}
                    />
                    <Box onFocusCapture={() => (lastFocus.current = 'long')}>
                        <LongTextInput label="Message" inputLabel="Message" value={action.message} inputRef={longRef} onChange={(message) => set({ message })} size="small" />
                    </Box>
                    <Typography sx={hintSx}>Shows in the bell and opens the record. Email and push follow Admin › Notifications.</Typography>
                </>
            );
            break;
        }
        case 'webhook': {
            // The secret can be shown once the saved rule holds this action's signing id (at its saved place).
            const savedList = savedRule ? (branch === 'else' ? savedRule.elseActions : savedRule.actions) : [];
            const savedIndex = action.signingId ? savedList.findIndex((a) => a.type === 'webhook' && a.signed && a.signingId === action.signingId) : -1;
            const showSecret = async () => {
                if (!savedRule || savedIndex < 0) return;
                setSecret({ value: null, loading: true, error: null });
                try {
                    setSecret({ value: await workflowService.signingSecret(savedRule.id, branch, savedIndex), loading: false, error: null });
                } catch (err) {
                    setSecret({ value: null, loading: false, error: errorMessage(err) });
                }
            };
            const signingBlock = (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    <FormControlLabel
                        control={<Checkbox size="small" checked={action.signed} disabled={!action.signed && !options.signing} onChange={(e) => set({ signed: e.target.checked })} />}
                        label={checkLabel('Sign each call')}
                    />
                    {!options.signing && !action.signed && <Typography sx={hintSx}>Signing needs the server&apos;s encryption key (INTEGRATIONS_ENCRYPTION_KEY).</Typography>}
                    {action.signed && (
                        <>
                            <Typography sx={hintSx}>
                                Each call carries X-CRM-Timestamp (unix seconds) and X-CRM-Signature: sha256= and the HMAC-SHA256 of &quot;timestamp.body&quot; with the rule&apos;s secret, so the
                                receiving system can check the call came from the CRM.
                            </Typography>
                            {savedIndex >= 0 ? (
                                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
                                    {secret.value ? (
                                        <TextField
                                            size="small"
                                            label="Signing secret"
                                            value={secret.value}
                                            slotProps={{
                                                htmlInput: { readOnly: true },
                                                input: {
                                                    endAdornment: (
                                                        <Tooltip title="Copy">
                                                            <IconButton size="small" aria-label="Copy the secret" onClick={() => void navigator.clipboard?.writeText(secret.value ?? '')}>
                                                                <ContentCopyRoundedIcon fontSize="small" />
                                                            </IconButton>
                                                        </Tooltip>
                                                    ),
                                                },
                                            }}
                                            sx={{ ...inputSx, flex: '1 1 260px', minWidth: 0 }}
                                        />
                                    ) : (
                                        <Button size="small" onClick={() => void showSecret()} disabled={secret.loading} sx={secondaryButtonSx}>
                                            {secret.loading ? 'Opening…' : 'Show secret'}
                                        </Button>
                                    )}
                                    <Button
                                        size="small"
                                        onClick={() => {
                                            setSecret({ value: null, loading: false, error: null });
                                            set({ signingId: null, signingKid: null });
                                        }}
                                        sx={secondaryButtonSx}
                                    >
                                        New secret
                                    </Button>
                                </Box>
                            ) : (
                                <Typography sx={hintSx}>
                                    {action.signingId ? 'Save the rule to show the secret here.' : 'A new secret is made when you save the rule; open the rule again to copy it. The old secret stops working then.'}
                                </Typography>
                            )}
                            {secret.error && (
                                <Typography role="alert" sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-error-main)' }}>
                                    {secret.error}
                                </Typography>
                            )}
                        </>
                    )}
                </Box>
            );
            const setHeader = (index: number, patch: Partial<{ name: string; value: string }>) => set({ headers: action.headers.map((h, i) => (i === index ? { ...h, ...patch } : h)) });
            body = (
                <>
                    <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: '120px minmax(0, 1fr)' } }}>
                        <TextField select size="small" label="Method" value={action.method} onChange={(e) => set({ method: e.target.value as WebhookMethod })} sx={inputSx}>
                            {WEBHOOK_METHODS.map((m) => (
                                <MenuItem key={m} value={m}>
                                    {m}
                                </MenuItem>
                            ))}
                        </TextField>
                        <TextField
                            size="small"
                            label="Web address"
                            placeholder="https://example.com/hooks/crm"
                            value={action.url}
                            onChange={(e) => set({ url: e.target.value })}
                            slotProps={{ htmlInput: { maxLength: 2000, inputMode: 'url' } }}
                            sx={inputSx}
                        />
                    </Box>
                    {action.headers.map((h, i) => (
                        <Box key={i} sx={{ display: 'grid', gap: 1, alignItems: 'center', gridTemplateColumns: { xs: 'minmax(0, 1fr) auto', sm: 'minmax(0, 0.7fr) minmax(0, 1fr) auto' } }}>
                            <TextField size="small" label="Header" placeholder="X-Api-Key" value={h.name} onChange={(e) => setHeader(i, { name: e.target.value })} slotProps={{ htmlInput: { maxLength: 100 } }} sx={inputSx} />
                            <TextField
                                size="small"
                                label="Value"
                                value={h.value}
                                onChange={(e) => setHeader(i, { value: e.target.value })}
                                slotProps={{ htmlInput: { maxLength: 1000 } }}
                                sx={{ ...inputSx, gridColumn: { xs: '1 / 2', sm: 'auto' }, gridRow: { xs: 2, sm: 'auto' } }}
                            />
                            <Tooltip title="Remove header">
                                <IconButton size="small" aria-label="Remove header" onClick={() => set({ headers: action.headers.filter((_, j) => j !== i) })} sx={{ ...deleteIconButtonSx, gridRow: { xs: '1 / 3', sm: 'auto' } }}>
                                    <CloseRoundedIcon fontSize="small" />
                                </IconButton>
                            </Tooltip>
                        </Box>
                    ))}
                    {action.headers.length < MAX_WEBHOOK_HEADERS && (
                        <Box>
                            <Button size="small" startIcon={<AddRoundedIcon />} onClick={() => set({ headers: [...action.headers, { name: '', value: '' }] })} sx={secondaryButtonSx}>
                                Add header
                            </Button>
                        </Box>
                    )}
                    {signingBlock}
                    {mergePicker(null, 'body')}
                    <LongTextInput label="Body (JSON)" inputLabel="Body (JSON)" value={action.body ?? ''} inputRef={longRef} onChange={(text) => set({ body: text })} size="small" />
                    <Typography sx={hintSx}>
                        Empty body: the CRM sends the record as JSON. A body you write is sent as typed, with fields filled in (made safe inside JSON strings). The address must be https on a
                        public server.
                    </Typography>
                </>
            );
            break;
        }
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
            {body}
            {issue && (
                <Typography role="alert" sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-error-main)' }}>
                    {issue}
                </Typography>
            )}
        </Box>
    );
}
