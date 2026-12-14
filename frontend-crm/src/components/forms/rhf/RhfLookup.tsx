'use client';

import { formatPersonName } from '@/utils/personName';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { get as getFieldValue, useController, type FieldPath, type FieldValues } from 'react-hook-form';
import { FormField } from '../FormField';
import { LookupField } from '../LookupField';
import { LOOKUP_FIELD_SIZE, resolveFieldSize, type FieldSize } from '../fieldSizing';
import { RecordLookupModal, LOOKUP_DISPLAY_VALUE } from '@/components/common/lookup';
import { isServerResolvedLookupKind, resolveLookupRecordValue } from '@/components/common/lookup/RecordLookupModal';
import { UserAwayChip } from '@/components/common/UserAwayChip';
import { sortByUserTier, UserOptionContent, UserRoleTag, userTierGroup } from '@/components/common/UserRoleTag';
import { findCrmUser, findPickerUser, formatCrmUserDisplay, getAssignableUserNames, getPickerUserNames } from '@/services/masterData.store';
import { useLookupSuggestions, type LookupSuggestionKind } from '@/hooks/queries/useRecordLookups';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { splitMulti, type LookupCopy, type LookupFilterValues, type LookupKind, type LookupRecordMap, type UserPickerPool } from '@/types/lookup.types';
import { useConfiguredPlaceholder } from '@/context/FormConfigContext';
import { FieldErrorOrNote } from '../DuplicateNotices';

/** How long typing must pause before typed text is resolved to its record. */
const RESOLVE_TYPING_DELAY_MS = 250;

export interface RhfLookupProps<T extends FieldValues, K extends LookupKind = LookupKind> {
    name: FieldPath<T>;
    label: string;
    options?: string[];
    required?: boolean;
    hint?: React.ReactNode;
    placeholder?: string;
    disabled?: boolean;
    /**
     * Wires the `[ > ]` button to a built-in picker. `custom` (default) defers to `onLookupClick`.
     * For `user`, autocomplete suggestions default to the active user directory when `options` is omitted.
     */
    lookupType?: K | 'custom';
    /** Handler for the `[ > ]` button when `lookupType` is `custom`. */
    onLookupClick?: () => void;
    /** Which user property is written into the field for `lookupType="user"` (default `username`). */
    userValueField?: 'username' | 'name';
    /**
     * `lookupType="user"`: `assign` (default) offers the people the signed-in person may assign records to (Admin ›
     * Assignment rules); `people` every colleague their pickers list (Lead Given By, Prepared For).
     */
    userPool?: UserPickerPool;
    /**
     * Fired with the full record when one is picked from the modal, or when the typed /
     * autocompleted value exactly matches a record — e.g. to auto-populate sibling fields.
     */
    onSelectRecord?: (record: LookupRecordMap[K]) => void;
    /** Fired once when a non-empty value is cleared, via the [X] button or by deleting the text. */
    onClearRecord?: () => void;
    /** Width token for input + action buttons (default `md` for user lookups, `lg` otherwise). */
    fieldSize?: FieldSize;
    /** Values (case-insensitive) left out of the auto-built suggestions, e.g. a record's own name. */
    excludeValues?: string[];
    /** Most characters the input accepts (typed or pasted). */
    maxLength?: number;
    /**
     * Name-cases typed text (default: on for contact lookups). Off for fields where a company or campaign can be
     * typed instead of a person, so "KPMG India" isn't saved as "Kpmg India".
     */
    nameCase?: boolean;
    /**
     * `user` lookups only: someone outside the CRM can be typed as well. The username is stored only when a user is
     * picked or their full name is typed exactly, so typing "Rajesh Kumar & Associates" or a name that starts with a
     * username isn't turned into that user part-way.
     */
    freeText?: boolean;
    /**
     * Filter values the picker opens with. For `opportunity`, an `organizationName` also narrows the suggestions
     * to that organization's opportunities and is preferred when a typed label matches several.
     */
    lookupFilters?: LookupFilterValues;
    /** Filters the picker always applies and shows locked (e.g. Customer Type = Partner for a Partner Company). */
    lockedLookupFilters?: LookupFilterValues;
    /** The picker's wording for this field (e.g. "Partner Company Search"); see LookupCopy. */
    lookupCopy?: LookupCopy;
    /**
     * A plain autocomplete (type to filter, pick from the list): no `[ > ]` button, no picker modal and no separate
     * `[X]` button. E.g. the quotation's Prepared For (Jira CRM-200).
     */
    plain?: boolean;
}

/** React Hook Form bound lookup/autocomplete built on the shared {@link LookupField}. */
export function RhfLookup<T extends FieldValues, K extends LookupKind = LookupKind>({
    name,
    label,
    options,
    required,
    hint,
    placeholder: codedPlaceholder = 'Type or select...',
    disabled,
    lookupType = 'custom',
    onLookupClick,
    userValueField = 'username',
    userPool = 'assign',
    onSelectRecord,
    onClearRecord,
    fieldSize,
    excludeValues,
    maxLength,
    nameCase,
    freeText = false,
    lookupFilters,
    lockedLookupFilters,
    lookupCopy,
    plain = false,
}: RhfLookupProps<T, K>) {
    const { field, fieldState, formState } = useController<T>({ name });
    const placeholder = useConfiguredPlaceholder(name, codedPlaceholder);
    const [modalOpen, setModalOpen] = useState(false);
    const value = (field.value as string) ?? '';

    const kind: K | null = lookupType === 'custom' ? null : lookupType;
    // Organization names are stored uppercase.
    const uppercase = kind === 'organization' || /organizationName$/.test(name);
    // Contact person names are name-cased (CA kept uppercase).
    const personName = nameCase ?? (kind === 'contact' || /contact(Person)?Name$/.test(name));
    // The form keeps the username (API contract); the input and read-only view show the full name.
    const storesUsername = kind === 'user' && userValueField === 'username';
    // Free text: only a stored username is shown as its user's name; anything else stays exactly as typed.
    const userOfValue = storesUsername && freeText ? findCrmUser(value) : undefined;
    const displayValue = !storesUsername ? value : freeText ? (userOfValue?.username === value ? userOfValue.name : value) : formatCrmUserDisplay(value);
    // The user the form was loaded with (a record's current assignee), which typing may resolve back to even when the
    // assignment rules leave them out of this picker. Only the loaded value counts, never text typed since.
    const heldUser = kind === 'user' ? (getFieldValue(formState.defaultValues, name) as string | undefined) : undefined;
    // Every picker field (user, organization, contact…) shares one default width so they line up.
    const size = resolveFieldSize(name, 'lookup', fieldSize ?? LOOKUP_FIELD_SIZE);
    // Subscribes to the user directory so suggestions fill in once it loads (API mode).
    const { users } = useMasterData();
    // Suggestions come from the server as the user types (GET /api/lookups/*, Active referrals from the list engine):
    // no field downloads a whole table (CRM-153). Asked once
    // the field is focused, so forms and drawers in view mode ask nothing; the previous suggestions stay while the
    // next arrive.
    const [interacted, setInteracted] = useState(false);
    const suggestionKind: LookupSuggestionKind | null =
        kind === 'organization' || kind === 'contact' || kind === 'opportunity' || kind === 'referral' ? kind : null;
    const excludeKey = excludeValues?.map((v) => v.trim().toLowerCase()).filter(Boolean).join('\u0000') ?? '';
    const excludedCount = excludeKey ? excludeKey.split('\u0000').length : 0;
    const opportunityOrg = lookupFilters?.organizationName?.trim() ?? '';
    // A picker whose Customer Type is locked (Partner Company: Partner) suggests those organizations only.
    const lockedCustomerTypes = useMemo(() => splitMulti(lockedLookupFilters?.customerType), [lockedLookupFilters?.customerType]);
    const serverSuggestions = useLookupSuggestions(suggestionKind ?? 'organization', displayValue, {
        enabled: Boolean(suggestionKind) && !options && interacted && !disabled,
        // Room for the excluded names, so up to 50 still show.
        limit: 50 + excludedCount,
        // Organizations: names containing the text, then the same / similar legal names (as LookupField did).
        similar: kind === 'organization' || undefined,
        customerType: kind === 'organization' && lockedCustomerTypes.length ? lockedCustomerTypes : undefined,
        // Opportunities of the form's organization (contains, as the picker's filter); contacts who left their job aren't offered.
        organizationName: kind === 'opportunity' ? opportunityOrg || undefined : undefined,
        // A picker locked to Sales Stages (a contract's: Closed Won, CRM-461) suggests opportunities at those only.
        salesStage: kind === 'opportunity' ? lockedLookupFilters?.salesStage || undefined : undefined,
        pickable: kind === 'contact' ? true : undefined,
    });
    const serverNames = suggestionKind && !options ? serverSuggestions.names : undefined;
    const suggestions = useMemo(() => {
        // User fields always suggest active users by full name; caller-supplied username lists are ignored.
        // Grouped Admins, Managers, then Team (CRM-500).
        if (kind === 'user') return sortByUserTier(userPool === 'assign' ? getAssignableUserNames() : getPickerUserNames());
        if (options) return options;
        if (!serverNames) return undefined;
        const excluded = new Set(excludeKey ? excludeKey.split('\u0000') : []);
        return excluded.size ? serverNames.filter((n) => !excluded.has(n.trim().toLowerCase())).slice(0, 50) : serverNames;
        // `users` is the re-render trigger for user suggestions; getAssignableUsernames reads the same directory.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [options, kind, users, serverNames, excludeKey, userPool]);
    const serverMatched = Boolean(serverNames);

    // Typed text → its record (to fill sibling fields): organizations, contacts, opportunities and referrals ask the
    // server (POST /api/<module>/resolve). A picked suggestion is resolved at once, typing once it pauses; an answer
    // only applies while the field still holds the text it was asked for.
    const queryClient = useQueryClient();
    const latestValueRef = useRef<string | null>(null);
    const resolveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const onSelectRecordRef = useRef(onSelectRecord);
    useEffect(() => {
        onSelectRecordRef.current = onSelectRecord;
    }, [onSelectRecord]);
    useEffect(
        () => () => {
            if (resolveTimerRef.current) clearTimeout(resolveTimerRef.current);
            latestValueRef.current = null;
        },
        []
    );
    const resolveTyped = useCallback(
        (next: string, immediate: boolean) => {
            if (!kind) return;
            if (resolveTimerRef.current) clearTimeout(resolveTimerRef.current);
            latestValueRef.current = next;
            const run = () => {
                resolveLookupRecordValue(queryClient, kind, next, { preferOrganization: opportunityOrg })
                    .then((match) => {
                        if (match && latestValueRef.current === next) onSelectRecordRef.current?.(match);
                    })
                    .catch(() => undefined);
            };
            if (immediate) run();
            else resolveTimerRef.current = setTimeout(run, RESOLVE_TYPING_DELAY_MS);
        },
        [kind, queryClient, opportunityOrg]
    );

    const handleSelect = (record: LookupRecordMap[K]) => {
        if (!kind) return;
        // A pick supersedes any typed text still being resolved.
        if (resolveTimerRef.current) clearTimeout(resolveTimerRef.current);
        latestValueRef.current = null;
        const display =
            kind === 'user' && userValueField === 'name'
                ? (record as LookupRecordMap['user']).name
                : LOOKUP_DISPLAY_VALUE[kind](record);
        field.onChange(display);
        onSelectRecord?.(record);
    };

    // Covers the [X] button (LookupField calls onChange('') first) and backspacing the text away.
    // Only fires when there was something to clear, so empty-to-empty updates stay silent.
    const handleChange = (next: string) => {
        // Users are shown by full name but stored by username; partial text is kept as typed until it matches.
        // Free text matches a full name only, exactly as typed (no trimming, no usernames).
        // Typed text resolves only to someone this picker offers (or the user the field already held).
        const found = storesUsername ? findPickerUser(next, userPool, heldUser) : undefined;
        const matchedUser = freeText && found && found.name.toLowerCase() !== next.toLowerCase() ? undefined : found;
        field.onChange(matchedUser?.status === 'Active' ? matchedUser.username : next);
        if (!next.trim()) {
            latestValueRef.current = null;
            if (resolveTimerRef.current) clearTimeout(resolveTimerRef.current);
            if (value.trim()) onClearRecord?.();
            return;
        }
        if (!kind || !onSelectRecord || next === displayValue) return;
        if (!isServerResolvedLookupKind(kind)) {
            // Master data (users, nature of calls) resolves at once, as before; users only within the picker's pool.
            if (kind === 'user') {
                const user = findPickerUser(next, userPool, heldUser);
                if (user) onSelectRecord(user as LookupRecordMap[K]);
                return;
            }
            void resolveLookupRecordValue(queryClient, kind, next).then((match) => {
                if (match) onSelectRecord(match);
            });
            return;
        }
        // A suggestion picked from the list (its exact label) resolves at once; typed text once typing pauses.
        const key = next.trim().toLowerCase();
        resolveTyped(next, Boolean(suggestions?.some((n) => n.trim().toLowerCase() === key)));
    };

    return (
        <FormField name={name} label={label} required={required} hint={hint} size={size} fit={null} viewValue={storesUsername ? displayValue : undefined}>
            {/* `display: contents` keeps the layout; focusing the field starts its server suggestions. */}
            <span style={{ display: 'contents' }} onFocus={suggestionKind && !interacted ? () => setInteracted(true) : undefined}>
            <LookupField
                value={displayValue}
                onChange={handleChange}
                uppercase={uppercase}
                formatValue={personName ? formatPersonName : undefined}
                options={suggestions}
                placeholder={placeholder ?? ''}
                required={required}
                disabled={disabled}
                onLookupClick={kind ? () => setModalOpen(true) : onLookupClick}
                plain={plain}
                // Server suggestions are already matched to the text (contains, then similar legal names).
                matchMode={serverMatched ? 'none' : kind === 'organization' ? 'organization' : 'substring'}
                optionsLoading={serverMatched && serverSuggestions.isFetching}
                maxLength={maxLength}
                // Users: grouped Admins / Managers / Team, each with its role tag and role (CRM-500). Away colleagues stay
                // suggested; the chip says so (out of office until …, on leave), as in the picker.
                groupBy={kind === 'user' ? userTierGroup : undefined}
                renderOptionContent={
                    kind === 'user'
                        ? (option) => <UserOptionContent name={option} user={option} adornment={<UserAwayChip user={findCrmUser(option)} />} />
                        : undefined
                }
                valueAdornment={kind === 'user' && value ? <UserRoleTag user={value} /> : undefined}
            />
            </span>
            <FieldErrorOrNote name={name} error={fieldState.error} sx={{ mx: 1.75 }} />
            {kind && !plain && (
                <RecordLookupModal<K>
                    kind={kind}
                    open={modalOpen}
                    onClose={() => setModalOpen(false)}
                    onSelect={handleSelect}
                    selectedValue={value}
                    initialFilterValues={lookupFilters}
                    lockedFilterValues={lockedLookupFilters}
                    copy={lookupCopy}
                    userPool={userPool}
                />
            )}
        </FormField>
    );
}
