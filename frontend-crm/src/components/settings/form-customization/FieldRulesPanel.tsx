'use client';

import React, { useMemo, useState } from 'react';
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import RuleRoundedIcon from '@mui/icons-material/RuleRounded';
import { FIELD_RULES_SETTING_KEY, MAX_FIELD_RULES, describeAction, describeWhen, validateFieldRules, type FieldRule } from '@/lib/conditions/fieldRules';
import { moduleNavLabel, type CrmModuleKey, type FormConfigsPayload } from '@/types/formConfig.types';
import { fieldRuleFieldsOf, storedModuleFieldRules } from '@/utils/fieldRules';
import { Badge, ConfirmDeleteDialog, DragHandle, EmptyState, LabeledSwitch, errorMessage, panelHeaderSx, secondaryButtonSx, surfaceSx } from './builderUi';
import { FieldRuleEditorDialog } from './FieldRuleEditorDialog';
import { useConfigDraftActions } from './useConfigDraft';
import { useDragReorder } from './useDragReorder';

/**
 * Show / hide / require behaviour coded into a form (not admin rules): listed read-only so the admin sees everything
 * that changes the form, and doesn't add a rule that fights it.
 */
const BUILT_IN_RULES: Partial<Record<CrmModuleKey, readonly string[]>> = {
    leads: [
        'Lead Source CA or Reference shows and requires Referred By; Partner shows and requires Partner Company.',
        'GST Registration Type Registered or SEZ shows GST Number (cleared for the other types).',
    ],
    opportunities: [
        'Lead Source CA or Reference shows and requires Referred By; Partner shows and requires Partner Company.',
        'Commission Yes shows and requires Commission Amount; Commission Type is set from the amount, and Other asks for the payee bank details.',
        'Sales Stage PO turns Add Document to Yes (locked), which shows the document fields.',
        'Closed Won and Closed Lost take no Customer Response or next follow-up (Response Rules decide the responses of the other stages).',
    ],
    organizations: ['Customer Type Partner shows and requires Nature of Partner (cleared when the type changes).'],
};

const iconButtonSx = {
    width: 36,
    height: 36,
    color: 'var(--mui-palette-text-secondary)',
    border: '1px solid var(--mui-palette-border-main)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
} as const;

const newRuleId = () => `rule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export interface FieldRulesPanelProps {
    module: CrmModuleKey;
    configs: FormConfigsPayload;
    canEdit: boolean;
    notify: (message: string, severity?: 'success' | 'error' | 'info' | 'warning') => void;
}

/**
 * Form Builder › Field Rules (CRM-407): when the form's values match a rule's conditions, it shows, hides or requires
 * fields, fills one in, limits a dropdown's options or checks a value (e.g. Advance Amount can't be more than Actual
 * (Before Tax)). Rules run top to bottom (drag a row by its grip to move it); a switched-off rule is kept but does
 * nothing. The same rules run on the server on every save, import and mass update. Edits go into the page's draft
 * (ModuleSetting `<form>/fieldRules`) and are saved with "Save Changes".
 */
export function FieldRulesPanel({ module, configs, canEdit, notify }: FieldRulesPanelProps) {
    const draft = useConfigDraftActions();
    const rules = useMemo(() => storedModuleFieldRules(configs, module), [configs, module]);
    const { conditionFields, targets } = useMemo(() => fieldRuleFieldsOf(configs, module), [configs, module]);
    const problems = useMemo(() => validateFieldRules(rules, conditionFields, targets), [rules, conditionFields, targets]);
    const [editing, setEditing] = useState<{ rule: FieldRule; isNew: boolean } | null>(null);
    const [deleting, setDeleting] = useState<FieldRule | null>(null);
    const builtIn = BUILT_IN_RULES[module] ?? [];

    const save = (next: FieldRule[], summary: string) => {
        try {
            draft.setModuleSetting(module, FIELD_RULES_SETTING_KEY, next, summary);
        } catch (err) {
            notify(errorMessage(err), 'error');
        }
    };
    const { orderedItems, getRowDragProps } = useDragReorder({
        items: rules,
        canDrag: canEdit,
        onReorder: (orderedIds) => {
            const byId = new Map(rules.map((r) => [r.id, r]));
            save(orderedIds.map((id) => byId.get(id)!).filter(Boolean), 'field rules reordered');
        },
    });

    const apply = (rule: FieldRule, isNew: boolean) => {
        save(isNew ? [...rules, rule] : rules.map((r) => (r.id === rule.id ? rule : r)), `field rule "${rule.name}" ${isNew ? 'added' : 'changed'}`);
        setEditing(null);
    };
    const toggle = (rule: FieldRule, enabled: boolean) =>
        save(rules.map((r) => (r.id === rule.id ? { ...r, enabled } : r)), `field rule "${rule.name}" switched ${enabled ? 'on' : 'off'}`);
    const remove = (rule: FieldRule) => {
        save(rules.filter((r) => r.id !== rule.id), `field rule "${rule.name}" deleted`);
        setDeleting(null);
    };
    const addRule = () => setEditing({ rule: { id: newRuleId(), name: '', enabled: true, when: { match: 'all', conditions: [] }, actions: [{ type: 'show', fields: [] }] }, isNew: true });
    const editReason = 'Changing field rules needs the Customization admin area';

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, px: 0.5 }}>
                <InfoOutlinedIcon sx={{ fontSize: 18, mt: 0.15, color: 'var(--mui-palette-text-muted)' }} />
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                    Field rules change the {moduleNavLabel(module).toLowerCase()} form while it is filled in: when its values match a rule, the rule
                    shows, hides or requires fields, fills one in, limits a dropdown&apos;s options or checks a value. A field that a rule shows stays
                    hidden until the rule holds; hidden fields keep their values. The same rules are checked on the server on every save, import and
                    mass update, and the record drawer hides the same fields.
                </Typography>
            </Box>

            <Box sx={{ ...surfaceSx, overflow: 'hidden' }}>
                <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Field rules</Typography>
                        <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                            {rules.length === 1 ? '1 rule' : `${rules.length} rules`}, {rules.filter((r) => r.enabled).length} on.
                            {canEdit && rules.length > 1 && ' Drag a row by its grip to move it.'}
                        </Typography>
                    </Box>
                    <Tooltip title={canEdit ? '' : editReason}>
                        <span>
                            <Button
                                variant="outlined"
                                size="small"
                                startIcon={<AddRoundedIcon sx={{ fontSize: 16 }} />}
                                onClick={addRule}
                                disabled={!canEdit || rules.length >= MAX_FIELD_RULES}
                                sx={{ ...secondaryButtonSx, flexShrink: 0, whiteSpace: 'nowrap', minHeight: 32 }}
                            >
                                Add rule
                            </Button>
                        </span>
                    </Tooltip>
                </Box>

                {rules.length === 0 ? (
                    <EmptyState
                        icon={<RuleRoundedIcon />}
                        title="No field rules on this form"
                        description="Add a rule to show, hide or require fields when an option is picked, fill one in, limit a dropdown or check a value."
                    />
                ) : (
                    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                        {orderedItems.map((rule, index) => {
                            const ruleIndex = rules.findIndex((r) => r.id === rule.id);
                            const problem = problems.find((p) => p.path[0] === ruleIndex)?.message;
                            return (
                                <Box
                                    component="li"
                                    key={rule.id}
                                    {...(canEdit ? getRowDragProps(rule) : {})}
                                    sx={{
                                        display: 'flex',
                                        alignItems: 'flex-start',
                                        gap: 1.25,
                                        px: 2,
                                        py: 1.25,
                                        minWidth: 0,
                                        borderTop: index ? '1px solid var(--mui-palette-border-light)' : 'none',
                                        backgroundColor: rule.enabled ? 'var(--mui-palette-background-paper)' : 'var(--mui-palette-background-subtle)',
                                    }}
                                >
                                    {canEdit && (
                                        <Box sx={{ pt: 0.75 }}>
                                            <DragHandle title="Drag to reorder" />
                                        </Box>
                                    )}
                                    <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.4 }}>
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                            <Typography
                                                sx={{
                                                    fontSize: '0.86rem',
                                                    fontWeight: 700,
                                                    color: rule.enabled ? 'var(--crm-slate-900)' : 'var(--mui-palette-text-secondary)',
                                                    overflowWrap: 'anywhere',
                                                }}
                                            >
                                                {rule.name}
                                            </Typography>
                                            {!rule.enabled && <Badge tone="neutral">Off</Badge>}
                                        </Box>
                                        <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                                            <Box component="span" sx={{ fontWeight: 700, color: 'var(--crm-slate-700)' }}>
                                                When{' '}
                                            </Box>
                                            {describeWhen(rule.when, conditionFields)}
                                        </Typography>
                                        <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                                            <Box component="span" sx={{ fontWeight: 700, color: 'var(--crm-slate-700)' }}>
                                                Then{' '}
                                            </Box>
                                            {rule.actions.map((a) => describeAction(a, targets)).join('; ')}
                                        </Typography>
                                        {problem && (
                                            <Typography role="alert" sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-error-main)' }}>
                                                {problem} Edit the rule to fix it.
                                            </Typography>
                                        )}
                                    </Box>
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexShrink: 0 }}>
                                        <LabeledSwitch
                                            checked={rule.enabled}
                                            onChange={(enabled) => toggle(rule, enabled)}
                                            disabled={!canEdit}
                                            disabledReason={editReason}
                                            label={`Rule ${rule.name} on`}
                                        />
                                        {canEdit && (
                                            <>
                                                <Tooltip title="Edit rule">
                                                    <IconButton aria-label={`Edit rule ${rule.name}`} onClick={() => setEditing({ rule, isNew: false })} sx={iconButtonSx}>
                                                        <EditOutlinedIcon sx={{ fontSize: 17 }} />
                                                    </IconButton>
                                                </Tooltip>
                                                <Tooltip title="Delete rule">
                                                    <IconButton
                                                        aria-label={`Delete rule ${rule.name}`}
                                                        onClick={() => setDeleting(rule)}
                                                        sx={{
                                                            ...iconButtonSx,
                                                            '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
                                                        }}
                                                    >
                                                        <DeleteOutlineRoundedIcon sx={{ fontSize: 17 }} />
                                                    </IconButton>
                                                </Tooltip>
                                            </>
                                        )}
                                    </Box>
                                </Box>
                            );
                        })}
                    </Box>
                )}
            </Box>

            {builtIn.length > 0 && (
                <Box sx={{ ...surfaceSx, overflow: 'hidden' }}>
                    <Box sx={panelHeaderSx}>
                        <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Built into the form</Typography>
                        <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                            These work like rules but are part of the form itself, so they can&apos;t be changed here.
                        </Typography>
                    </Box>
                    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                        {builtIn.map((text, index) => (
                            <Box
                                component="li"
                                key={text}
                                sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25, px: 2, py: 1, borderTop: index ? '1px solid var(--mui-palette-border-light)' : 'none' }}
                            >
                                <LockOutlinedIcon sx={{ fontSize: 16, mt: 0.2, color: 'var(--mui-palette-text-muted)' }} />
                                <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-700)', overflowWrap: 'anywhere' }}>{text}</Typography>
                            </Box>
                        ))}
                    </Box>
                </Box>
            )}

            {editing && (
                <FieldRuleEditorDialog
                    rule={editing.rule}
                    isNew={editing.isNew}
                    conditionFields={conditionFields}
                    targets={targets}
                    onSave={(rule) => apply(rule, editing.isNew)}
                    onClose={() => setEditing(null)}
                />
            )}
            <ConfirmDeleteDialog open={Boolean(deleting)} title="Delete field rule?" onConfirm={() => deleting && remove(deleting)} onClose={() => setDeleting(null)}>
                The rule &quot;{deleting?.name}&quot; stops changing the form once you save. Fields it showed go back to how the form shows them
                without it; values already saved stay.
            </ConfirmDeleteDialog>
        </Box>
    );
}
