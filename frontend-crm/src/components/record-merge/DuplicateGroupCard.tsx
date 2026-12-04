'use client';

import React from 'react';
import { Box, Button, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import MergeTypeRoundedIcon from '@mui/icons-material/MergeTypeRounded';
import { RecordLink } from '@/components/common/RecordLink';
import { DUPLICATE_MODULE_ROUTE } from '@/components/forms/duplicateMatchDisplay';
import { getModuleColor } from '@/theme/moduleColors';
import type { DuplicateFinderView, DuplicateGroup, DuplicateGroupMember, FinderModule } from '@/types/duplicates.types';
import { fmtCount, fmtInstantDay } from '@/utils/formats';
import { chipSx, dismissActionSx, hiddenRecordLabel, outlinedActionSx, warnChipSx } from './duplicateFinderUi';

/** "Not duplicates" writes every pair of the listed records: at most 25 of them (the API's limit). */
export const MAX_PAIR_DISMISS_IDS = 25;

const headCellSx = {
    fontSize: '0.68rem',
    fontWeight: 700,
    letterSpacing: '0.04em',
    textTransform: 'uppercase',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-subtle)',
    borderBottom: '1px solid var(--mui-palette-border-main)',
    py: 0.75,
    px: 1.25,
    whiteSpace: 'nowrap',
} as const;

const cellSx = {
    fontSize: '0.78rem',
    color: 'var(--crm-slate-900)',
    borderBottom: '1px solid var(--mui-palette-border-light)',
    py: 0.75,
    px: 1.25,
    verticalAlign: 'top',
    overflowWrap: 'anywhere',
} as const;

const mutedCellSx = { ...cellSx, color: 'var(--mui-palette-text-secondary)' } as const;

export interface DuplicateGroupCardProps {
    module: FinderModule;
    group: DuplicateGroup;
    view: DuplicateFinderView;
    /** Document Series: whether the module's record number shows. */
    showNumber: boolean;
    busy?: boolean;
    onOpenRecord: (id: string) => void;
    /** "Not duplicates": every pair of these (visible) records. */
    onNotDuplicates: (ids: string[]) => void;
    /** "Ignore this value" (Data admins). */
    onIgnoreValue: () => void;
    /** The role may edit records of the module (a merge needs it); false disables Compare & merge with a reason. */
    canEditModule: boolean;
    /** "Compare & merge": the (visible) records of the group, oldest first; more than two ask which two first. */
    onMerge: (ids: string[]) => void;
}

/**
 * One duplicate group of the finder: the value the records share, how many there are (and how many the caller can't
 * open), and the records oldest first. "Not duplicates" hides the group; "Ignore this value" (Data admins) hides
 * every group of the value, e.g. a placeholder number. "Compare & merge" (two or more records the admin can open, not
 * oversized) opens the compare-and-merge dialog (DAT-02 PR 3).
 */
export function DuplicateGroupCard({ module, group, view, showNumber, canEditModule, busy, onOpenRecord, onNotDuplicates, onIgnoreValue, onMerge }: DuplicateGroupCardProps) {
    const colors = getModuleColor(module);
    const visibleIds = group.members.filter((m) => m.visible && m.id).map((m) => m.id as string);
    const tooMany = visibleIds.length > MAX_PAIR_DISMISS_IDS;
    const canPairDismiss = !group.oversized && visibleIds.length >= 2 && !tooMany;
    const canIgnore = view === 'admin';
    const canMerge = !group.oversized && visibleIds.length >= 2 && canEditModule;
    const listed = group.members.length;
    const showOrganization = module !== 'organizations';
    const showStatus = group.members.some((m) => m.status);
    const titleId = React.useId();

    return (
        <Box
            component="li"
            aria-labelledby={titleId}
            sx={{
                listStyle: 'none',
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
                borderRadius: '12px',
                border: '1px solid var(--mui-palette-border-main)',
                backgroundColor: 'var(--mui-palette-background-paper)',
                overflow: 'hidden',
            }}
        >
            {/* Header: the shared value and the counts */}
            <Box sx={{ px: 1.5, py: 1.25, display: 'flex', alignItems: 'flex-start', gap: 1, flexWrap: 'wrap', borderBottom: '1px solid var(--mui-palette-border-main)' }}>
                <Box component="span" aria-hidden sx={{ width: 10, height: 10, mt: '6px', borderRadius: '50%', backgroundColor: colors.main, flexShrink: 0 }} />
                <Typography
                    id={titleId}
                    component="h3"
                    sx={{ flex: '1 1 180px', minWidth: 0, fontWeight: 700, fontSize: '0.88rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere', lineHeight: 1.45 }}
                >
                    {group.key}
                </Typography>
                <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', alignItems: 'center' }}>
                    <Box component="span" sx={chipSx}>
                        {fmtCount(group.size)} records
                    </Box>
                    {view === 'admin' && group.hiddenCount > 0 && (
                        <Tooltip title="Records you can't open are listed without their details.">
                            <Box component="span" sx={chipSx}>
                                <VisibilityOffOutlinedIcon sx={{ fontSize: 13 }} />+{fmtCount(group.hiddenCount)} you can&apos;t open
                            </Box>
                        </Tooltip>
                    )}
                    {group.oversized && (
                        <Tooltip title={`More than 50 records share this value; the first ${fmtCount(listed)} are listed.`}>
                            <Box component="span" sx={warnChipSx}>
                                Oversized
                            </Box>
                        </Tooltip>
                    )}
                </Box>
            </Box>

            {/* Members, oldest first */}
            <Box sx={{ overflowX: 'auto', minWidth: 0 }}>
                <Table size="small" sx={{ minWidth: 480 }} aria-label={`Records sharing ${group.key}`}>
                    <TableHead>
                        <TableRow>
                            <TableCell sx={headCellSx}>{showNumber ? 'Record' : 'Name'}</TableCell>
                            {showNumber && <TableCell sx={headCellSx}>Name</TableCell>}
                            {showOrganization && <TableCell sx={headCellSx}>Organization</TableCell>}
                            <TableCell sx={headCellSx}>Owner</TableCell>
                            <TableCell sx={headCellSx}>Created</TableCell>
                            {showStatus && <TableCell sx={headCellSx}>Status</TableCell>}
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {group.members.map((member, index) => (
                            <MemberRow
                                key={member.id ?? `hidden-${index}`}
                                module={module}
                                member={member}
                                showNumber={showNumber}
                                showOrganization={showOrganization}
                                showStatus={showStatus}
                                oldest={index === 0}
                                onOpen={onOpenRecord}
                            />
                        ))}
                    </TableBody>
                </Table>
            </Box>

            {/* Actions */}
            <Box sx={{ mt: 'auto', px: 1.5, py: 1.25, display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                {!group.oversized && (
                    <Tooltip
                        title={
                            !canEditModule
                                ? 'Merging needs the Edit permission for this module.'
                                : visibleIds.length < 2
                                ? 'You can open fewer than two of these records.'
                                : visibleIds.length > 2
                                  ? 'Pick two of these records, compare them field by field and merge them.'
                                  : 'Compare the two records field by field and merge them into one.'
                        }
                    >
                        <span>
                            <Button
                                variant="outlined"
                                size="small"
                                disabled={busy || !canMerge}
                                onClick={() => onMerge(visibleIds)}
                                startIcon={<MergeTypeRoundedIcon />}
                                sx={{ ...outlinedActionSx, color: 'var(--crm-text-blue-700)', borderColor: 'var(--mui-palette-primary-softBorder)' }}
                            >
                                Compare &amp; merge
                            </Button>
                        </span>
                    </Tooltip>
                )}
                {!group.oversized && (
                    <Tooltip
                        title={
                            tooMany
                                ? `Too many records to mark at once (${MAX_PAIR_DISMISS_IDS} at most).`
                                : visibleIds.length < 2
                                  ? 'You can open fewer than two of these records.'
                                  : 'These records are different: stop showing them as possible duplicates.'
                        }
                    >
                        <span>
                            <Button variant="outlined" size="small" disabled={busy || !canPairDismiss} onClick={() => onNotDuplicates(visibleIds)} sx={dismissActionSx}>
                                Not duplicates
                            </Button>
                        </span>
                    </Tooltip>
                )}
                {canIgnore && (
                    <Tooltip title="Stop grouping every record by this value under this rule (e.g. a placeholder number).">
                        <span>
                            <Button variant="outlined" size="small" disabled={busy} onClick={onIgnoreValue} sx={dismissActionSx}>
                                Ignore this value
                            </Button>
                        </span>
                    </Tooltip>
                )}
                {group.oversized && !canIgnore && (
                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                        Too many records share this value to review here. A Data admin can ignore it.
                    </Typography>
                )}
            </Box>
        </Box>
    );
}

function MemberRow({
    module,
    member,
    showNumber,
    showOrganization,
    showStatus,
    oldest,
    onOpen,
}: {
    module: FinderModule;
    member: DuplicateGroupMember;
    showNumber: boolean;
    showOrganization: boolean;
    showStatus: boolean;
    oldest: boolean;
    onOpen: (id: string) => void;
}) {
    const columns = 3 + (showNumber ? 1 : 0) + (showOrganization ? 1 : 0) + (showStatus ? 1 : 0);
    if (!member.visible || !member.id) {
        return (
            <TableRow>
                <TableCell colSpan={columns} sx={{ ...mutedCellSx, fontStyle: 'italic' }}>
                    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                        <VisibilityOffOutlinedIcon sx={{ fontSize: 14, color: 'var(--mui-palette-text-muted)' }} />
                        {hiddenRecordLabel(module)}
                    </Box>
                </TableCell>
            </TableRow>
        );
    }
    const id = member.id;
    const name = member.name || 'Untitled';
    const link = (label: string) => (
        <RecordLink href={DUPLICATE_MODULE_ROUTE[module](id)} onOpen={() => onOpen(id)} sx={{ fontSize: '0.78rem', fontWeight: 600 }}>
            {label}
        </RecordLink>
    );
    return (
        <TableRow hover sx={{ '&:hover': { backgroundColor: 'var(--mui-palette-background-hover)' } }}>
            <TableCell sx={cellSx}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                    {link(showNumber && member.code ? member.code : name)}
                    {oldest && (
                        <Tooltip title="The oldest record of the group">
                            <Box component="span" sx={{ ...chipSx, fontSize: '0.62rem', py: 0 }}>
                                Oldest
                            </Box>
                        </Tooltip>
                    )}
                </Box>
            </TableCell>
            {showNumber && <TableCell sx={cellSx}>{name}</TableCell>}
            {showOrganization && <TableCell sx={mutedCellSx}>{member.organizationName || '—'}</TableCell>}
            <TableCell sx={mutedCellSx}>{member.ownerName || '—'}</TableCell>
            <TableCell sx={{ ...mutedCellSx, whiteSpace: 'nowrap' }}>{fmtInstantDay(member.createdAt) || '—'}</TableCell>
            {showStatus && <TableCell sx={mutedCellSx}>{member.status || '—'}</TableCell>}
        </TableRow>
    );
}
