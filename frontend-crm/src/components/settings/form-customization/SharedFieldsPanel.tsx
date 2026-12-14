'use client';

import React, { useMemo, useState } from 'react';
import { Box, Button, InputAdornment, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import ShareOutlinedIcon from '@mui/icons-material/ShareOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import RemoveCircleOutlineRoundedIcon from '@mui/icons-material/RemoveCircleOutlineRounded';
import { CRM_MODULE_LABELS, FIELD_TYPE_LABELS, type CrmModuleKey, type FormConfigsPayload, type FormFieldDefinitionDto, type SharedFieldDto } from '@/types/formConfig.types';
import { activeFieldChecks } from '@/lib/field-checks/fieldChecks';
import { findCategoryByKey, sharedFieldPlacements } from './configDraft';
import { useConfigDraftActions, useHasUnsavedChanges } from './useConfigDraft';
import { FieldEditorModal } from './FieldEditorModal';
import { FormChip, formsPhrase, MakeSharedDialog, PlaceSharedFieldDialog, sameFieldSuggestions, tabLabelOf, type Notify } from './SharedFieldDialogs';
import { Badge, ConfirmDeleteDialog, EmptyState, errorMessage, inputSx, panelHeaderSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from './builderUi';

// ── Panel ────────────────────────────────────────────────────────────────────

/**
 * Form Builder › Shared Fields: every shared field (the same list on every form), the forms each one is on, and the
 * same-key fields that could become one. Its settings are edited in the field editor of any form it is on.
 */
export function SharedFieldsPanel({ module, configs, canEdit, notify }: { module: CrmModuleKey; configs: FormConfigsPayload; canEdit: boolean; notify: Notify }) {
    const draft = useConfigDraftActions();
    const sharedFields = useMemo(() => configs.sharedFields ?? [], [configs.sharedFields]);
    const suggestions = useMemo(() => sameFieldSuggestions(configs), [configs]);
    const [search, setSearch] = useState('');
    const [selectedId, setSelectedId] = useState<string | undefined>(() => sharedFields[0]?.id);
    const [createOpen, setCreateOpen] = useState(false);
    const [placeOpen, setPlaceOpen] = useState(false);
    const [editField, setEditField] = useState<FormFieldDefinitionDto | null>(null);
    const [deleteOpen, setDeleteOpen] = useState(false);
    const [makeSharedFrom, setMakeSharedFrom] = useState<FormFieldDefinitionDto | null>(null);
    const [removeTarget, setRemoveTarget] = useState<FormFieldDefinitionDto | null>(null);

    const visible = sharedFields.filter((f) => !search.trim() || f.label.toLowerCase().includes(search.trim().toLowerCase()));
    const selected = sharedFields.find((f) => f.id === selectedId) ?? sharedFields[0];
    const placements = selected ? sharedFieldPlacements(configs, selected.id) : [];
    // Its settings are edited where it sits: this form's copy, else the first form's.
    const editTarget = placements.find((f) => f.module === module) ?? placements[0];

    const run = (action: () => void) => {
        try {
            action();
        } catch (err) {
            notify(errorMessage(err), 'error');
        }
    };

    return (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '300px minmax(0, 1fr)' }, gap: 2, alignItems: 'start' }}>
            {/* ── List ── */}
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <Box sx={{ ...surfaceSx, overflow: 'hidden' }}>
                    <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                        <Typography sx={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--mui-palette-text-primary)' }}>Shared Fields ({sharedFields.length})</Typography>
                        {canEdit && (
                            <Button size="small" startIcon={<AddRoundedIcon />} onClick={() => setCreateOpen(true)} sx={{ ...secondaryButtonSx, py: 0.3 }} variant="outlined">
                                New
                            </Button>
                        )}
                    </Box>
                    <Box sx={{ p: 1.25, borderBottom: '1px solid var(--mui-palette-border-light)' }}>
                        <TextField
                            size="small"
                            fullWidth
                            placeholder="Search shared fields…"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            sx={inputSx}
                            slotProps={{
                                input: {
                                    startAdornment: (
                                        <InputAdornment position="start">
                                            <SearchRoundedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)' }} />
                                        </InputAdornment>
                                    ),
                                },
                            }}
                        />
                    </Box>
                    <Box sx={{ maxHeight: { md: 520 }, overflowY: 'auto', p: 0.75 }}>
                        {visible.length === 0 && (
                            <EmptyState title={sharedFields.length ? 'No shared fields found' : 'No shared fields yet'} description={sharedFields.length ? undefined : 'Create one to place the same field on several forms.'} />
                        )}
                        {visible.map((f) => (
                            <SharedFieldListItem
                                key={f.id}
                                shared={f}
                                active={f.id === selected?.id}
                                placements={sharedFieldPlacements(configs, f.id)}
                                onSelect={() => setSelectedId(f.id)}
                            />
                        ))}
                    </Box>
                </Box>

                {suggestions.length > 0 && (
                    <Box sx={{ ...surfaceSx, overflow: 'hidden' }}>
                        <Box sx={panelHeaderSx}>
                            <Typography sx={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--mui-palette-text-primary)' }}>Same field on several forms ({suggestions.length})</Typography>
                            <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25 }}>
                                Separate fields with the same name. Make each one a shared field so it stays the same everywhere.
                            </Typography>
                        </Box>
                        <Box sx={{ p: 0.75, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                            {suggestions.map((group) => (
                                <Box key={group[0].fieldKey} sx={{ px: 1.25, py: 1, borderRadius: '8px', border: '1px solid var(--mui-palette-border-light)', display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
                                        <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--mui-palette-text-primary)', minWidth: 0, overflowWrap: 'anywhere' }}>{group[0].label}</Typography>
                                        {canEdit && (
                                            <Button size="small" variant="outlined" onClick={() => setMakeSharedFrom(group.find((f) => f.module === module) ?? group[0])} sx={{ ...secondaryButtonSx, py: 0.2 }}>
                                                Make shared
                                            </Button>
                                        )}
                                    </Box>
                                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                                        {group.map((f) => (
                                            <FormChip key={f.id} module={f.module} hidden={!f.isVisibleInForm} title={`${FIELD_TYPE_LABELS[f.fieldType] ?? f.fieldType} · ${tabLabelOf(configs, f)} › ${f.sectionLabel}`} />
                                        ))}
                                    </Box>
                                </Box>
                            ))}
                        </Box>
                    </Box>
                )}
            </Box>

            {/* ── Detail ── */}
            {selected ? (
                <Box sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                    <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Box sx={{ minWidth: 0, flex: '1 1 200px' }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                                <Typography sx={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{selected.label}</Typography>
                                <Badge tone="shared" icon={<ShareOutlinedIcon sx={{ fontSize: 11 }} />}>
                                    Shared
                                </Badge>
                                <Badge tone="neutral">{FIELD_TYPE_LABELS[selected.fieldType] ?? selected.fieldType}</Badge>
                            </Box>
                            <Typography component="code" sx={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>
                                customFields.{selected.fieldKey}
                            </Typography>
                        </Box>
                        {canEdit && (
                            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                                <Tooltip title={editTarget ? '' : 'Add it to a form to edit its settings'} arrow>
                                    <span>
                                        <Button size="small" variant="outlined" startIcon={<EditOutlinedIcon />} disabled={!editTarget} onClick={() => editTarget && setEditField(editTarget)} sx={secondaryButtonSx}>
                                            Edit
                                        </Button>
                                    </span>
                                </Tooltip>
                                <Button size="small" variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setPlaceOpen(true)} sx={primaryButtonSx}>
                                    Add to Forms
                                </Button>
                                <Button
                                    size="small"
                                    variant="outlined"
                                    startIcon={<DeleteOutlineOutlinedIcon />}
                                    onClick={() => setDeleteOpen(true)}
                                    sx={{ ...secondaryButtonSx, '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' } }}
                                >
                                    Delete
                                </Button>
                            </Box>
                        )}
                    </Box>

                    <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <SharedSettingsSummary shared={selected} configs={configs} />

                        <Box>
                            <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--mui-palette-text-primary)', mb: 0.75 }}>Forms ({placements.length})</Typography>
                            {placements.length === 0 ? (
                                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>Not on any form yet. Use Add to Forms to place it.</Typography>
                            ) : (
                                <Box sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '8px', overflow: 'hidden' }}>
                                    {placements.map((f, i) => (
                                        <PlacementRow key={f.id} field={f} configs={configs} first={i === 0} canEdit={canEdit} onRemove={() => setRemoveTarget(f)} />
                                    ))}
                                </Box>
                            )}
                            <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)', mt: 0.75 }}>
                                Each form sets where the field sits, its width, Required and visibility (on that form&apos;s Form Fields tab, and Field Rules).
                            </Typography>
                        </Box>
                    </Box>
                </Box>
            ) : (
                <Box sx={surfaceSx}>
                    <EmptyState
                        icon={<ShareOutlinedIcon />}
                        title="No shared field selected"
                        description="A shared field is defined once and placed on any number of forms. Changing its name, type, options, texts or validations changes it on every form."
                        action={
                            canEdit ? (
                                <Button variant="contained" size="small" startIcon={<AddRoundedIcon />} onClick={() => setCreateOpen(true)} sx={primaryButtonSx}>
                                    New Shared Field
                                </Button>
                            ) : undefined
                        }
                    />
                </Box>
            )}

            {createOpen && <FieldEditorModal open startShared onClose={() => setCreateOpen(false)} module={module} configs={configs} notify={notify} />}
            {editField && <FieldEditorModal key={editField.id} open onClose={() => setEditField(null)} module={editField.module} configs={configs} field={editField} notify={notify} />}
            {placeOpen && selected && <PlaceSharedFieldDialog shared={selected} configs={configs} module={module} onClose={() => setPlaceOpen(false)} notify={notify} />}
            {makeSharedFrom && <MakeSharedDialog configs={configs} field={makeSharedFrom} onClose={() => setMakeSharedFrom(null)} notify={notify} />}

            <ConfirmDeleteDialog
                open={Boolean(removeTarget)}
                title={`Remove '${removeTarget?.label ?? ''}' from the ${removeTarget ? CRM_MODULE_LABELS[removeTarget.module] : ''} form?`}
                confirmLabel="Remove"
                onClose={() => setRemoveTarget(null)}
                onConfirm={() => {
                    const target = removeTarget;
                    setRemoveTarget(null);
                    if (target) {
                        run(() => {
                            draft.deleteField(target.id);
                            notify(`'${target.label}' removed from the ${CRM_MODULE_LABELS[target.module]} form — click Save Changes to apply it`, 'info');
                        });
                    }
                }}
            >
                <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-600)' }}>
                    The shared field stays, on its other forms too, and can be added back later. Values already saved on records stay as they are.
                </Typography>
            </ConfirmDeleteDialog>

            <ConfirmDeleteDialog
                open={deleteOpen}
                title={`Delete the shared field '${selected?.label ?? ''}'?`}
                confirmLabel="Delete Shared Field"
                onClose={() => setDeleteOpen(false)}
                onConfirm={() => {
                    setDeleteOpen(false);
                    if (!selected) return;
                    run(() => {
                        draft.deleteSharedField(selected.id);
                        notify(`Shared field '${selected.label}' deleted — click Save Changes to apply it`, 'info');
                    });
                }}
            >
                <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-600)' }}>
                    {placements.length > 0
                        ? `It is taken off every form it is on: ${formsPhrase(placements)}.`
                        : 'It is not on any form.'}{' '}
                    Values already saved on records stay as they are but are no longer shown.
                </Typography>
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>The deletion is applied when you click Save Changes.</Typography>
            </ConfirmDeleteDialog>
        </Box>
    );
}

function SharedFieldListItem({ shared, active, placements, onSelect }: { shared: SharedFieldDto; active: boolean; placements: FormFieldDefinitionDto[]; onSelect: () => void }) {
    const unsaved = useHasUnsavedChanges(shared.id);
    return (
        <Box
            role="button"
            tabIndex={0}
            onClick={onSelect}
            onKeyDown={(e) => e.key === 'Enter' && onSelect()}
            sx={{
                px: 1.25,
                py: 1,
                mb: 0.4,
                borderRadius: '8px',
                cursor: 'pointer',
                border: `1px solid ${active ? 'var(--mui-palette-primary-softBorder)' : 'transparent'}`,
                backgroundColor: active ? 'var(--mui-palette-primary-soft)' : 'transparent',
                '&:hover': { backgroundColor: active ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-subtle)' },
                outline: 'none',
                '&:focus-visible': { boxShadow: '0 0 0 2px rgb(var(--crm-accent-rgb) / 0.22)' },
            }}
        >
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                <Typography sx={{ fontSize: '0.84rem', fontWeight: active ? 700 : 600, color: active ? 'var(--crm-text-blue-900)' : 'var(--mui-palette-text-primary)' }} noWrap>
                    {shared.label}
                </Typography>
                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', flexShrink: 0 }}>{FIELD_TYPE_LABELS[shared.fieldType] ?? shared.fieldType}</Typography>
            </Box>
            <Box sx={{ mt: 0.5, display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                {placements.length === 0 && <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)' }}>Not on any form</Typography>}
                {placements.map((f) => (
                    <FormChip key={f.id} module={f.module} hidden={!f.isVisibleInForm} />
                ))}
                {unsaved && (
                    <Badge tone="unsaved" title="Changed in this session: click Save Changes to apply it">
                        Unsaved
                    </Badge>
                )}
            </Box>
        </Box>
    );
}

/** What every form takes from the shared field. */
function SharedSettingsSummary({ shared, configs }: { shared: SharedFieldDto; configs: FormConfigsPayload }) {
    const dropdown = shared.dropdownCategoryKey ? findCategoryByKey(configs, shared.dropdownCategoryKey) : undefined;
    const checks = activeFieldChecks(shared).length;
    const rows: [string, string][] = [
        ['Type', FIELD_TYPE_LABELS[shared.fieldType] ?? shared.fieldType],
        ...(dropdown ? ([['Options', `${dropdown.label} (${dropdown.options.filter((o) => o.isActive).length})`]] as [string, string][]) : []),
        ['Placeholder', shared.placeholder || '—'],
        ['Hint', shared.hint || '—'],
        ['Default value', shared.defaultValue || '—'],
        ['Validations', checks ? `${checks} check${checks === 1 ? '' : 's'}` : 'None'],
    ];
    return (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' }, gap: 1.25 }}>
            {rows.map(([label, value]) => (
                <Box key={label} sx={{ minWidth: 0, p: 1.25, borderRadius: '8px', backgroundColor: 'var(--mui-palette-background-subtle)', border: '1px solid var(--mui-palette-border-light)' }}>
                    <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</Typography>
                    <Typography sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{value}</Typography>
                </Box>
            ))}
        </Box>
    );
}

/** One form the shared field is on: where it sits there, its own Required / visibility, and Remove. */
function PlacementRow({ field, configs, first, canEdit, onRemove }: { field: FormFieldDefinitionDto; configs: FormConfigsPayload; first: boolean; canEdit: boolean; onRemove: () => void }) {
    const unsaved = useHasUnsavedChanges(field.id);
    return (
        <Box
            sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                flexWrap: 'wrap',
                px: 1.5,
                py: 1,
                borderTop: first ? 'none' : '1px solid var(--mui-palette-border-light)',
            }}
        >
            <FormChip module={field.module} />
            <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', flex: '1 1 160px', minWidth: 0, overflowWrap: 'anywhere' }}>
                {tabLabelOf(configs, field)} › {field.sectionLabel}
            </Typography>
            <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                {field.isRequired && <Badge tone="active">Required</Badge>}
                {!field.isVisibleInForm && <Badge tone="neutral">Hidden on form</Badge>}
                {unsaved && <Badge tone="unsaved">Unsaved</Badge>}
            </Box>
            {canEdit && (
                <Button
                    size="small"
                    variant="outlined"
                    startIcon={<RemoveCircleOutlineRoundedIcon />}
                    onClick={onRemove}
                    sx={{ ...secondaryButtonSx, py: 0.2, '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' } }}
                >
                    Remove
                </Button>
            )}
        </Box>
    );
}
