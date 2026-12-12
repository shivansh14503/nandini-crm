'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Box, Typography } from '@mui/material';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import IntegrationInstructionsOutlinedIcon from '@mui/icons-material/IntegrationInstructionsOutlined';
import ChecklistOutlinedIcon from '@mui/icons-material/ChecklistOutlined';
import AttachFileOutlinedIcon from '@mui/icons-material/AttachFileOutlined';
import CurrencyRupeeOutlinedIcon from '@mui/icons-material/CurrencyRupeeOutlined';
import BusinessOutlinedIcon from '@mui/icons-material/BusinessOutlined';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';
import TimelineOutlinedIcon from '@mui/icons-material/TimelineOutlined';

import { ROUTES } from '@/config/constants';
import { PdfActionsButton } from '@/components/pdf/PdfActionsButton';
import { withListOrigin } from '@/utils/listOrigin';
import { fmtDayOrRaw, fmtMoney } from '@/utils/formats';
import { findCrmUser } from '@/services/masterData.store';
import { useDevelopmentProject } from '@/hooks/queries/useDevelopmentProjects';
import { CLOSING_FILE_FIELDS, DEV_PROJECT_ENDED_STATUSES, PROJECT_FILE_FIELDS, type DevelopmentProject } from '@/types/developmentProject.types';
import { ClampedText } from '@/components/common/ClampedText';
import { EmailActions, PhoneActions } from '@/components/common/ContactActions';
import { EntityDetailDrawer, DrawerSectionCard, copyToClipboard, type FormTabDefinition } from '@/components/common/Drawer';
import { DynamicDrawerCustomFields } from '@/components/common/Drawer/DynamicDrawerCustomFields';
import { FileLinkList } from '@/components/forms/rhf/RhfFileList';
import { DevProjectStatusPill } from './devProjectBadges';
import { RequirementList } from './RequirementChecklistField';
import { DevProjectWorkBar } from './DevProjectWorkBar';
import { DevProjectVersionsPanel } from './DevProjectVersionsPanel';
import { DevProjectDiscussionPanel } from './DevProjectDiscussionPanel';
import { DevProjectClosingPanel, showsClosing } from './DevProjectClosingPanel';
import { DevProjectTimelinePanel } from './DevProjectTimelinePanel';
import type { DevProjectNotify } from './DevProjectActionDialogs';

export interface DevelopmentProjectDetailDrawerProps {
    project: DevelopmentProject | null;
    open: boolean;
    onClose: () => void;
    onEdit?: (id: string) => void;
    /** Messages of the project's actions (send / test a version …) for the list's toast. */
    onNotify: DevProjectNotify;
    hideBackdrop?: boolean;
}

const DRAWER_TABS: FormTabDefinition[] = [
    { id: 'overview', label: 'Overview', icon: <IntegrationInstructionsOutlinedIcon sx={{ fontSize: 16 }} /> },
    { id: 'requirements', label: 'Requirements', icon: <ChecklistOutlinedIcon sx={{ fontSize: 16 }} /> },
    { id: 'versions', label: 'Versions', icon: <LayersOutlinedIcon sx={{ fontSize: 16 }} /> },
    { id: 'discussion', label: 'Discussion', icon: <ForumOutlinedIcon sx={{ fontSize: 16 }} /> },
    { id: 'files', label: 'Files', icon: <AttachFileOutlinedIcon sx={{ fontSize: 16 }} /> },
    { id: 'timeline', label: 'Timeline', icon: <TimelineOutlinedIcon sx={{ fontSize: 16 }} /> },
];

const labelSx = { fontSize: '0.7rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)', letterSpacing: '0.04em', textTransform: 'uppercase' } as const;
const valueSx = { fontSize: '0.88rem', fontWeight: 600, color: 'var(--crm-slate-900)', mt: 0.3, overflowWrap: 'anywhere' } as const;
const gridSx = { display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2 } as const;
const iconSx = { fontSize: 18, color: 'var(--crm-module-development-projects-main)' } as const;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={labelSx}>{label}</Typography>
            {typeof children === 'string' ? <Typography sx={valueSx}>{children || '-'}</Typography> : <Box sx={{ mt: 0.4 }}>{children}</Box>}
        </Box>
    );
}

const rupees = (amount: string) => (amount === '' ? '-' : `₹ ${fmtMoney(Number(amount))}`);
const userName = (username: string) => (username ? findCrmUser(username)?.name || username : '-');

/** The project's side drawer from the list: Overview, Requirements, Versions, Discussion, Files and Timeline, plus its Changes. */
export function DevelopmentProjectDetailDrawer({ project, open, onClose, onEdit, onNotify, hideBackdrop }: DevelopmentProjectDetailDrawerProps) {
    const router = useRouter();
    const { data: fresh } = useDevelopmentProject(open && project?.id ? project.id : undefined);
    const p = fresh ?? project;
    if (!p) return null;

    // A closed or cancelled project is read only (the creator or an admin reopens a closed one from its work header).
    const ended = DEV_PROJECT_ENDED_STATUSES.includes(p.status);
    const handleEdit = () => (onEdit ? onEdit(p.id) : router.push(ROUTES.DEVELOPMENT_PROJECT_EDIT(p.id)));

    const overview = (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <DevProjectWorkBar project={p} onNotify={onNotify} />
            {showsClosing(p) && (
                <DrawerSectionCard title="Closing" icon={<TaskAltOutlinedIcon sx={iconSx} />}>
                    <DevProjectClosingPanel project={p} />
                </DrawerSectionCard>
            )}
            <DrawerSectionCard title="Project Details" icon={<BusinessOutlinedIcon sx={iconSx} />}>
                <Box sx={gridSx}>
                    <Field label="Status">
                        <DevProjectStatusPill status={p.status} />
                    </Field>
                    <Field label="Developer">{userName(p.assignedTo)}</Field>
                    <Field label="Organization Name">{p.organizationName}</Field>
                    <Field label="Contact Person">{p.contact}</Field>
                    <Field label="Contact Number">
                        {p.contactNumber ? (
                            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                                <Typography sx={{ ...valueSx, mt: 0 }}>{p.contactNumber}</Typography>
                                <PhoneActions phone={p.contactNumber} />
                            </Box>
                        ) : (
                            '-'
                        )}
                    </Field>
                    <Field label="Contact Email">
                        {p.contactEmail ? (
                            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                                <Typography sx={{ ...valueSx, mt: 0 }}>{p.contactEmail}</Typography>
                                <EmailActions email={p.contactEmail} />
                            </Box>
                        ) : (
                            '-'
                        )}
                    </Field>
                    <Field label="Expected Close Date">{fmtDayOrRaw(p.expectedCloseDate)}</Field>
                    <Field label="Tally Release">{p.tallyRelease}</Field>
                    <Field label="Tally Serial No">{p.tallySerialNo}</Field>
                </Box>
            </DrawerSectionCard>
            <DrawerSectionCard title="Amount" icon={<CurrencyRupeeOutlinedIcon sx={iconSx} />}>
                <Box sx={gridSx}>
                    <Field label="Project Amount">{rupees(p.projectAmount)}</Field>
                    <Field label="Advance Received">{p.advanceReceived}</Field>
                    {p.advanceReceived === 'Yes' && <Field label="Advance Amount">{rupees(p.advanceAmount)}</Field>}
                    <Field label="Balance Due">{rupees(p.balanceDue)}</Field>
                </Box>
            </DrawerSectionCard>
            <DynamicDrawerCustomFields module="development-projects" record={p} />
        </Box>
    );

    const requirements = (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <DrawerSectionCard title="Customization Requirement Checklist" icon={<ChecklistOutlinedIcon sx={iconSx} />}>
                {p.requirements.length ? <RequirementList lines={p.requirements} /> : <Typography sx={valueSx}>-</Typography>}
            </DrawerSectionCard>
            {p.requirementNotes && (
                <DrawerSectionCard title="Requirement Notes">
                    <ClampedText sx={{ fontSize: '0.88rem', color: 'var(--crm-slate-900)' }}>{p.requirementNotes}</ClampedText>
                </DrawerSectionCard>
            )}
        </Box>
    );

    const closingFiles = CLOSING_FILE_FIELDS.filter(({ key }) => p[key].length > 0);
    const files = (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <DrawerSectionCard title="Attachments" icon={<AttachFileOutlinedIcon sx={iconSx} />}>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {PROJECT_FILE_FIELDS.map(({ key, label }) => (
                        <Field key={key} label={label}>
                            {p[key].length ? <FileLinkList files={p[key]} /> : '-'}
                        </Field>
                    ))}
                </Box>
            </DrawerSectionCard>
            {/* The files of the (last) closing, kept after a Reopen; version files are on the Versions tab. */}
            {closingFiles.length > 0 && (
                <DrawerSectionCard title="Final Files" icon={<TaskAltOutlinedIcon sx={iconSx} />}>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        {closingFiles.map(({ key, label }) => (
                            <Field key={key} label={label}>
                                <FileLinkList files={p[key]} />
                            </Field>
                        ))}
                    </Box>
                </DrawerSectionCard>
            )}
        </Box>
    );

    const fileCount = [...PROJECT_FILE_FIELDS, ...CLOSING_FILE_FIELDS].reduce((n, { key }) => n + p[key].length, 0);

    return (
        <EntityDetailDrawer
            open={open}
            module="development-projects"
            onClose={onClose}
            hideBackdrop={hideBackdrop}
            title={p.organizationName || p.projectNumber}
            subtitle={[p.projectNumber, p.status].filter(Boolean).join(' · ')}
            avatarIcon={<IntegrationInstructionsOutlinedIcon />}
            headerActions={{
                onEdit: ended ? undefined : handleEdit,
                onView: () => router.push(withListOrigin(ROUTES.DEVELOPMENT_PROJECT_DETAIL(p.id))),
                custom: <PdfActionsButton module="DEVELOPMENT_PROJECT" recordId={p.id} variant="icon" />,
            }}
            formTabs={DRAWER_TABS.map((tab) =>
                tab.id === 'requirements' ? { ...tab, badge: p.requirements.length || undefined } : tab.id === 'files' ? { ...tab, badge: fileCount || undefined } : tab
            )}
            tabContents={{
                overview,
                requirements,
                versions: <DevProjectVersionsPanel project={p} />,
                discussion: <DevProjectDiscussionPanel project={p} onNotify={onNotify} />,
                files,
                timeline: <DevProjectTimelinePanel project={p} />,
            }}
            auditEntity={{ type: 'development-projects', id: p.id }}
            recordAudit={p}
            includeChangesTab
            primaryAction={ended ? undefined : { label: 'Edit Project', onClick: handleEdit }}
            secondaryAction={{
                label: 'Copy Project ID',
                icon: <ContentCopyOutlinedIcon sx={{ fontSize: 16 }} />,
                onClick: () => copyToClipboard(p.projectNumber),
            }}
        />
    );
}
