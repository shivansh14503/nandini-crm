'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import RuleRoundedIcon from '@mui/icons-material/RuleRounded';
import { ConditionBuilder, conditionIssues, type ConditionBuilderField } from '@/components/settings/conditions/ConditionBuilder';
import { primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { tidyConditions } from '@/components/reports/ReportConditions';
import { MAX_RULES, validateConditions, type ConditionGroup } from '@/lib/conditions/conditions';
import { describeWhen } from '@/lib/conditions/fieldRules';
import { hasShowRule, showRuleFields, type ShowRule } from '@/lib/pdf-document';
import { useBuilderEnv } from '../state/builderState';
import { Segmented } from './controls';

const EMPTY: ConditionGroup = { match: 'all', conditions: [] };
/** Groups inside the rule: "A and (B or C)". */
const RULE_DEPTH = 2;
const hintSx = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' } as const;

/** The document keeps a rule's operators as plain text; the server checks them against the registry on save. */
const treeOf = (rule: ShowRule | undefined): ConditionGroup => (rule ? (rule.when as ConditionGroup) : EMPTY);

/** The registry's fields a show / hide rule can test, for the condition builder. */
export function useShowRuleFields(): ConditionBuilderField[] {
    const { registry } = useBuilderEnv();
    return useMemo(() => showRuleFields(registry.fields), [registry.fields]);
}

function ShowRuleDialog({ rule, what, fields, onApply, onClose }: { rule: ShowRule | undefined; what: string; fields: readonly ConditionBuilderField[]; onApply: (next: ShowRule | undefined) => void; onClose: () => void }) {
    const [action, setAction] = useState<ShowRule['action']>(rule?.action ?? 'show');
    const [draft, setDraft] = useState<ConditionGroup>(treeOf(rule));
    const [touched, setTouched] = useState(false);
    const problems = useMemo(() => validateConditions(draft, fields), [draft, fields]);
    const apply = () => {
        if (problems.length > 0) {
            setTouched(true);
            return;
        }
        const tidy = tidyConditions(draft);
        onApply(tidy.conditions.length > 0 ? { action, when: tidy } : undefined);
    };
    return (
        <Dialog open onClose={onClose} maxWidth="md" fullWidth slotProps={{ paper: { sx: { borderRadius: '14px', m: 2, width: 'calc(100% - 32px)' } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>Show / hide rule</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pt: '4px !important' }}>
                <Typography sx={hintSx}>
                    Decide for which records this {what} prints. Text fields are tested as they print, amounts and dates by their value. The page here always draws the {what}; the PDF preview shows the
                    result. Up to {MAX_RULES} conditions.
                </Typography>
                <Box sx={{ alignSelf: 'flex-start', width: { xs: '100%', sm: 340 }, maxWidth: '100%' }}>
                    <Segmented<ShowRule['action']>
                        value={action}
                        onChange={setAction}
                        options={[
                            { value: 'show', label: 'Print only when', title: `Leave the ${what} out unless the record matches` },
                            { value: 'hide', label: 'Leave out when', title: `Print the ${what} unless the record matches` },
                        ]}
                        ariaLabel="What the rule does"
                    />
                </Box>
                {touched && problems.length > 0 && (
                    <Alert severity="error">{problems.length === 1 ? 'One condition is not complete.' : `${problems.length} conditions are not complete.`} Finish or remove what is marked below.</Alert>
                )}
                <ConditionBuilder value={draft} onChange={setDraft} fields={fields} issues={touched ? conditionIssues(problems) : {}} maxDepth={RULE_DEPTH} emptyText={`No conditions: the ${what} always prints.`} />
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button onClick={() => onApply(undefined)} disabled={!rule} variant="outlined" sx={{ ...secondaryButtonSx, mr: 'auto' }}>
                    Remove rule
                </Button>
                <Button onClick={onClose} variant="outlined" sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button onClick={apply} variant="contained" sx={primaryButtonSx}>
                    Apply
                </Button>
            </DialogActions>
        </Dialog>
    );
}

/** A rule in words: "Prints only when Currency contains USD". */
export function describeShowRule(rule: ShowRule, fields: readonly ConditionBuilderField[]): string {
    return `${rule.action === 'show' ? 'Prints only when' : 'Left out when'} ${describeWhen(treeOf(rule), fields)}`;
}

/**
 * The show / hide rule of a section, block, table row or table column (CRM-420): what it says in words, and a dialog
 * with the shared condition builder to change it. `what` names the part in the hints ("block", "row").
 */
export function ShowRuleField({ rule, onChange, disabled, what }: { rule: ShowRule | undefined; onChange: (next: ShowRule | undefined) => void; disabled?: boolean; what: string }) {
    const fields = useShowRuleFields();
    const [open, setOpen] = useState(false);
    const active = hasShowRule(rule);
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.75, minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.76rem', color: active ? 'var(--crm-slate-900)' : 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                {active ? describeShowRule(rule, fields) : `Always prints. A rule can print this ${what} only for some records.`}
            </Typography>
            <Button size="small" variant="outlined" startIcon={<RuleRoundedIcon sx={{ fontSize: 16 }} />} disabled={disabled} onClick={() => setOpen(true)} aria-label={`${active ? 'Edit' : 'Add'} the show / hide rule of this ${what}`} sx={{ ...secondaryButtonSx, minHeight: 32 }}>
                {active ? 'Edit rule' : 'Add a rule'}
            </Button>
            {open && (
                <ShowRuleDialog
                    rule={active ? rule : undefined}
                    what={what}
                    fields={fields}
                    onClose={() => setOpen(false)}
                    onApply={(next) => {
                        onChange(next);
                        setOpen(false);
                    }}
                />
            )}
        </Box>
    );
}
