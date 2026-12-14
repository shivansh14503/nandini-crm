'use client';

import React, { useMemo, useRef } from 'react';
import { Autocomplete, Box, Checkbox, FormControlLabel, MenuItem, Radio, RadioGroup, TextField, Typography } from '@mui/material';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { insertAt, MergeFieldPicker } from '@/components/customer-emails/MergeFieldPicker';
import { isMassValueReady, MassValueInput } from '@/components/settings/mass-update/MassValueInput';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { mergeFieldIndex, unknownMergePaths, type MergeCatalog } from '@/lib/merge-fields/mergeFields';
import type { CrmUser } from '@/types/user.types';
import type { MassFieldValue } from '@/types/massActions.types';
import { MAX_DUE_DAYS, MAX_NOTIFY_ROLES, MAX_NOTIFY_USERS, type WorkflowAction, type WorkflowActionType, type WorkflowModule, type WorkflowOptions } from '@/types/workflow.types';
import { hintSx } from './workflowUi';
import { keyedOption } from '@/components/common/keyedOption';
import { sortByUserTier, userChips, userOptionRow, userTierGroup, withUserRoleTag } from '@/components/common/UserRoleTag';

/** An action as the editor holds it: "Set a field" may have no value picked yet; `key` identifies the row while dragging. */
export type DraftAction = (Exclude<WorkflowAction, { type: 'setField' }> | { type: 'setField'; fieldKey: string; value: MassFieldValue | undefined }) & { key: string };

let nextKey = 0;
export const draftKey = (): string => `a${++nextKey}`;

/** The action types a module offers: no owner change without an owner field, no activity or email where records can't have one. */
export function actionTypesFor(options: WorkflowOptions): WorkflowActionType[] {
    return [
        'setField',
        ...(options.ownerLabel ? (['assign'] as const) : []),
        ...(options.activityTypes.length ? (['createActivity'] as const) : []),
        ...(options.emailTemplates ? (['sendEmail'] as const) : []),
        'notify',
        'webhook',
    ];
}

export function newDraftAction(type: WorkflowActionType, options: WorkflowOptions): DraftAction {
    const key = draftKey();
    switch (type) {
        case 'setField':
            return { key, type, fieldKey: '', value: undefined };
        case 'assign':
            return { key, type, username: '' };
        case 'createActivity':
            return { key, type, activityType: options.activityTypes[0]?.value ?? '', subject: '', dueInDays: 0, assignTo: options.ownerLabel ? 'owner' : 'user', username: null, remarks: null };
        case 'sendEmail':
            return { key, type, templateId: '' };
        case 'notify':
            return { key, type, owner: Boolean(options.ownerLabel), manager: false, users: [], roleIds: [], title: '', message: '' };
        case 'webhook':
            return { key, type, url: '' };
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
            if (action.value === null) return field.isRequired ? `${field.label} is required, so it can't be cleared.` : null;
            return isMassValueReady(field, action.value) ? null : `Pick the new ${field.label}.`;
        }
        case 'assign':
            return action.username ? null : 'Pick the person.';
        case 'createActivity':
            if (!action.activityType) return 'Pick the activity type.';
            if (!action.subject.trim()) return 'Write the subject.';
            if (action.assignTo === 'user' && !action.username) return 'Pick who the activity is for.';
            if (!Number.isInteger(action.dueInDays) || action.dueInDays < 0 || action.dueInDays > MAX_DUE_DAYS) return `Due in 0 to ${MAX_DUE_DAYS} days.`;
            return unknownText(action.subject, known) ?? unknownText(action.remarks, known);
        case 'sendEmail':
            return action.templateId ? null : 'Pick the email template.';
        case 'notify':
            if (!action.owner && !action.manager && !action.users.length && !action.roleIds.length) return 'Pick who gets the alert.';
            if (!action.title.trim()) return 'Write the alert title.';
            return unknownText(action.title, known) ?? unknownText(action.message, known);
        case 'webhook':
            return /^https:\/\/[^\s/]+/i.test(action.url.trim()) ? null : 'Enter an address that starts with https://';
    }
}

/** The action as the API takes it. */
export function actionForApi(a: DraftAction): WorkflowAction {
    switch (a.type) {
        case 'setField':
            return { type: 'setField', fieldKey: a.fieldKey, value: a.value === undefined ? null : typeof a.value === 'string' ? a.value.trim() : a.value };
        case 'assign':
            return { type: 'assign', username: a.username };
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
            return { type: 'sendEmail', templateId: a.templateId };
        case 'notify':
            return { type: 'notify', owner: a.owner, manager: a.manager, users: a.users, roleIds: a.roleIds, title: a.title.trim(), message: a.message };
        case 'webhook':
            return { type: 'webhook', url: a.url.trim() };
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
    onChange: (next: DraftAction) => void;
}

const userLabel = (u: CrmUser) => (u.status && u.status !== 'Active' ? `${u.name || u.username} (inactive)` : u.name || u.username);

/** The settings of one action, by its type. */
export function WorkflowActionEditor({ module, action, options, catalog, catalogLoading, users, issue, onChange }: WorkflowActionEditorProps) {
    // Grouped Admins, Managers, Team, each with its role tag (CRM-500).
    const activeUsers = useMemo(() => sortByUserTier(users.filter((u) => u.status === 'Active')), [users]);
    const findUser = (username: string | null) => users.find((u) => u.username.toLowerCase() === (username ?? '').toLowerCase()) ?? null;
    const shortRef = useRef<HTMLInputElement | null>(null);
    const longRef = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);
    const lastFocus = useRef<'short' | 'long'>('short');
    const set = (patch: Partial<DraftAction>) => onChange({ ...action, ...patch } as DraftAction);

    /** Merge text actions: "Insert field" puts a tag where the cursor was, in the short (subject / title) or long text. */
    const mergePicker = (shortKey: 'subject' | 'title', longKey: 'remarks' | 'message') => {
        const insert = (tag: string) => {
            const a = action as Record<string, unknown>;
            const which = lastFocus.current;
            const el = which === 'short' ? shortRef.current : longRef.current;
            const key = which === 'short' ? shortKey : longKey;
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

    let body: React.ReactNode = null;
    switch (action.type) {
        case 'setField': {
            const field = options.settableFields.find((f) => f.key === action.fieldKey) ?? null;
            body = (
                <>
                    <Autocomplete
                        size="small"
                        options={options.settableFields}
                        value={field}
                        getOptionLabel={(f) => f.label}
                        isOptionEqualToValue={(a, b) => a.key === b.key}
                        renderOption={(props, f) => keyedOption(props, f.key, f.label)}
                        onChange={(_, f) => set({ fieldKey: f?.key ?? '', value: undefined })}
                        renderInput={(params) => <TextField {...params} label="Field" placeholder="Pick a field" sx={inputSx} />}
                        sx={{ width: '100%', maxWidth: 420 }}
                    />
                    {field && (
                        <>
                            {action.value !== null && <MassValueInput key={field.key} module={module} field={field} value={action.value} onChange={(value) => set({ value })} />}
                            {!field.isRequired && (
                                <FormControlLabel
                                    control={<Checkbox size="small" checked={action.value === null} onChange={(e) => set({ value: e.target.checked ? null : undefined })} />}
                                    label={<Typography sx={{ fontSize: '0.84rem' }}>Clear the value</Typography>}
                                />
                            )}
                        </>
                    )}
                </>
            );
            break;
        }
        case 'assign':
            body = (
                <Autocomplete
                    size="small"
                    options={activeUsers}
                    value={findUser(action.username)}
                    getOptionLabel={userLabel}
                    isOptionEqualToValue={(a, b) => a.username === b.username}
                    groupBy={(u) => userTierGroup(u)}
                    renderOption={(props, o) => userOptionRow(props, o.username, userLabel(o), o)}
                    onChange={(_, u) => set({ username: u?.username ?? '' })}
                    renderInput={(params) => <TextField {...withUserRoleTag(params, findUser(action.username))} label={`New ${options.ownerLabel ?? 'owner'}`} sx={inputSx} />}
                    sx={{ width: '100%', maxWidth: 420 }}
                />
            );
            break;
        case 'createActivity':
            body = (
                <>
                    <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) minmax(0, 1fr)' } }}>
                        <TextField select size="small" label="Activity type" value={action.activityType} onChange={(e) => set({ activityType: e.target.value })} sx={inputSx}>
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
                            <FormControlLabel value="owner" control={<Radio size="small" />} label={`The record's ${options.ownerLabel}`} sx={{ '& .MuiFormControlLabel-label': { fontSize: '0.84rem' } }} />
                        )}
                        <FormControlLabel value="user" control={<Radio size="small" />} label="This person" sx={{ '& .MuiFormControlLabel-label': { fontSize: '0.84rem' } }} />
                    </RadioGroup>
                    {action.assignTo === 'user' && (
                        <Autocomplete
                            size="small"
                            options={activeUsers}
                            value={findUser(action.username)}
                            getOptionLabel={userLabel}
                            isOptionEqualToValue={(a, b) => a.username === b.username}
                            groupBy={(u) => userTierGroup(u)}
                    renderOption={(props, o) => userOptionRow(props, o.username, userLabel(o), o)}
                            onChange={(_, u) => set({ username: u?.username ?? null })}
                            renderInput={(params) => <TextField {...withUserRoleTag(params, findUser(action.username))} label="Person" sx={inputSx} />}
                            sx={{ width: '100%', maxWidth: 420 }}
                        />
                    )}
                </>
            );
            break;
        case 'sendEmail': {
            const templates = options.emailTemplates ?? [];
            body = templates.length ? (
                <>
                    <TextField select size="small" label="Email template" value={action.templateId} onChange={(e) => set({ templateId: e.target.value })} sx={{ ...inputSx, maxWidth: 420 }}>
                        {templates.map((t) => (
                            <MenuItem key={t.id} value={t.id}>
                                {t.name}
                                {t.module === 'general' ? ' (general)' : ''}
                            </MenuItem>
                        ))}
                    </TextField>
                    <Typography sx={hintSx}>
                        Goes to the record&apos;s email (or its contact&apos;s), from the CRM mailbox, with replies to the owner. Quotations attach their PDF. Addresses that opted out are skipped.
                    </Typography>
                </>
            ) : (
                <Typography sx={hintSx}>There are no shared email templates for this module yet. Add one on the Email templates page and share it.</Typography>
            );
            break;
        }
        case 'notify': {
            const roleValue = action.roleIds.map((id) => options.roles.find((r) => r.id === id) ?? { id, name: `Role ${id}` });
            body = (
                <>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2 }}>
                        {options.ownerLabel && (
                            <>
                                <FormControlLabel
                                    control={<Checkbox size="small" checked={action.owner} onChange={(e) => set({ owner: e.target.checked })} />}
                                    label={<Typography sx={{ fontSize: '0.84rem' }}>The record&apos;s {options.ownerLabel}</Typography>}
                                />
                                <FormControlLabel
                                    control={<Checkbox size="small" checked={action.manager} onChange={(e) => set({ manager: e.target.checked })} />}
                                    label={<Typography sx={{ fontSize: '0.84rem' }}>Their manager</Typography>}
                                />
                            </>
                        )}
                    </Box>
                    <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' } }}>
                        <Autocomplete
                            multiple
                            size="small"
                            options={activeUsers}
                            value={action.users.map((u) => findUser(u) ?? ({ username: u, name: u } as CrmUser))}
                            getOptionLabel={userLabel}
                            isOptionEqualToValue={(a, b) => a.username === b.username}
                            groupBy={(u) => userTierGroup(u)}
                    renderOption={(props, o) => userOptionRow(props, o.username, userLabel(o), o)}
                            onChange={(_, next) => set({ users: next.slice(0, MAX_NOTIFY_USERS).map((u) => u.username) })}
                            renderValue={userChips(userLabel, (u) => u.username)}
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
        case 'webhook':
            body = (
                <>
                    <TextField
                        size="small"
                        label="Web address"
                        placeholder="https://example.com/hooks/crm"
                        value={action.url}
                        onChange={(e) => set({ url: e.target.value })}
                        slotProps={{ htmlInput: { maxLength: 2000, inputMode: 'url' } }}
                        sx={inputSx}
                    />
                    <Typography sx={hintSx}>
                        The CRM sends the record as JSON (POST) to this address. It must be https on a public server; put any secret token in the address.
                    </Typography>
                </>
            );
            break;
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
