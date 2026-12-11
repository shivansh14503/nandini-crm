'use client';

import React, { useState } from 'react';
import { Box, Chip, IconButton, Tooltip, Typography } from '@mui/material';
import PersonOffOutlinedIcon from '@mui/icons-material/PersonOffOutlined';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import { useFormContext, useWatch, type FieldPath, type FieldValues, type PathValue } from 'react-hook-form';
import { FormField } from '../FormField';
import { LOOKUP_FIELD_SIZE, type FieldSize } from '../fieldSizing';
import { UserLookupModal } from '@/components/common/lookup';
import { UserAvatar } from '@/components/common/UserAvatar';
import { findCrmUser } from '@/services/masterData.store';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { useFormMode } from '@/context/FormModeContext';
import { StatusChip } from '@/components/settings/integrations/integrationUi';
import { useBusinessToday, userAwayStatus } from '@/utils/userAvailability';

export interface RhfAssignedUserCardProps<T extends FieldValues> {
    name: FieldPath<T>;
    label?: string;
    required?: boolean;
    /** Outlined pill beside the change button (e.g. "Primary Rep"). Pass an empty string to hide it. */
    roleBadge?: string;
    hint?: string;
    /** Called with the picked username in addition to updating the form, for forms that mirror values elsewhere. */
    onValueChange?: (username: string) => void;
    /** Width token (default: the shared picker-field width, like every field that opens a lookup modal). */
    fieldSize?: FieldSize;
    /** Shows an "Unassign" button that empties the field (a ticket left in its helpdesk team's queue). */
    clearable?: boolean;
    /** The card's second line while nobody is assigned (default "No user assigned"). */
    emptyText?: string;
}

/**
 * React Hook Form bound "assigned user" card: avatar, full name, role • department and a button that
 * opens the user directory. Stores the picked user's username. Must be rendered inside a `FormProvider`.
 */
export function RhfAssignedUserCard<T extends FieldValues>({
    name,
    label = 'Assigned to (Account Executive)',
    required = true,
    roleBadge = 'Primary Rep',
    hint,
    onValueChange,
    fieldSize = LOOKUP_FIELD_SIZE,
    clearable,
    emptyText = 'No user assigned',
}: RhfAssignedUserCardProps<T>) {
    const { control, setValue } = useFormContext<T>();
    const assignedUsername = (useWatch({ control, name }) as string | undefined) || '';
    const [lookupOpen, setLookupOpen] = useState(false);
    const isView = useFormMode().mode === 'view';
    // Re-renders once the user directory loads (API mode), so the card shows the person, not just the username.
    useMasterData();
    const today = useBusinessToday();

    const user = findCrmUser(assignedUsername);
    const displayName = user?.name || assignedUsername || 'Unassigned';
    const subtitle = user
        ? `${user.role} • ${user.department}`
        : assignedUsername
          ? 'Not in user directory'
          : emptyText;

    // Out of office / on leave: still assignable, but the person picking sees it.
    const away = userAwayStatus(user, today);

    const handleSelect = (username: string) => {
        setValue(name, username as PathValue<T, FieldPath<T>>, { shouldDirty: true, shouldValidate: true });
        onValueChange?.(username);
    };

    return (
        <FormField
            name={name}
            label={label}
            required={required}
            hint={hint}
            viewValue={assignedUsername ? [displayName, subtitle, away?.label].filter(Boolean).join(' • ') : ''}
            size={fieldSize}
            fit={null}
            sx={{ mb: 0 }}
        >
            <Box
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 1,
                    p: 1.5,
                    border: '1px solid var(--mui-palette-border-main)',
                    borderRadius: '8px',
                    backgroundColor: 'var(--mui-palette-background-paper)',
                    transition: 'border-color 0.15s ease',
                    '&:hover': { borderColor: 'var(--mui-palette-border-strong)' },
                }}
            >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
                    <UserAvatar name={displayName} photoUrl={user?.photoUrl} size={32} sx={{ fontSize: '0.78rem' }} />
                    <Box sx={{ minWidth: 0 }}>
                        <Typography noWrap sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--mui-palette-text-primary)', lineHeight: 1.2 }}>
                            {displayName}
                        </Typography>
                        <Typography noWrap sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', mt: 0.2 }}>
                            {subtitle}
                        </Typography>
                        {away && (
                            <Box sx={{ mt: 0.5, display: 'flex', minWidth: 0, maxWidth: '100%' }}>
                                <StatusChip tone="warning" title={`${away.label}: ${away.title}`} truncate>
                                    {away.label}
                                </StatusChip>
                            </Box>
                        )}
                    </Box>
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
                    {roleBadge && (
                        <Chip
                            label={roleBadge}
                            size="small"
                            variant="outlined"
                            sx={{ fontSize: '0.7rem', height: 22, borderColor: 'var(--mui-palette-border-strong)', color: 'var(--crm-slate-600)', backgroundColor: 'var(--mui-palette-background-subtle)', fontWeight: 500 }}
                        />
                    )}
                    {!isView && clearable && assignedUsername && (
                        <Tooltip title="Unassign">
                            <IconButton
                                size="small"
                                aria-label="Unassign"
                                onClick={() => handleSelect('')}
                                sx={{
                                    color: 'var(--mui-palette-text-secondary)',
                                    width: 28,
                                    height: 28,
                                    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
                                }}
                            >
                                <PersonOffOutlinedIcon sx={{ fontSize: 18 }} />
                            </IconButton>
                        </Tooltip>
                    )}
                    {!isView && (
                        <Tooltip title="Change assigned user">
                            <IconButton
                                size="small"
                                aria-label="Change assigned user"
                                onClick={() => setLookupOpen(true)}
                                sx={{ color: 'var(--mui-palette-text-secondary)', width: 28, height: 28, '&:hover': { color: 'var(--crm-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' } }}
                            >
                                <PersonOutlinedIcon sx={{ fontSize: 18 }} />
                            </IconButton>
                        </Tooltip>
                    )}
                </Box>
            </Box>
            <UserLookupModal
                open={lookupOpen}
                onClose={() => setLookupOpen(false)}
                onSelect={(selected) => handleSelect(selected.username)}
                selectedValue={assignedUsername}
            />
        </FormField>
    );
}
