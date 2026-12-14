'use client';

import React, { useMemo, useState } from 'react';
import {
    Alert,
    Autocomplete,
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
    TextField,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import ScienceOutlinedIcon from '@mui/icons-material/ScienceOutlined';
import { AssignmentExplanation } from '@/components/common/AssignmentExplanation';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useAssignmentGroups, useAssignmentTeams, useAssignmentTest } from '@/hooks/queries/useAutoAssignment';
import { validateConditions, isConditionGroup, type ConditionField } from '@/lib/conditions/conditions';
import { getCrmUsers } from '@/services/masterData.store';
import { sortByUserTier, userChips, userOptionRow, userTierGroup, withUserRoleTag } from '@/components/common/UserRoleTag';
import {
    ASSIGN_METHODS,
    ASSIGN_METHOD_LABELS,
    TEAM_ASSIGN_MODULES,
    type AssignMethod,
    type AssignmentRule,
    type AssignmentRuleInput,
    type AutoAssignModule,
} from '@/types/autoAssignment.types';
import { ConditionBuilder } from '@/components/settings/conditions/ConditionBuilder';
import { keyedOption } from '@/components/common/keyedOption';
import { ASSIGNMENT_MODULE_TEXT } from './assignmentModules';

const labelSx = { fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-700)', mb: 0.75 } as const;

const METHOD_HINTS: Record<AssignMethod, string> = {
    user: 'Every matching record goes to this person (unless they are away: then the next rule is tried).',
    roundRobin: 'The people take turns, in name order. People who are inactive or out of office are skipped.',
    leastOpen: 'Whoever has the fewest open records gets it; a tie goes to the next in turn.',
    queue: 'Nobody is assigned: the ticket waits in the helpdesk team’s queue until a member takes it.',
};

const POOL_METHODS: readonly AssignMethod[] = ['roundRobin', 'leastOpen'];

const emptyRule = (): AssignmentRuleInput => ({
    name: '',
    conditions: { match: 'all', conditions: [] },
    onlyDuringBusinessHours: false,
    method: 'roundRobin',
    assignee: null,
    pool: { users: [], groupIds: [] },
    teamId: null,
});

interface RuleEditorDialogProps {
    module: AutoAssignModule;
    /** The rule being edited; null adds one. */
    rule: AssignmentRule | null;
    fields: readonly ConditionField[];
    saving: boolean;
    onSave: (input: AssignmentRuleInput) => Promise<void>;
    onClose: () => void;
}

/**
 * Add or edit an auto-assignment rule (AUT-02): name, conditions, "only during business hours", whom it assigns to
 * (one person, take turns, fewest open records; people and security groups; for tickets also a helpdesk team, or
 * nobody yet: the team's queue), and "Test on a record" (F-05): what this
 * rule, as on screen, would do with a saved record. Full screen on phones.
 */
export function RuleEditorDialog({ module, rule, fields, saving, onSave, onClose }: RuleEditorDialogProps) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const [draft, setDraft] = useState<AssignmentRuleInput>(() =>
        rule
            ? { name: rule.name, conditions: rule.conditions, onlyDuringBusinessHours: rule.onlyDuringBusinessHours, method: rule.method, assignee: rule.assignee, pool: rule.pool, teamId: rule.teamId ?? null }
            : emptyRule(),
    );
    const [error, setError] = useState<string | null>(null);
    const [touched, setTouched] = useState(false);
    const [testRef, setTestRef] = useState('');
    const groups = useAssignmentGroups();
    const text = ASSIGNMENT_MODULE_TEXT[module];
    const withTeams = TEAM_ASSIGN_MODULES.includes(module);
    const teams = useAssignmentTeams(withTeams);
    const teamOptions = teams.data ?? [];
    const methods = withTeams ? ASSIGN_METHODS : ASSIGN_METHODS.filter((m) => m !== 'queue');
    const test = useAssignmentTest();

    // Grouped Admins, Managers, Team, each with its role tag (CRM-500).
    const users = useMemo(() => sortByUserTier(getCrmUsers().filter((u) => u.listed !== false)), []);
    const userOption = (username: string | null) => users.find((u) => u.username.toLowerCase() === (username ?? '').toLowerCase()) ?? null;
    const activeUsers = users.filter((u) => u.status === 'Active');

    const conditionIssues = useMemo(() => {
        const out: Record<string, string> = {};
        for (const p of validateConditions(draft.conditions, fields)) if (p.path.length > 0 && out[p.path[0]] === undefined) out[p.path[0]] = p.message;
        return out;
    }, [draft.conditions, fields]);
    const nameIssue = draft.name.trim() ? null : 'Give the rule a name.';
    const targetIssue =
        draft.method === 'queue'
            ? null
            : draft.method === 'user'
              ? draft.assignee
                  ? null
                  : 'Pick the person.'
              : draft.pool.users.length + draft.pool.groupIds.length > 0
                ? null
                : 'Pick at least one person or group.';
    const teamIssue = draft.method === 'queue' && !draft.teamId ? 'Pick the Helpdesk Team.' : null;
    const hasNested = draft.conditions.conditions.some((c) => isConditionGroup(c));
    const valid = !nameIssue && !targetIssue && !teamIssue && Object.keys(conditionIssues).length === 0;

    const set = (patch: Partial<AssignmentRuleInput>) => {
        setDraft((d) => ({ ...d, ...patch }));
        test.reset();
    };

    const submit = async () => {
        setTouched(true);
        if (!valid) return;
        setError(null);
        try {
            await onSave({
                ...draft,
                name: draft.name.trim(),
                assignee: draft.method === 'user' ? draft.assignee : null,
                pool: POOL_METHODS.includes(draft.method) ? draft.pool : { users: [], groupIds: [] },
                teamId: withTeams ? (draft.teamId ?? null) : null,
            });
        } catch (err) {
            setError(errorMessage(err));
        }
    };

    const runTest = () => {
        if (!testRef.trim() || !valid) {
            setTouched(true);
            return;
        }
        test.mutate({ module, record: testRef.trim(), rule: { ...draft, name: draft.name.trim() || 'This rule' } });
    };

    const groupOptions = groups.data ?? [];

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullScreen={phone} maxWidth="md" fullWidth slotProps={{ paper: { sx: phone ? undefined : phoneDialogPaperSx } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>{rule ? 'Edit rule' : 'Add rule'}</DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
                <TextField
                    label="Rule name"
                    size="small"
                    value={draft.name}
                    onChange={(e) => set({ name: e.target.value })}
                    error={touched && Boolean(nameIssue)}
                    helperText={touched && nameIssue ? nameIssue : `e.g. ${text.ruleNameExample}`}
                    slotProps={{ htmlInput: { maxLength: 120 } }}
                    sx={inputSx}
                />

                <Box>
                    <Typography sx={labelSx}>When a new {text.one}…</Typography>
                    <ConditionBuilder value={draft.conditions} onChange={(conditions) => set({ conditions })} fields={fields} issues={touched ? conditionIssues : {}} />
                    {hasNested && <Typography sx={{ mt: 0.5, fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>Groups made outside this screen are kept as they are.</Typography>}
                    <FormControlLabel
                        sx={{ mt: 1, '& .MuiFormControlLabel-label': { fontSize: '0.82rem' } }}
                        control={<Checkbox size="small" checked={draft.onlyDuringBusinessHours} onChange={(e) => set({ onlyDuringBusinessHours: e.target.checked })} />}
                        label="Only during business hours (outside them, the next rule is tried)"
                    />
                </Box>

                <Box>
                    <Typography sx={labelSx}>…assign it to</Typography>
                    <RadioGroup value={draft.method} onChange={(e) => set({ method: e.target.value as AssignMethod })} sx={{ gap: 0.25 }}>
                        {methods.map((m) => (
                            <FormControlLabel key={m} value={m} control={<Radio size="small" />} label={ASSIGN_METHOD_LABELS[m]} sx={{ '& .MuiFormControlLabel-label': { fontSize: '0.84rem' } }} />
                        ))}
                    </RadioGroup>
                    <Typography sx={{ mb: 1, fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)' }}>{METHOD_HINTS[draft.method]}</Typography>
                    {draft.method === 'queue' ? null : draft.method === 'user' ? (
                        <Autocomplete
                            size="small"
                            options={activeUsers}
                            value={userOption(draft.assignee)}
                            getOptionLabel={(u) => u.name || u.username}
                            groupBy={(u) => userTierGroup(u)}
                            isOptionEqualToValue={(a, b) => a.username === b.username}
                            renderOption={(props, u) => userOptionRow(props, u.username, u.name || u.username, u)}
                            onChange={(_, u) => set({ assignee: u?.username ?? null })}
                            renderInput={(params) => <TextField {...withUserRoleTag(params, userOption(draft.assignee))} label="Person" error={touched && Boolean(targetIssue)} helperText={touched ? targetIssue : null} sx={inputSx} />}
                        />
                    ) : (
                        <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' } }}>
                            <Autocomplete
                                multiple
                                size="small"
                                options={users}
                                value={draft.pool.users.map((u) => userOption(u) ?? { username: u, name: u } as (typeof users)[number])}
                                getOptionLabel={(u) => (u.status && u.status !== 'Active' ? `${u.name || u.username} (inactive)` : u.name || u.username)}
                                groupBy={(u) => userTierGroup(u)}
                                isOptionEqualToValue={(a, b) => a.username === b.username}
                                renderOption={(props, u) => userOptionRow(props, u.username, u.status && u.status !== 'Active' ? `${u.name || u.username} (inactive)` : u.name || u.username, u)}
                                onChange={(_, next) => set({ pool: { ...draft.pool, users: next.map((u) => u.username) } })}
                                renderValue={userChips((u) => (u.status && u.status !== 'Active' ? `${u.name || u.username} (inactive)` : u.name || u.username), (u) => u.username)}
                                renderInput={(params) => <TextField {...params} label="People" sx={inputSx} />}
                            />
                            <Autocomplete
                                multiple
                                size="small"
                                options={groupOptions}
                                loading={groups.isLoading}
                                value={draft.pool.groupIds.map((id) => groupOptions.find((g) => g.id === id) ?? { id, name: `Group ${id}`, isActive: true, parentId: null, members: 0 })}
                                getOptionLabel={(g) => `${g.name}${g.isActive ? '' : ' (archived)'} · ${g.members} ${g.members === 1 ? 'member' : 'members'}`}
                                isOptionEqualToValue={(a, b) => a.id === b.id}
                                renderOption={(props, g) => keyedOption(props, g.id, `${g.name}${g.isActive ? '' : ' (archived)'} · ${g.members} ${g.members === 1 ? 'member' : 'members'}`)}
                                onChange={(_, next) => set({ pool: { ...draft.pool, groupIds: next.map((g) => g.id) } })}
                                renderInput={(params) => <TextField {...params} label="Security groups (with their sub-groups)" sx={inputSx} />}
                            />
                            {touched && targetIssue && (
                                <Typography role="alert" sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-error-main)', gridColumn: '1 / -1' }}>
                                    {targetIssue}
                                </Typography>
                            )}
                        </Box>
                    )}
                </Box>

                {withTeams && (
                    <Autocomplete
                        size="small"
                        options={teamOptions}
                        loading={teams.isLoading}
                        value={draft.teamId ? (teamOptions.find((t) => t.id === draft.teamId) ?? { id: draft.teamId, name: 'A team that no longer exists' }) : null}
                        getOptionLabel={(t) => t.name}
                        isOptionEqualToValue={(a, b) => a.id === b.id}
                        renderOption={(props, t) => keyedOption(props, t.id, t.name)}
                        noOptionsText="No helpdesk teams yet (Admin › Service setup › Helpdesk Teams)"
                        onChange={(_, t) => set({ teamId: t?.id ?? null })}
                        renderInput={(params) => (
                            <TextField
                                {...params}
                                label="Helpdesk Team"
                                required={draft.method === 'queue'}
                                error={touched && Boolean(teamIssue)}
                                helperText={(touched && teamIssue) || (draft.method === 'queue' ? 'The team whose queue the ticket waits in.' : 'Optional: the ticket also goes to this team.')}
                                sx={inputSx}
                            />
                        )}
                        sx={{ maxWidth: { md: 420 } }}
                    />
                )}

                <Box sx={{ p: 1.5, borderRadius: '10px', border: '1px dashed var(--mui-palette-border-strong)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                    <Typography sx={{ ...labelSx, display: 'flex', alignItems: 'center', gap: 0.75 }}>
                        <ScienceOutlinedIcon sx={{ fontSize: 18, color: 'var(--crm-text-blue-600)' }} /> Test on a {text.one}
                    </Typography>
                    <Typography sx={{ mb: 1, fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)' }}>
                        See what this rule, as it is on screen, would do with a saved {text.one}. Nothing is saved or changed.
                    </Typography>
                    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                        <TextField
                            size="small"
                            placeholder={`${text.numberLabel}, e.g. ${text.numberExample}`}
                            value={testRef}
                            onChange={(e) => setTestRef(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    runTest();
                                }
                            }}
                            slotProps={{ htmlInput: { 'aria-label': text.numberLabel } }}
                            sx={{ ...inputSx, flex: '1 1 220px' }}
                        />
                        <Button variant="outlined" onClick={runTest} disabled={test.isPending || !testRef.trim()} sx={secondaryButtonSx}>
                            {test.isPending ? 'Testing…' : 'Test'}
                        </Button>
                    </Box>
                    {test.isError && (
                        <Alert severity="error" sx={{ mt: 1 }}>
                            {errorMessage(test.error)}
                        </Alert>
                    )}
                    {test.data && (
                        <Box sx={{ mt: 1.25, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                            <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                                {[test.data.record.code, test.data.record.name].filter(Boolean).join(' · ')}
                            </Typography>
                            {test.data.decision.outcome === 'rule' ? (
                                <AssignmentExplanation
                                    verb="would be"
                                    explanation={{
                                        outcome: 'rule',
                                        username: test.data.decision.username,
                                        team: test.data.decision.team?.name ?? null,
                                        ruleName: test.data.decision.rule?.name ?? null,
                                        trials: test.data.decision.trials,
                                        businessOpen: test.data.decision.businessOpen,
                                        fallback: null,
                                    }}
                                />
                            ) : (
                                <>
                                    <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>This rule would not pick anyone for this {text.one}.</Typography>
                                    <AssignmentExplanation
                                        verb="would be"
                                        explanation={{ outcome: 'rule', username: null, ruleName: null, trials: test.data.decision.trials, businessOpen: test.data.decision.businessOpen, fallback: null }}
                                    />
                                </>
                            )}
                        </Box>
                    )}
                </Box>

                {error && <Alert severity="error">{error}</Alert>}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} disabled={saving} sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={() => void submit()} disabled={saving} sx={primaryButtonSx}>
                    {saving ? 'Saving…' : rule ? 'Save rule' : 'Add rule'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
