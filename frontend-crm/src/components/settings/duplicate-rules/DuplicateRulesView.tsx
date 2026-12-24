'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Box, Button, FormControl, InputLabel, MenuItem, Skeleton, Tab, Tabs, Typography, useMediaQuery, useTheme } from '@mui/material';
import { Select } from '@/components/common/Select';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { AppToast } from '@/components/common/AppToast';
import { ConfirmDeleteDialog, errorMessage, inputSx, panelHeaderSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useLeaveGuard } from '@/components/settings/useLeaveGuard';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { MODULE_LABELS } from '@/lib/duplicates/catalog';
import {
    DUP_MODULES,
    MAX_RULES_PER_MODULE,
    RULES_DOC_VERSION,
    compileRulesDoc,
    defaultRulesFor,
    validateModuleRules,
    type DuplicateRule,
    type DuplicateRulesDoc,
    type DupModule,
} from '@/lib/duplicates/rules';
import { ApiClientError } from '@/services/apiClient';
import { findCrmUser } from '@/services/masterData.store';
import type { AdminSettingDto } from '@/types/adminSettings.types';
import { fmtInstant } from '@/utils/formats';
import { DuplicateRuleCard } from './DuplicateRuleCard';
import { DuplicateRuleDialog } from './DuplicateRuleDialog';
import { DuplicateTestPanel } from './DuplicateTestPanel';
import { DUPLICATE_RULES_SETTING_KEY, newRule, storedRules, useRuleFields } from './duplicateRulesUi';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { AdminPageHeader } from '@/components/settings/AdminPageHeader';
import { SaveActions } from '@/components/common/SaveActions';

const LEAVE_MESSAGE = 'You have unsaved duplicate rule changes. Leave this page and lose them?';

type Draft = Record<DupModule, DuplicateRule[]>;

const isConflict = (err: unknown) => err instanceof ApiClientError && (err.details?.code === 'SETTING_VERSION_CONFLICT' || err.status === 409);
const buttonSize = { minHeight: 40 } as const;

/**
 * Admin › Data › Duplicate Rules (DAT-01, Jira CRM-258): per module, what counts as a duplicate (field, comparison,
 * the modules and columns compared with) and whether a match blocks the save, warns with a link to the existing
 * record (the user can save anyway, audited), or is only shown while typing. One company setting
 * (`data.duplicateRules`, versioned: a save after another admin's answers 409). The server does all matching; this
 * page validates with the same rules code the server uses (lib/duplicates, synced from the backend).
 */
export function DuplicateRulesView() {
    const theme = useTheme();
    const wide = useMediaQuery(theme.breakpoints.up('md'));
    const { query, save } = useAdminSetting<DuplicateRulesDoc>(DUPLICATE_RULES_SETTING_KEY);
    // Every field of each module's form can have a rule (CRM-462): the rules are read once the forms have loaded.
    const ruleFields = useRuleFields();
    const [module, setModule] = useState<DupModule>('leads');
    const [draft, setDraft] = useState<Draft | null>(null);
    const [fallbacks, setFallbacks] = useState<DupModule[]>([]);
    const [conflict, setConflict] = useState(false);
    const [editing, setEditing] = useState<DuplicateRule | null>(null);
    const [deleting, setDeleting] = useState<DuplicateRule | null>(null);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });

    // Take the server copy on first load and after every save ("adjust state while rendering").
    const [syncedFrom, setSyncedFrom] = useState<AdminSettingDto<DuplicateRulesDoc> | undefined>(undefined);
    if (query.data && ruleFields && query.data !== syncedFrom) {
        // The rules in force: a stored module that no longer validates falls back to its defaults.
        const compiled = compileRulesDoc(query.data.value, ruleFields.fields);
        setSyncedFrom(query.data);
        setDraft(compiled.modules);
        setFallbacks(compiled.fallbacks);
        setConflict(false);
    }

    const saved = useMemo(() => (query.data && ruleFields ? compileRulesDoc(query.data.value, ruleFields.fields).modules : null), [query.data, ruleFields]);
    const asStored = (doc: Draft) => Object.fromEntries(DUP_MODULES.map((m) => [m, storedRules(doc[m])])) as Draft;
    const dirty = Boolean(draft && saved && JSON.stringify(asStored(draft)) !== JSON.stringify(asStored(saved)));
    useLeaveGuard(dirty, LEAVE_MESSAGE);
    // A stored module list that fell back to its defaults is still stored as it was: Save writes the repaired rules,
    // even with nothing edited (the fallback clears once the saved copy validates).
    const needsRepair = fallbacks.length > 0;
    const canSave = dirty || needsRepair;

    const issuesByModule = useMemo(() => {
        const out = {} as Record<DupModule, ReturnType<typeof validateModuleRules>>;
        if (draft && ruleFields) for (const m of DUP_MODULES) out[m] = validateModuleRules(m, draft[m], { fields: ruleFields.fields[m] });
        return out;
    }, [draft, ruleFields]);
    const invalidModules = DUP_MODULES.filter((m) => (issuesByModule[m]?.length ?? 0) > 0);

    if (query.isPending || (!draft && !query.isError) || !ruleFields) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} aria-busy="true">
                <Skeleton variant="rounded" height={84} sx={{ borderRadius: '12px' }} />
                <Skeleton variant="rounded" height={48} sx={{ borderRadius: '12px' }} />
                <Skeleton variant="rounded" height={260} sx={{ borderRadius: '12px' }} />
            </Box>
        );
    }
    if (!draft || !query.data) {
        return (
            <Alert
                severity="error"
                sx={{ borderRadius: '10px', alignItems: 'center' }}
                action={
                    <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSize }} onClick={() => void query.refetch()} disabled={query.isFetching}>
                        Try again
                    </Button>
                }
            >
                {errorMessage(query.error, 'Could not load the duplicate rules.')}
            </Alert>
        );
    }

    const setting = query.data;
    const changedBy = setting.updatedBy ? findCrmUser(setting.updatedBy)?.name || setting.updatedBy : null;
    const changedAt = fmtInstant(setting.updatedAt);
    const rules = draft[module];
    const moduleIssues = issuesByModule[module] ?? [];
    const ruleIssues = (index: number) => moduleIssues.filter((issue) => issue.path[0] === index).map((issue) => issue.message);
    const listIssues = moduleIssues.filter((issue) => issue.path.length === 0).map((issue) => issue.message);
    const pending = save.isPending;

    const setRules = (next: DuplicateRule[]) => setDraft((d) => (d ? { ...d, [module]: next } : d));
    const replaceRule = (rule: DuplicateRule) => {
        const index = rules.findIndex((r) => r.id === rule.id);
        setRules(index >= 0 ? rules.map((r, i) => (i === index ? rule : r)) : [...rules, rule]);
    };

    const onSave = async () => {
        if (invalidModules.length > 0) {
            setModule(invalidModules[0]);
            setToast({ open: true, severity: 'error', message: `Fix the rules of ${invalidModules.map((m) => MODULE_LABELS[m]).join(', ')} before saving.` });
            return;
        }
        try {
            await save.mutateAsync({ version: RULES_DOC_VERSION, modules: asStored(draft) });
            setToast({ open: true, severity: 'success', message: 'Duplicate rules saved. They apply to the next record anyone saves.' });
        } catch (err) {
            if (isConflict(err)) setConflict(true);
            setToast({ open: true, severity: 'error', message: errorMessage(err, 'Could not save the duplicate rules.') });
        }
    };

    const modulePicker = wide ? (
        <Tabs
            value={module}
            onChange={(_, next: DupModule) => setModule(next)}
            variant="scrollable"
            scrollButtons="auto"
            aria-label="Module"
            sx={{
                minHeight: 44,
                borderBottom: '1px solid var(--mui-palette-border-main)',
                '& .MuiTab-root': {
                    minHeight: 44,
                    textTransform: 'none',
                    fontWeight: 600,
                    fontSize: '0.84rem',
                    color: 'var(--mui-palette-text-secondary)',
                    '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
                    '&.Mui-selected': { color: 'var(--crm-text-blue-900)' },
                },
                '& .MuiTabs-indicator': { backgroundColor: 'var(--mui-palette-primary-main)' },
            }}
        >
            {DUP_MODULES.map((m) => (
                <Tab
                    key={m}
                    value={m}
                    label={`${MODULE_LABELS[m]} (${draft[m].length})${invalidModules.includes(m) ? ' · needs fixing' : ''}`}
                    aria-label={`${MODULE_LABELS[m]}, ${draft[m].length} rules${invalidModules.includes(m) ? ', has problems' : ''}`}
                />
            ))}
        </Tabs>
    ) : (
        <FormControl size="small" sx={{ ...inputSx, width: '100%' }}>
            <InputLabel id="duplicate-rules-module">Module</InputLabel>
            <Select labelId="duplicate-rules-module" label="Module" value={module} onChange={(e) => setModule(e.target.value as DupModule)}>
                {DUP_MODULES.map((m) => (
                    <MenuItem key={m} value={m}>
                        {MODULE_LABELS[m]} ({draft[m].length}){invalidModules.includes(m) ? ' · needs fixing' : ''}
                    </MenuItem>
                ))}
            </Select>
        </FormControl>
    );

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <AdminPageHeader
                icon={<ContentCopyOutlinedIcon />}
                title="Duplicate rules"
                description={
                    <>
                        What counts as a duplicate in each module, and whether a match blocks the save, warns with a link to the existing record, or is only
                        shown while typing. Every way a record is saved follows these rules on the server: the forms (which also show matches as you type),
                        quick create, Convert Lead, imports, mass update, restores, merges, web forms and IndiaMART.
                    </>
                }
                actions={
                    <SaveActions
                        reset={{ onClick: () => setRules(defaultRulesFor(module)), label: `Reset ${MODULE_LABELS[module]}` }}
                        onCancel={() => saved && setDraft(saved)}
                        cancelDisabled={!dirty}
                        onSave={onSave}
                        saving={pending}
                        saveDisabled={!canSave}
                    />
                }
            />

            {conflict && (
                <Alert
                    severity="warning"
                    sx={{ borderRadius: '10px', fontSize: '0.8rem', alignItems: 'center' }}
                    action={
                        <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSize }} onClick={() => void query.refetch()} disabled={query.isFetching}>
                            Reload
                        </Button>
                    }
                >
                    Someone else changed the duplicate rules while you were editing. Reload to see their version (your changes here are dropped).
                </Alert>
            )}

            {fallbacks.length > 0 && (
                <Alert severity="warning" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    Stored rules for {fallbacks.map((m) => MODULE_LABELS[m]).join(', ')} were no longer valid; the defaults apply until you save. Press Save changes
                    to store them (or change them first).
                </Alert>
            )}

            {setting.isDefault ? (
                <Alert severity="info" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    Using the CRM&apos;s built-in rules. Change anything below and save to set your company&apos;s own.
                </Alert>
            ) : (
                <Alert severity="success" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    Last changed{changedBy ? ` by ${changedBy}` : ''}
                    {changedAt ? ` on ${changedAt}` : ''}.
                </Alert>
            )}

            <Box component="section" aria-labelledby="duplicate-rules-list" sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                <Box sx={{ ...panelHeaderSx, display: 'flex', flexDirection: 'column', gap: 1.25, px: { xs: 1.5, md: 2 } }}>
                    {modulePicker}
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
                            <Typography id="duplicate-rules-list" component="h2" sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                                {MODULE_LABELS[module]} rules
                            </Typography>
                            <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                                Checked when a record is saved. Built-in rules can be turned off but not deleted.
                            </Typography>
                        </Box>
                        <Button
                            variant="contained"
                            startIcon={<AddRoundedIcon />}
                            disabled={pending || rules.length >= MAX_RULES_PER_MODULE}
                            onClick={() => setEditing(newRule(ruleFields.fields[module], module))}
                            sx={{ ...primaryButtonSx, ...buttonSize }}
                        >
                            Add rule
                        </Button>
                    </Box>
                </Box>
                <Box sx={{ p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                    {listIssues.length > 0 && (
                        <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                            {listIssues.join(' ')}
                        </Alert>
                    )}
                    <Box
                        component="ul"
                        sx={{ m: 0, p: 0, display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5 }}
                    >
                        {rules.map((rule, index) => (
                            <DuplicateRuleCard
                                key={rule.id}
                                module={module}
                                rule={rule}
                                fields={ruleFields.fields}
                                disabled={pending}
                                issues={ruleIssues(index)}
                                onChange={replaceRule}
                                onEdit={() => setEditing(rule)}
                                onDelete={() => setDeleting(rule)}
                            />
                        ))}
                    </Box>
                </Box>
            </Box>

            <Box component="section" aria-labelledby="duplicate-rules-test" sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                <Box sx={panelHeaderSx}>
                    <Typography id="duplicate-rules-test" component="h2" sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                        Test a value
                    </Typography>
                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                        See which {MODULE_LABELS[module].toLowerCase()} rules a value would hit, and which records it matches.
                    </Typography>
                </Box>
                <Box sx={{ p: { xs: 1.5, md: 2 } }}>
                    <DuplicateTestPanel key={module} module={module} rules={rules} catalog={ruleFields.fields[module]} idPrefix="duplicate-rules-test" />
                </Box>
            </Box>

            {editing && (
                <DuplicateRuleDialog
                    key={editing.id}
                    module={module}
                    rule={editing}
                    rules={rules}
                    ruleFields={ruleFields}
                    onClose={() => setEditing(null)}
                    onSave={(rule) => {
                        replaceRule(rule);
                        setEditing(null);
                    }}
                />
            )}

            <ConfirmDeleteDialog
                open={Boolean(deleting)}
                title="Delete this rule?"
                onClose={() => setDeleting(null)}
                onConfirm={() => {
                    if (deleting) setRules(rules.filter((r) => r.id !== deleting.id));
                    setDeleting(null);
                }}
            >
                “{deleting?.label || 'Untitled rule'}” stops checking {MODULE_LABELS[module].toLowerCase()} once you save.
            </ConfirmDeleteDialog>

            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
