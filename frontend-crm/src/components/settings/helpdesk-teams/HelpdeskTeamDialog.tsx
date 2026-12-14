'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography, useMediaQuery, useTheme } from '@mui/material';
import { keyedOption } from '@/components/common/keyedOption';
import { sortByUserTier, userOptionRow, userTierGroup, withUserRoleTag } from '@/components/common/UserRoleTag';
import { errorMessage, inputSx, LabeledSwitch, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { apiFieldErrors } from '@/components/settings/users/userAdminUi';
import { ROUTES } from '@/config/constants';
import { useSaveHelpdeskTeam } from '@/hooks/queries/useHelpdeskTeams';
import { HELPDESK_TEAM_EMAIL_MAX_LENGTH, type HelpdeskTeam, type HelpdeskTeamMember, type HelpdeskTeamsAdmin } from '@/types/helpdeskTeam.types';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const hintSx = { fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.45 } as const;

/** One switch with its label and a line saying what it does. */
function SwitchRow({ label, hint, checked, disabled, disabledReason, onChange }: { label: string; hint: React.ReactNode; checked: boolean; disabled?: boolean; disabledReason?: string; onChange: (on: boolean) => void }) {
    return (
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, minWidth: 0 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>{label}</Typography>
                <Typography component="div" sx={hintSx}>
                    {hint}
                </Typography>
            </Box>
            <LabeledSwitch label={label} checked={checked} disabled={disabled} disabledReason={disabledReason} onChange={onChange} />
        </Box>
    );
}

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
    const [emailToTicket, setEmailToTicket] = useState(team?.emailToTicket ?? false);
    const [emailAcknowledge, setEmailAcknowledge] = useState(team?.emailAcknowledge ?? true);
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
    const hasEmail = EMAIL.test(trimmedEmail);
    // The saved address no connection serves: say so while the switch is on (a new address is checked once saved).
    const noConnection = emailToTicket && team !== null && team.email === trimmedEmail.toLowerCase() && team.mailConnection === null;

    const onSave = async () => {
        setTouched(true);
        if (!group || (trimmedEmail && !EMAIL.test(trimmedEmail))) return;
        const readsMail = emailToTicket && hasEmail;
        setError(null);
        setFieldErrors({});
        try {
            await save.mutateAsync({ id: group.id, payload: { leadId, email: trimmedEmail || null, emailToTicket: readsMail, emailAcknowledge } });
            onSaved(group.name, !team);
        } catch (err) {
            const fields = apiFieldErrors(err);
            setFieldErrors(fields);
            setError(fields.id || fields.email || fields.leadId || fields.emailToTicket ? null : errorMessage(err, 'Could not save the team.'));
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
                        // Grouped Admins, Managers, Team, each with its role tag (CRM-500).
                        options={sortByUserTier(people, (p) => p.username)}
                        value={lead}
                        disabled={save.isPending}
                        getOptionLabel={(p) => p.name}
                        groupBy={(p) => userTierGroup(p.username)}
                        isOptionEqualToValue={(a, b) => a.id === b.id}
                        renderOption={(props, p) => userOptionRow(props, p.id, p.name, p.username)}
                        onChange={(_, next) => setLeadId(next?.id ?? null)}
                        renderInput={(params) => (
                            <TextField
                                {...withUserRoleTag(params, lead?.username)}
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
                    <Box
                        component="fieldset"
                        sx={{ m: 0, p: 1.5, border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}
                    >
                        <Typography component="legend" sx={{ px: 0.5, fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                            Support mailbox
                        </Typography>
                        <SwitchRow
                            label="Email to ticket"
                            checked={emailToTicket && hasEmail}
                            disabled={save.isPending || !hasEmail}
                            disabledReason="Add the team’s email address first."
                            onChange={setEmailToTicket}
                            hint={
                                <>
                                    New mail to the Team Email opens a ticket in this team’s queue, and replies join their ticket. The address must be a mailbox on a domain
                                    your Google Workspace or Microsoft 365 connection reads, with mail access (
                                    <Box component={Link} href={ROUTES.ADMIN_INTEGRATIONS} sx={{ color: 'var(--crm-text-blue-700)', fontWeight: 600 }}>
                                        Integrations
                                    </Box>
                                    ). Only mail received after you switch it on is read.
                                </>
                            }
                        />
                        <SwitchRow
                            label="Send an acknowledgement"
                            checked={emailAcknowledge}
                            disabled={save.isPending || !(emailToTicket && hasEmail)}
                            disabledReason="Turn on Email to ticket first."
                            onChange={setEmailAcknowledge}
                            hint="The sender of a new email ticket gets a reply with its ticket number (Admin › Email › Templates, Ticket acknowledgement)."
                        />
                        {fieldErrors.emailToTicket && <Alert severity="error">{fieldErrors.emailToTicket}</Alert>}
                        {noConnection && (
                            <Alert severity="warning">No mail connection reads this address’s domain yet, so no tickets are opened from it. Set one up on Integrations, with mail access.</Alert>
                        )}
                    </Box>
                    <Typography sx={hintSx}>Teams work the company’s Business Hours.</Typography>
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
