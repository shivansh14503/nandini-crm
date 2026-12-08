'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import type { SvgIconComponent } from '@mui/icons-material';
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ChecklistOutlinedIcon from '@mui/icons-material/ChecklistOutlined';
import PersonOutlineIcon from '@mui/icons-material/PersonOutlineOutlined';
import SyncAltOutlinedIcon from '@mui/icons-material/SyncAltOutlined';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import PauseCircleOutlinedIcon from '@mui/icons-material/PauseCircleOutlined';
import PlayCircleOutlinedIcon from '@mui/icons-material/PlayCircleOutlined';
import CancelOutlinedIcon from '@mui/icons-material/CancelOutlined';
import RocketLaunchOutlinedIcon from '@mui/icons-material/RocketLaunchOutlined';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';
import ReplayOutlinedIcon from '@mui/icons-material/ReplayOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineOutlined';
import RestoreFromTrashOutlinedIcon from '@mui/icons-material/RestoreFromTrashOutlined';
import UndoOutlinedIcon from '@mui/icons-material/UndoOutlined';
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutlineOutlined';
import HelpOutlineIcon from '@mui/icons-material/HelpOutlineOutlined';
import TimelineOutlinedIcon from '@mui/icons-material/TimelineOutlined';
import InsertDriveFileOutlinedIcon from '@mui/icons-material/InsertDriveFileOutlined';

import { ClampedText } from '@/components/common/ClampedText';
import { FormFieldsSkeleton } from '@/components/common/skeletons';
import { FileLinkList } from '@/components/forms/rhf/RhfFileList';
import { useDevProjectTimeline } from '@/hooks/queries/useDevelopmentProjects';
import { useModuleFormConfig } from '@/hooks/queries/useFormConfigs';
import { findCrmUser } from '@/services/masterData.store';
import type { DevelopmentProject, DevProjectTimelineEntry, DevProjectTimelineKind, VersionResult } from '@/types/developmentProject.types';
import { fmtDayOrRaw, fmtInstant } from '@/utils/formats';
import { VersionResultChip } from './DevProjectVersionsPanel';

const KIND_ICON: Record<DevProjectTimelineKind, SvgIconComponent> = {
    created: AddCircleOutlineIcon,
    edited: EditOutlinedIcon,
    requirements: ChecklistOutlinedIcon,
    developer: PersonOutlineIcon,
    status: SyncAltOutlinedIcon,
    started: PlayArrowRoundedIcon,
    hold: PauseCircleOutlinedIcon,
    resumed: PlayCircleOutlinedIcon,
    cancelled: CancelOutlinedIcon,
    deployed: RocketLaunchOutlinedIcon,
    closed: TaskAltOutlinedIcon,
    reopened: ReplayOutlinedIcon,
    deleted: DeleteOutlineIcon,
    restored: RestoreFromTrashOutlinedIcon,
    undone: UndoOutlinedIcon,
    version_sent: UploadFileOutlinedIcon,
    tested: FactCheckOutlinedIcon,
    message: ChatBubbleOutlineIcon,
};

/** Labels of keys that aren't form fields (the rest come from the Form Builder). */
const EXTRA_LABELS: Record<string, string> = { customFields: 'Custom fields', requirementNotes: 'Requirement Notes', contact: 'Contact Person' };

const userName = (username: string) => (username ? findCrmUser(username)?.name || username : 'Someone');
const humanize = (key: string) => key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
const textSx = { fontSize: '0.85rem', color: 'var(--crm-slate-900)' } as const;
const subtleSx = { fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;

/** What the person did, after their name ("sent Version 2 (final)"). */
function sentence(entry: DevProjectTimelineEntry, fieldLabel: (key: string) => string): string {
    const version = `Version ${entry.versionNumber ?? ''}${entry.isFinal ? ' (final)' : ''}`;
    switch (entry.kind) {
        case 'created':
            return 'created the project';
        case 'edited':
            return `edited ${entry.fields.map(fieldLabel).join(', ')}`;
        case 'undone':
            return `undid a change to ${entry.fields.map(fieldLabel).join(', ')}`;
        case 'requirements':
            return entry.added.length || entry.removed.length ? 'changed the requirement checklist' : 'reordered the requirement checklist';
        case 'developer':
            return entry.from ? `made ${userName(entry.to)} the developer, instead of ${userName(entry.from)}` : `made ${userName(entry.to)} the developer`;
        case 'status':
            return `moved the project from ${entry.from} to ${entry.to}`;
        case 'started':
            return 'started development';
        case 'hold':
            return 'put the project on hold';
        case 'resumed':
            return `resumed the project (${entry.to})`;
        case 'cancelled':
            return 'cancelled the project';
        case 'deployed':
            return entry.day ? `marked it deployed on ${fmtDayOrRaw(entry.day)}` : 'marked it deployed';
        case 'closed':
            return entry.day ? `closed the project on ${fmtDayOrRaw(entry.day)}` : 'closed the project';
        case 'reopened':
            return 'reopened the project for rework';
        case 'deleted':
            return 'deleted the project';
        case 'restored':
            return 'restored the project';
        case 'version_sent':
            return `sent ${version}`;
        case 'tested':
            return `tested ${version}`;
        case 'message':
            return entry.isQuestion ? 'asked a question' : entry.to === 'reply' ? 'replied' : 'wrote a message';
    }
}

function LineList({ label, lines }: { label: string; lines: string[] }) {
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)' }}>{label}</Typography>
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {lines.map((line, i) => (
                    <Typography component="li" key={i} sx={{ ...textSx, overflowWrap: 'anywhere' }}>
                        {line}
                    </Typography>
                ))}
            </Box>
        </Box>
    );
}

function TimelineItem({ entry, last, fieldLabel }: { entry: DevProjectTimelineEntry; last: boolean; fieldLabel: (key: string) => string }) {
    const Icon = entry.kind === 'message' && entry.isQuestion ? HelpOutlineIcon : KIND_ICON[entry.kind];
    return (
        <Box sx={{ display: 'flex', gap: 1.5, minWidth: 0 }}>
            {/* The rail: an icon tile per step, joined by a line. */}
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
                <Box
                    sx={{
                        width: 32,
                        height: 32,
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'var(--crm-module-development-projects-soft)',
                        border: '1px solid var(--crm-module-development-projects-border)',
                        color: 'var(--crm-module-development-projects-text)',
                    }}
                >
                    <Icon sx={{ fontSize: 17 }} />
                </Box>
                {!last && <Box sx={{ flex: 1, width: '2px', minHeight: 12, backgroundColor: 'var(--mui-palette-border-main)', my: 0.5 }} />}
            </Box>
            <Box sx={{ flex: 1, minWidth: 0, pb: last ? 0 : 2, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1, rowGap: 0.5, pt: 0.6 }}>
                    <Typography sx={{ fontSize: '0.86rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                        <Box component="span" sx={{ fontWeight: 700 }}>
                            {userName(entry.by)}
                        </Box>{' '}
                        {sentence(entry, fieldLabel)}
                    </Typography>
                    {entry.kind === 'tested' && entry.result && <VersionResultChip result={entry.result as VersionResult} />}
                </Box>
                <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-muted)' }}>{fmtInstant(entry.at)}</Typography>
                {entry.text && <ClampedText sx={textSx}>{entry.text}</ClampedText>}
                {entry.added.length > 0 && <LineList label="Added" lines={entry.added} />}
                {entry.removed.length > 0 && <LineList label="Removed" lines={entry.removed} />}
                {entry.files.length > 0 && <FileLinkList files={entry.files} />}
                {entry.fileNames.length > 0 && (
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.4 }}>
                        {entry.fileNames.map((name, i) => (
                            <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                                <InsertDriveFileOutlinedIcon sx={{ fontSize: 16, color: 'var(--mui-palette-text-muted)', flexShrink: 0 }} />
                                <Typography sx={subtleSx}>{name}</Typography>
                            </Box>
                        ))}
                    </Box>
                )}
            </Box>
        </Box>
    );
}

/**
 * The Timeline tab (CRM-311): every step of the project, newest first: who did it, when, the reason or comment, and
 * the files that went with it. Version and test files open from here; the closing's files are named (they open from
 * the Files tab).
 */
export function DevProjectTimelinePanel({ project }: { project: DevelopmentProject }) {
    const { data, isPending, isError } = useDevProjectTimeline(project.id, project.updatedAt);
    const { getField } = useModuleFormConfig('development-projects');
    const fieldLabel = (key: string) => getField(key)?.label || EXTRA_LABELS[key] || humanize(key);

    if (isPending) return <FormFieldsSkeleton fields={4} columns={1} />;
    if (isError) return <Typography sx={{ fontSize: '0.85rem', color: 'var(--mui-palette-error-main)' }}>The timeline could not be loaded.</Typography>;
    if (!data.length) {
        return (
            <Box sx={{ textAlign: 'center', py: 4, px: 2 }}>
                <TimelineOutlinedIcon sx={{ fontSize: 40, color: 'var(--mui-palette-text-muted)' }} />
                <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-700)', mt: 1 }}>Nothing yet</Typography>
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.5 }}>Every step of the project shows here.</Typography>
            </Box>
        );
    }
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            {data.map((entry, i) => (
                <TimelineItem key={entry.id} entry={entry} last={i === data.length - 1} fieldLabel={fieldLabel} />
            ))}
        </Box>
    );
}
