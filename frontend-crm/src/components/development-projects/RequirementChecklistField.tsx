'use client';

import React from 'react';
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import { useController, useFieldArray, useFormContext, useFormState } from 'react-hook-form';
import { FormField } from '@/components/forms/FormField';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { ClampedText } from '@/components/common/ClampedText';
import { useDragReorder } from '@/components/settings/form-customization/useDragReorder';
import { secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import type { DevelopmentProjectFormData, RequirementStatus } from '@/types/developmentProject.types';

/** Most lines a project takes (as the API). */
const MAX_REQUIREMENTS = 200;

const removeButtonSx = {
    width: 32,
    height: 32,
    flexShrink: 0,
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    borderRadius: '8px',
    transition: 'all 0.15s ease',
    '&:hover': {
        color: 'var(--mui-palette-error-main)',
        backgroundColor: 'var(--mui-palette-error-soft)',
        borderColor: 'var(--mui-palette-error-softBorder)',
    },
} as const;

const STATUS_TONE: Record<RequirementStatus, { color: string; bg: string; border: string }> = {
    Open: { color: 'var(--mui-palette-text-secondary)', bg: 'var(--mui-palette-background-subtle)', border: 'var(--mui-palette-border-main)' },
    Delivered: { color: 'var(--crm-amber-700)', bg: 'var(--mui-palette-warning-soft)', border: 'var(--mui-palette-warning-softBorder)' },
    Done: { color: 'var(--mui-palette-success-main)', bg: 'var(--mui-palette-success-soft)', border: 'var(--mui-palette-success-softBorder)' },
};

/** A requirement line's status (Open / Delivered in V2 / Done in V2) as a small pill. */
export function RequirementStatusChip({ status, version }: { status: RequirementStatus; version?: number }) {
    const tone = STATUS_TONE[status] ?? STATUS_TONE.Open;
    return (
        <Box
            component="span"
            sx={{
                display: 'inline-flex',
                alignItems: 'center',
                px: 0.9,
                py: 0.15,
                borderRadius: '999px',
                fontSize: '0.7rem',
                fontWeight: 700,
                whiteSpace: 'nowrap',
                color: tone.color,
                backgroundColor: tone.bg,
                border: `1px solid ${tone.border}`,
            }}
        >
            {version && status !== 'Open' ? `${status} in V${version}` : status}
        </Box>
    );
}

/** The checklist read only: numbered lines with their status (view mode and the drawer). */
export function RequirementList({ lines }: { lines: readonly { id?: string; text: string; status?: RequirementStatus; deliveredInVersion?: number }[] }) {
    return (
        <Box component="ol" sx={{ m: 0, p: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            {lines.map((line, index) => (
                <Box component="li" key={line.id ?? index} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', minWidth: 0 }}>
                    <Typography component="span" sx={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--mui-palette-text-muted)', minWidth: 22, pt: '1px' }}>
                        {index + 1}.
                    </Typography>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <ClampedText sx={{ fontSize: '0.88rem', color: 'var(--crm-slate-900)' }}>{line.text}</ClampedText>
                    </Box>
                    {line.status && <RequirementStatusChip status={line.status} version={line.deliveredInVersion} />}
                </Box>
            ))}
        </Box>
    );
}

/**
 * The Customization Requirement Checklist: one line per requirement, as many as needed. Lines are dragged into order
 * by their grip (mouse and touch), added with "Add requirement" and removed with × (shown only while there are two or
 * more lines, since a project needs at least one). A saved line keeps its id (and status) so the API updates it instead
 * of adding a new one.
 */
export function RequirementChecklistField({ label = 'Customization Requirement Checklist', required }: { label?: string; required?: boolean }) {
    const { control } = useFormContext<DevelopmentProjectFormData>();
    const { fields, append, remove, move } = useFieldArray({ control, name: 'requirements', keyName: 'key' });
    const { errors } = useFormState({ control, name: 'requirements' });
    const items = React.useMemo(() => fields.map((field) => ({ ...field, id: field.key })), [fields]);
    const { orderedItems, getRowDragProps } = useDragReorder({
        items,
        canDrag: items.length > 1,
        onReorder: (ids) => {
            // Apply the new order one move at a time (useFieldArray keeps each line's values and errors with it).
            const order = items.map((item) => item.id);
            ids.forEach((id, to) => {
                const from = order.indexOf(id);
                if (from !== to) {
                    move(from, to);
                    order.splice(to, 0, ...order.splice(from, 1));
                }
            });
        },
    });
    const lineErrors = (errors.requirements ?? []) as unknown as ({ text?: { message?: string } } | undefined)[];
    const listError = (errors.requirements as { message?: string; root?: { message?: string } } | undefined)?.message;

    const viewValue = fields.length ? <RequirementList lines={fields} /> : '';

    return (
        <FormField name="requirements" label={label} required={required} fit={null} viewValue={viewValue} hint="One line per requirement; drag to reorder">
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                {orderedItems.map((item, idx) => {
                    const index = fields.findIndex((field) => field.key === item.id);
                    const drag = getRowDragProps(item);
                    const error = lineErrors[index]?.text?.message;
                    return (
                        <Box
                            key={item.id}
                            ref={drag.ref}
                            data-field={`requirements.${index}.text`}
                            sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, minWidth: 0, backgroundColor: 'var(--mui-palette-background-paper)' }}
                        >
                            <Tooltip title={items.length > 1 ? 'Drag to reorder' : ''}>
                                <Box
                                    onPointerDown={items.length > 1 ? drag.onPointerDown : undefined}
                                    aria-label={`Drag requirement ${idx + 1} to reorder`}
                                    sx={{
                                        height: 40,
                                        minWidth: 32,
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: 0.25,
                                        borderRadius: '6px',
                                        color: 'var(--mui-palette-text-muted)',
                                        cursor: items.length > 1 ? 'grab' : 'default',
                                        // The grip alone starts a touch drag; a swipe anywhere else still scrolls.
                                        touchAction: items.length > 1 ? 'none' : undefined,
                                        '&:hover': items.length > 1 ? { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' } : undefined,
                                    }}
                                >
                                    {items.length > 1 && <DragIndicatorIcon sx={{ fontSize: 18 }} />}
                                    <Typography component="span" sx={{ fontSize: '0.8rem', fontWeight: 700 }}>
                                        {idx + 1}.
                                    </Typography>
                                </Box>
                            </Tooltip>
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                <RequirementLineInput index={index} label={`Requirement ${idx + 1}`} error={error} />
                            </Box>
                            {item.status && item.status !== 'Open' && (
                                <Box sx={{ pt: 1.1 }}>
                                    <RequirementStatusChip status={item.status} version={item.deliveredInVersion} />
                                </Box>
                            )}
                            {/* A project needs at least one requirement: the last line left can't be removed (CRM-317). */}
                            {fields.length > 1 && (
                                <Tooltip title="Remove requirement">
                                    <IconButton size="small" aria-label={`Remove requirement ${idx + 1}`} onClick={() => remove(index)} sx={{ ...removeButtonSx, mt: 0.5 }}>
                                        <CloseRoundedIcon sx={{ fontSize: 18 }} />
                                    </IconButton>
                                </Tooltip>
                            )}
                        </Box>
                    );
                })}
                {fields.length < MAX_REQUIREMENTS && (
                    <Box>
                        <Button
                            size="small"
                            variant="outlined"
                            startIcon={<AddRoundedIcon />}
                            onClick={() => append({ text: '' }, { shouldFocus: true })}
                            sx={{ ...secondaryButtonSx, minHeight: 36 }}
                        >
                            Add requirement
                        </Button>
                    </Box>
                )}
                {listError && (
                    <Typography role="alert" sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-error-main)' }}>
                        {listError}
                    </Typography>
                )}
            </Box>
        </FormField>
    );
}

/** One line's text, bound to `requirements.<index>.text`. */
function RequirementLineInput({ index, label, error }: { index: number; label: string; error?: string }) {
    const { field } = useController<DevelopmentProjectFormData, `requirements.${number}.text`>({ name: `requirements.${index}.text` });
    return (
        <LongTextInput
            label={label}
            name={field.name}
            inputRef={field.ref}
            value={field.value ?? ''}
            onChange={field.onChange}
            onBlur={field.onBlur}
            placeholder="e.g. GST invoice print with bank details"
            error={error}
        />
    );
}
