'use client';

import React, { useState } from 'react';
import { Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography, useMediaQuery, useTheme } from '@mui/material';
import { keyedOption } from '@/components/common/keyedOption';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { apiFieldErrors } from '@/components/settings/users/userAdminUi';
import { useSaveHelpdeskTeam } from '@/hooks/queries/useHelpdeskTeams';
import { HELPDESK_TEAM_EMAIL_MAX_LENGTH, type HelpdeskTeam, type HelpdeskTeamMember, type HelpdeskTeamsAdmin } from '@/types/helpdeskTeam.types';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface HelpdeskTeamDialogProps {
    open: boolean;
    /** The team to edit; null to make a Security Group a team. */
    team: HelpdeskTeam | null;
    data: HelpdeskTeamsAdmin;
    onClose: () => void;
    onSaved: (name: string, created: boolean) => void;
}

/** Mounts a fresh form each time it opens. */
export function HelpdeskTeamDialog(props: HelpdeskTeamDialogProps) {
    return props.open ? <HelpdeskTeamEditor {...props} /> : null;
}

function HelpdeskTeamEditor({ open, team, data, onClose, onSaved }: HelpdeskTeamDialogProps) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const save = useSaveHelpdeskTeam();
    const [group, setGroup] = useState<{ id: number; name: string } | null>(team ? { id: team.id, name: team.name } : null);
    const [leadId, setLeadId] = useState<number | null>(team?.leadId ?? null);
    const [email, setEmail] = useState(team?.email ?? '');
    const [touched, setTouched] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

    // A lead deactivated since stays listed (as the team's current lead) until another is picked.
    const currentLead: HelpdeskTeamMember | null = team && team.leadId !== null ? { id: team.leadId, username: '', name: team.leadName, isActive: false } : null;
    const people = currentLead && !data.people.some((p) => p.id === currentLead.id) ? [currentLead, ...data.people] : data.people;
    const lead = people.find((p) => p.id === leadId) ?? null;

    const trimmedEmail = email.trim();
    const groupError = fieldErrors.id || (touched && !group ? 'Security Group is required.' : '');
    const emailError = fieldErrors.email || (touched && trimmedEmail && !EMAIL.test(trimmedEmail) ? 'Enter a valid email address.' : '');

    const onSave = async () => {
        setTouched(true);
        if (!group || (trimmedEmail && !EMAIL.test(trimmedEmail))) return;
        setError(null);
        setFieldErrors({});
        try {
            await save.mutateAsync({ id: group.id, payload: { leadId, email: trimmedEmail || null } });
            onSaved(group.name, !team);
        } catch (err) {
            const fields = apiFieldErrors(err);
            setFieldErrors(fields);
            setError(fields.id || fields.email || fields.leadId ? null : errorMessage(err, 'Could not save the team.'));
        }
    };

    return (
        <Dialog open={open} onClose={save.isPending ? undefined : onClose} fullWidth maxWidth="sm" fullScreen={phone} slotProps={{ paper: { sx: { borderRadius: phone ? 0 : '12px' } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>{team ? `Edit ${team.name}` : 'Add Helpdesk Team'}</DialogTitle>
            <DialogContent dividers sx={{ borderColor: 'var(--mui-palette-border-main)' }}>
                <Box
                    component="form"
                    noValidate
                    onSubmit={(e) => {
                        e.preventDefault();
                        void onSave();
                    }}
                    sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}
                >
                    {error && <Alert severity="error">{error}</Alert>}
                    {!team && (
                        <Autocomplete
                            size="small"
                            options={data.groups}
                            value={group}
                            disabled={save.isPending}
                            getOptionLabel={(g) => g.name}
                            isOptionEqualToValue={(a, b) => a.id === b.id}
                            renderOption={(props, g) => keyedOption(props, g.id, g.name)}
                            onChange={(_, next) => setGroup(next)}
                            noOptionsText="Every active Security Group is already a team."
                            renderInput={(params) => (
                                <TextField
                                    {...params}
                                    required
                                    autoFocus
                                    label="Security Group"
                                    error={Boolean(groupError)}
                                    helperText={groupError || 'The group’s members become the team’s members.'}
                                    sx={inputSx}
                                />
                            )}
                        />
                    )}
                    <Autocomplete
                        size="small"
                        options={people}
                        value={lead}
                        disabled={save.isPending}
                        getOptionLabel={(p) => p.name}
                        isOptionEqualToValue={(a, b) => a.id === b.id}
                        renderOption={(props, p) => keyedOption(props, p.id, p.name)}
                        onChange={(_, next) => setLeadId(next?.id ?? null)}
                        renderInput={(params) => (
                            <TextField
                                {...params}
                                label="Team Lead"
                                error={Boolean(fieldErrors.leadId)}
                                helperText={fieldErrors.leadId || 'Sees and edits every ticket of the team. Doesn’t have to be a member.'}
                                sx={inputSx}
                            />
                        )}
                    />
                    <TextField
                        size="small"
                        type="email"
                        label="Team Email"
                        value={email}
                        disabled={save.isPending}
                        onChange={(e) => setEmail(e.target.value)}
                        error={Boolean(emailError)}
                        helperText={emailError || 'The team’s support address, such as support@yourcompany.com.'}
                        slotProps={{ htmlInput: { maxLength: HELPDESK_TEAM_EMAIL_MAX_LENGTH, autoComplete: 'off' } }}
                        sx={inputSx}
                    />
                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.45 }}>
                        Teams work the company’s Business Hours.
                    </Typography>
                    {/* Enter in a field saves. */}
                    <Box component="button" type="submit" hidden />
                </Box>
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5, flexWrap: 'wrap', gap: 1 }}>
                <Button variant="outlined" sx={{ ...secondaryButtonSx, minHeight: 40 }} disabled={save.isPending} onClick={onClose}>
                    Cancel
                </Button>
                <Button variant="contained" sx={{ ...primaryButtonSx, minHeight: 40 }} disabled={save.isPending} onClick={() => void onSave()}>
                    {save.isPending ? 'Saving…' : team ? 'Save changes' : 'Add team'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
