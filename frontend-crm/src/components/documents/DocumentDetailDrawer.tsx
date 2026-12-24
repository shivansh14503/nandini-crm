'use client';

import React, { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Box, Button } from '@mui/material';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';

import { ROUTES } from '@/config/constants';
import { ViewOpportunityButton } from '@/components/opportunities/ViewOpportunityButton';
import { withListOrigin } from '@/utils/listOrigin';
import { recordFileService } from '@/services/recordFile.service';
import type { Document } from '@/types/document.types';
import { useDocument } from '@/hooks/queries';
import { AppToast } from '@/components/common/AppToast';
import { EntityDetailDrawer, type DrawerBadgeItem, type FormTabDefinition } from '@/components/common/Drawer';
import { formatDay } from '@/components/common/Drawer/layout/drawerFields';
import { useOpenRecord } from '@/components/pulse/tracker/openRecords';
import { DocumentInfoSection, DocumentOpportunitySection } from './DocumentDetails';
import { deleteButtonSx } from './documentButtons';
import { useDocumentActions } from './useDocumentActions';
import { FILE_KIND_LABELS, FileKindIcon, documentTitle, fileKind } from './documentDisplay';

export interface DocumentDetailDrawerProps {
    document: Document | null;
    open: boolean;
    onClose: () => void;
    /** After its own Delete (it closes itself). */
    onDeleted?: (id: string) => void;
    hideBackdrop?: boolean;
}

const TABS: FormTabDefinition[] = [{ id: 'overview', label: 'Overview', icon: <ArticleOutlinedIcon sx={{ fontSize: 18 }} /> }];

/**
 * A document's side drawer: its details, the file and the opportunity it belongs to, with Edit and Delete for the roles
 * that hold them (CRM-693); both change the opportunity's Documentation section.
 */
export function DocumentDetailDrawer({ document, open, onClose, onDeleted, hideBackdrop }: DocumentDetailDrawerProps) {
    const router = useRouter();
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });
    const notify = useCallback((message: string, severity: 'success' | 'error') => setToast({ open: true, message, severity }), []);
    const actions = useDocumentActions(notify);
    const { data: fresh } = useDocument(open && document?.id ? document.id : undefined);
    const d = fresh ?? document;
    // A document has no Changes tab, which is where the drawer reads the open record from.
    useOpenRecord(open ? 'documents' : undefined, d?.id);
    const toastBar = <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />;
    // Closed by its own Delete: the message still shows.
    if (!d) return toastBar;

    const canEdit = actions.canEdit(d);
    const remove = async () => {
        if (!(await actions.remove(d))) return;
        onClose();
        onDeleted?.(d.id);
    };

    const badges: DrawerBadgeItem[] = [
        ...(d.documentFile ? [{ label: FILE_KIND_LABELS[fileKind(d.documentFile)] }] : []),
        ...(d.documentDate ? [{ label: formatDay(d.documentDate) }] : []),
        ...(d.opportunityCode ? [{ label: d.opportunityCode, isMonospace: true }] : []),
    ];

    return (
        <>
            <EntityDetailDrawer
                open={open}
                module="documents"
                onClose={onClose}
                hideBackdrop={hideBackdrop}
                title={documentTitle(d)}
                subtitle={[d.opportunity, d.organizationName].filter(Boolean).join(' · ')}
                avatarIcon={<FileKindIcon file={d.documentFile} size={22} />}
                avatarBg="var(--mui-palette-primary-soft)"
                verified={false}
                badges={badges}
                headerActions={{ ...(canEdit ? { onEdit: () => actions.openEdit(d) } : {}), onView: () => router.push(withListOrigin(ROUTES.DOCUMENT_DETAIL(d.id))) }}
                formTabs={TABS}
                tabContents={{
                    overview: (
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <DocumentInfoSection document={d} />
                            <DocumentOpportunitySection document={d} />
                        </Box>
                    ),
                }}
                recordAudit={d}
                recordEditable={canEdit}
                includeChangesTab={false}
                primaryAction={canEdit ? { label: 'Edit Document', icon: <EditOutlinedIcon sx={{ fontSize: 16 }} />, onClick: () => actions.openEdit(d) } : undefined}
                footerActions={
                    <>
                        {actions.canDelete(d) && (
                            <Button
                                startIcon={<DeleteOutlineRoundedIcon sx={{ fontSize: 16 }} />}
                                onClick={() => void remove()}
                                sx={deleteButtonSx}
                            >
                                Delete
                            </Button>
                        )}
                        <ViewOpportunityButton opportunityId={d.opportunityId} />
                    </>
                }
                secondaryAction={
                    d.documentFile
                        ? {
                              label: 'Open File',
                              icon: <OpenInNewRoundedIcon sx={{ fontSize: 16 }} />,
                              onClick: () => window.open(recordFileService.fileUrl(d.documentFile!), '_blank', 'noopener,noreferrer'),
                          }
                        : undefined
                }
            />
            {actions.dialog}
            {toastBar}
        </>
    );
}
