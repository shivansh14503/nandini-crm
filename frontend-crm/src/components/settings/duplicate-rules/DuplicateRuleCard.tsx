'use client';

import React from 'react';
import { Box, IconButton, Switch, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { Badge, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { ACTION_LABELS, ON_UPDATE_LABELS, type RuleFieldCatalog } from '@/lib/duplicates/catalog';
import { DUP_ACTIONS, describeRule, type DupAction, type DuplicateRule, type DupModule } from '@/lib/duplicates/rules';
import { ACTION_CHIP_SX, deleteIconButtonSx, iconButtonSx } from './duplicateRulesUi';

export interface DuplicateRuleCardProps {
    module: DupModule;
    rule: DuplicateRule;
    /** The fields rules may be on (for the rule's description). */
    fields: RuleFieldCatalog;
    onChange: (rule: DuplicateRule) => void;
    onEdit: () => void;
    onDelete: () => void;
    disabled?: boolean;
    /** Validation messages of this rule (from `validateModuleRules`). */
    issues?: string[];
}

const FLOOR_TOOLTIP = 'A database unique index enforces this rule.';

/**
 * One duplicate rule (Admin › Duplicate Rules): its name, what it compares, Block / Warn / Allow, on / off, and when
 * it runs on an edit. A floor (a rule a database index enforces) always blocks and can't be turned off; built-in
 * rules can't be deleted.
 */
export function DuplicateRuleCard({ module, rule, fields, onChange, onEdit, onDelete, disabled, issues = [] }: DuplicateRuleCardProps) {
    const floor = Boolean(rule.locked);
    const fuzzy = rule.method === 'fuzzyName';
    const labelId = `duplicate-rule-${rule.id}-label`;

    const actions = (
        <ToggleButtonGroup
            exclusive
            size="small"
            value={rule.action}
            disabled={disabled || floor}
            onChange={(_, next: DupAction | null) => {
                if (next) onChange({ ...rule, action: next });
            }}
            aria-label={`What happens on a match: ${rule.label}`}
            sx={{ flexWrap: 'wrap' }}
        >
            {DUP_ACTIONS.map((action) => (
                <ToggleButton
                    key={action}
                    value={action}
                    disabled={action === 'block' && fuzzy}
                    sx={{
                        minHeight: 36,
                        minWidth: 64,
                        px: 1.5,
                        textTransform: 'none',
                        fontWeight: 600,
                        fontSize: '0.78rem',
                        color: 'var(--mui-palette-text-secondary)',
                        borderColor: 'var(--mui-palette-border-main)',
                        '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
                        '&.Mui-selected, &.Mui-selected:hover': { ...ACTION_CHIP_SX[action] },
                    }}
                >
                    {ACTION_LABELS[action]}
                </ToggleButton>
            ))}
        </ToggleButtonGroup>
    );

    return (
        <Box
            component="li"
            aria-labelledby={labelId}
            sx={{
                ...surfaceSx,
                listStyle: 'none',
                p: { xs: 1.5, sm: 2 },
                display: 'flex',
                flexDirection: 'column',
                gap: 1.25,
                minWidth: 0,
                opacity: rule.enabled ? 1 : 0.72,
                ...(issues.length > 0 && { borderColor: 'var(--mui-palette-error-softBorder)' }),
            }}
        >
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, minWidth: 0 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                        <Typography id={labelId} component="h3" sx={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--crm-slate-900)', wordBreak: 'break-word' }}>
                            {rule.label || 'Untitled rule'}
                        </Typography>
                        {rule.builtIn && <Badge tone="system">Built-in</Badge>}
                        {floor && (
                            <Badge tone="locked" icon={<LockOutlinedIcon sx={{ fontSize: 12 }} />} title={FLOOR_TOOLTIP}>
                                Always blocks
                            </Badge>
                        )}
                    </Box>
                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', mt: 0.5, lineHeight: 1.5, wordBreak: 'break-word' }}>
                        {describeRule(rule, module, fields)}
                    </Typography>
                </Box>
                <Tooltip title={floor ? FLOOR_TOOLTIP : rule.enabled ? 'Turn off' : 'Turn on'} enterTouchDelay={0}>
                    <span>
                        <Switch
                            checked={rule.enabled}
                            disabled={disabled || floor}
                            onChange={(e) => onChange({ ...rule, enabled: e.target.checked })}
                            slotProps={{ input: { 'aria-label': `${rule.label || 'Rule'} is on` } }}
                        />
                    </span>
                </Tooltip>
            </Box>

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                {floor ? (
                    <Tooltip title={FLOOR_TOOLTIP} enterTouchDelay={0}>
                        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }} tabIndex={0} aria-label={FLOOR_TOOLTIP}>
                            <LockOutlinedIcon sx={{ fontSize: 16, color: 'var(--mui-palette-text-muted)' }} />
                            {actions}
                        </Box>
                    </Tooltip>
                ) : (
                    actions
                )}
                <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', flex: '1 1 160px', minWidth: 0 }}>
                    When editing: {ON_UPDATE_LABELS[rule.onUpdate].toLowerCase()}
                </Typography>
                <Box sx={{ display: 'flex', gap: 0.75, ml: 'auto' }}>
                    <Tooltip title="Edit rule">
                        <span>
                            <IconButton onClick={onEdit} disabled={disabled} aria-label={`Edit ${rule.label || 'rule'}`} sx={iconButtonSx}>
                                <EditOutlinedIcon sx={{ fontSize: 18 }} />
                            </IconButton>
                        </span>
                    </Tooltip>
                    {!rule.builtIn && (
                        <Tooltip title="Delete rule">
                            <span>
                                <IconButton onClick={onDelete} disabled={disabled} aria-label={`Delete ${rule.label || 'rule'}`} sx={deleteIconButtonSx}>
                                    <DeleteOutlineRoundedIcon sx={{ fontSize: 18 }} />
                                </IconButton>
                            </span>
                        </Tooltip>
                    )}
                </Box>
            </Box>
            {fuzzy && (
                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>
                    Similar names can only warn or be shown while typing: different records may have similar names.
                </Typography>
            )}
            {issues.map((message, i) => (
                <Typography key={i} role="alert" sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-error-main)' }}>
                    {message}
                </Typography>
            ))}
        </Box>
    );
}
