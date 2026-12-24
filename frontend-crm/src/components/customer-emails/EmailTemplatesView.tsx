'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Box, Button, CircularProgress, IconButton, InputAdornment, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined';
import MailOutlineRoundedIcon from '@mui/icons-material/MailOutlineRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { AppToast, type AppToastProps } from '@/components/common/AppToast';
import { Badge, ConfirmDeleteDialog, EmptyState, errorMessage, inputSx, PillTabs, primaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useAuth } from '@/context/AuthContext';
import { useDeleteEmailTemplate, useEmailTemplates } from '@/hooks/queries/useCustomerEmails';
import { TEMPLATE_MODULE_LABELS, TEMPLATE_MODULES, type EmailTemplate, type TemplateModule } from '@/types/customerEmail.types';
import { hasAdminArea } from '@/utils/adminRoles';
import { EmailTemplateDialog, type EmailTemplateDialogMode } from './EmailTemplateDialog';
import { hintSx } from './customerEmailUi';

type ToastSeverity = NonNullable<AppToastProps['severity']>;

/** /email-templates (COM-01): the caller's own templates and the shared ones, by folder, with search and filters. */

type Scope = 'all' | 'mine' | 'shared';

const iconButtonSx = {
    width: 34,
    height: 34,
    borderRadius: '8px',
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
} as const;

const dangerIconSx = {
    ...iconButtonSx,
    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
} as const;

function TemplateCard({ template, onOpen, onCopy, onDelete }: { template: EmailTemplate; onOpen: () => void; onCopy: () => void; onDelete: () => void }) {
    return (
        <Box sx={{ ...surfaceSx, p: { xs: 1.5, sm: 1.75 }, display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, minWidth: 0 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography component="h3" sx={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                        {template.name}
                    </Typography>
                    <Typography sx={{ ...hintSx, overflowWrap: 'anywhere' }}>{template.subject}</Typography>
                </Box>
                <Box sx={{ display: 'flex', gap: 0.5, flexShrink: 0 }}>
                    <Tooltip title={template.canEdit ? 'Edit' : 'View'}>
                        <IconButton aria-label={`${template.canEdit ? 'Edit' : 'View'} ${template.name}`} onClick={onOpen} sx={iconButtonSx}>
                            {template.canEdit ? <EditOutlinedIcon sx={{ fontSize: 17 }} /> : <VisibilityOutlinedIcon sx={{ fontSize: 17 }} />}
                        </IconButton>
                    </Tooltip>
                    <Tooltip title="Save a copy">
                        <IconButton aria-label={`Save a copy of ${template.name}`} onClick={onCopy} sx={iconButtonSx}>
                            <ContentCopyOutlinedIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                    </Tooltip>
                    {template.canEdit && (
                        <Tooltip title="Delete">
                            <IconButton aria-label={`Delete ${template.name}`} onClick={onDelete} sx={dangerIconSx}>
                                <DeleteOutlineRoundedIcon sx={{ fontSize: 17 }} />
                            </IconButton>
                        </Tooltip>
                    )}
                </Box>
            </Box>
            <Typography
                sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', whiteSpace: 'pre-line', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }}
            >
                {template.body}
            </Typography>
            <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mt: 'auto', pt: 0.25 }}>
                <Badge tone="custom">{TEMPLATE_MODULE_LABELS[template.module]}</Badge>
                {template.shared ? <Badge tone="shared">Shared</Badge> : <Badge tone="neutral">Personal</Badge>}
                {template.shared && <Badge tone="system">By {template.ownerName}</Badge>}
            </Box>
        </Box>
    );
}

export function EmailTemplatesView() {
    const { user } = useAuth();
    const canShare = hasAdminArea(user, 'channels');
    const templates = useEmailTemplates();
    const remove = useDeleteEmailTemplate();
    const [scope, setScope] = useState<Scope>('all');
    const [module, setModule] = useState<TemplateModule | 'any'>('any');
    const [search, setSearch] = useState('');
    const [dialog, setDialog] = useState<EmailTemplateDialogMode | null>(null);
    const [deleting, setDeleting] = useState<EmailTemplate | null>(null);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: ToastSeverity }>({ open: false, message: '', severity: 'success' });
    const notify = (message: string, severity: ToastSeverity = 'success') => setToast({ open: true, message, severity });

    const all = useMemo(() => templates.data ?? [], [templates.data]);
    const mineCount = all.filter((t) => !t.shared).length;
    const folders = useMemo(() => [...new Set(all.map((t) => t.folder).filter((f): f is string => Boolean(f)))].sort((a, b) => a.localeCompare(b)), [all]);
    const visible = useMemo(() => {
        const q = search.trim().toLowerCase();
        return all.filter(
            (t) =>
                (scope === 'all' || (scope === 'shared') === t.shared) &&
                (module === 'any' || t.module === module) &&
                (!q || [t.name, t.subject, t.body, t.folder ?? ''].some((v) => v.toLowerCase().includes(q)))
        );
    }, [all, scope, module, search]);
    const byFolder = useMemo(() => {
        const groups = new Map<string, EmailTemplate[]>();
        for (const t of visible) groups.set(t.folder ?? '', [...(groups.get(t.folder ?? '') ?? []), t]);
        return [...groups.entries()].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)));
    }, [visible]);

    const newButton = (
        <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setDialog({ kind: 'new' })} sx={{ ...primaryButtonSx, minHeight: 36 }}>
            New template
        </Button>
    );

    const confirmDelete = async () => {
        if (!deleting) return;
        try {
            await remove.mutateAsync(deleting.id);
            notify('Template deleted');
        } catch (err) {
            notify(errorMessage(err, 'Could not delete the template.'), 'error');
        }
        setDeleting(null);
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: { xs: 'stretch', sm: 'center' }, gap: 1.5, flexDirection: { xs: 'column', sm: 'row' }, flexWrap: 'wrap' }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.15rem', color: 'var(--crm-slate-900)' }}>
                        Email Templates
                    </Typography>
                    <Typography sx={hintSx}>
                        Ready-made emails for the Email button on leads, opportunities, quotations, contacts, tickets and referrals. Fields such as the customer&apos;s name fill themselves in from the record.
                    </Typography>
                </Box>
                {newButton}
            </Box>

            {all.length > 0 && (
                <Box sx={{ display: 'flex', gap: 1.5, alignItems: { xs: 'stretch', md: 'center' }, flexDirection: { xs: 'column', md: 'row' }, flexWrap: 'wrap' }}>
                    <PillTabs<Scope>
                        items={[
                            { key: 'all', label: 'All', count: all.length },
                            { key: 'mine', label: 'Personal', count: mineCount },
                            { key: 'shared', label: 'Shared', count: all.length - mineCount },
                        ]}
                        value={scope}
                        onChange={setScope}
                    />
                    <Box sx={{ display: 'flex', gap: 1, ml: { md: 'auto' }, flexDirection: { xs: 'column', sm: 'row' }, minWidth: 0 }}>
                        <TextField
                            select
                            size="small"
                            value={module}
                            onChange={(e) => setModule(e.target.value as TemplateModule | 'any')}
                            sx={{ ...inputSx, minWidth: { sm: 180 } }}
                            slotProps={{ select: { clearTo: 'any' }, htmlInput: { 'aria-label': 'Used for' } }}
                        >
                            <MenuItem value="any">Every module</MenuItem>
                            {TEMPLATE_MODULES.map((m) => (
                                <MenuItem key={m} value={m}>
                                    {TEMPLATE_MODULE_LABELS[m]}
                                </MenuItem>
                            ))}
                        </TextField>
                        <TextField
                            size="small"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search templates"
                            sx={{ ...inputSx, flex: { sm: '0 1 300px' } }}
                            slotProps={{
                                htmlInput: { 'aria-label': 'Search templates' },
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
                </Box>
            )}

            {templates.isLoading && (
                <Box sx={{ py: 6, display: 'flex', justifyContent: 'center' }}>
                    <CircularProgress size={26} />
                </Box>
            )}
            {templates.isError && <Alert severity="error">{errorMessage(templates.error, 'Could not load the templates. Try again.')}</Alert>}
            {templates.data && all.length === 0 && (
                <Box sx={surfaceSx}>
                    <EmptyState
                        icon={<MailOutlineRoundedIcon sx={{ fontSize: 36 }} />}
                        title="No email templates yet"
                        description="Write the emails you send often (a quotation cover note, a follow-up, a payment reminder) once, and pick them from the Email button of a record."
                        action={newButton}
                    />
                </Box>
            )}
            {all.length > 0 && visible.length === 0 && <Typography sx={{ ...hintSx, py: 3, textAlign: 'center' }}>No templates match.</Typography>}
            {byFolder.map(([folder, items]) => (
                <Box key={folder || '(none)'} component="section" aria-label={folder || 'No folder'} sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
                    {(folder || byFolder.length > 1) && (
                        <Typography component="h2" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, fontWeight: 700, fontSize: '0.9rem', color: 'var(--crm-slate-900)' }}>
                            <FolderOutlinedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)' }} />
                            {folder || 'No folder'}
                        </Typography>
                    )}
                    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' }, gap: 1.25 }}>
                        {items.map((t) => (
                            <TemplateCard
                                key={t.id}
                                template={t}
                                onOpen={() => setDialog(t.canEdit ? { kind: 'edit', template: t } : { kind: 'view', template: t })}
                                onCopy={() => setDialog({ kind: 'copy', template: t })}
                                onDelete={() => setDeleting(t)}
                            />
                        ))}
                    </Box>
                </Box>
            ))}

            {dialog && (
                <EmailTemplateDialog
                    mode={dialog}
                    folders={folders}
                    canShare={canShare}
                    onClose={() => setDialog(null)}
                    onSaved={(message) => {
                        setDialog(null);
                        notify(message);
                    }}
                />
            )}
            <ConfirmDeleteDialog open={Boolean(deleting)} title="Delete this template?" confirmDisabled={remove.isPending} onConfirm={() => void confirmDelete()} onClose={() => setDeleting(null)}>
                {deleting?.shared ? `"${deleting.name}" is shared: nobody will be able to pick it any more.` : `"${deleting?.name}" will be gone for good.`} Emails already sent stay on their records.
            </ConfirmDeleteDialog>
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} autoHideDuration={toast.severity === 'error' ? 6000 : 4000} />
        </Box>
    );
}
