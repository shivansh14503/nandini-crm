'use client';

import React from 'react';
import { Autocomplete, TextField } from '@mui/material';
import { useController, useFormContext } from 'react-hook-form';
import { keyedOption } from '@/components/common/keyedOption';
import { FormField, fieldSx } from '@/components/forms/FormField';
import { useFormMode } from '@/context/FormModeContext';
import { useHelpdeskTeamOptions } from '@/hooks/queries/useHelpdeskTeams';
import type { HelpdeskTeamOption } from '@/types/helpdeskTeam.types';
import type { TicketFormData } from '@/types/ticket.types';

export interface TicketTeamFieldProps {
    /** Called after the user picks or clears the team. */
    onTeamChange?: (team: HelpdeskTeamOption | null) => void;
}

/**
 * The ticket form's Helpdesk Team (SVC-01): one of the teams of Admin › Service setup › Helpdesk Teams, or empty.
 * Keeps `teamId` (what is saved) and `team` (its name, what is shown) together.
 */
export function TicketTeamField({ onTeamChange }: TicketTeamFieldProps) {
    const { setValue } = useFormContext<TicketFormData>();
    const { field, fieldState } = useController<TicketFormData, 'teamId'>({ name: 'teamId' });
    const name = useController<TicketFormData, 'team'>({ name: 'team' }).field.value ?? '';
    const isView = useFormMode().mode === 'view';
    const { data, isLoading } = useHelpdeskTeamOptions(!isView);
    const teamId = field.value ?? null;

    // A team removed or archived since stays shown on its ticket until another is picked.
    const listed = data?.teams ?? [];
    const current: HelpdeskTeamOption | null = teamId === null ? null : (listed.find((t) => t.id === teamId) ?? { id: teamId, name });

    return (
        <FormField name="team" label="Helpdesk Team" hint="The ticket can wait in the team’s queue until someone takes it." viewValue={name} size="md">
            <Autocomplete
                size="small"
                options={listed}
                loading={isLoading}
                value={current}
                getOptionLabel={(t) => t.name}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                renderOption={(props, t) => keyedOption(props, t.id, t.name)}
                noOptionsText="No helpdesk teams yet"
                onChange={(_, next) => {
                    field.onChange(next?.id ?? null);
                    setValue('team', next?.name ?? '', { shouldDirty: true });
                    onTeamChange?.(next);
                }}
                onBlur={field.onBlur}
                renderInput={(params) => (
                    <TextField
                        {...params}
                        inputRef={field.ref}
                        placeholder="No team"
                        error={Boolean(fieldState.error)}
                        helperText={fieldState.error?.message}
                        slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps?.htmlInput, 'aria-label': 'Helpdesk Team' } }}
                        sx={fieldSx}
                    />
                )}
            />
        </FormField>
    );
}
