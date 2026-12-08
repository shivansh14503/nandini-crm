'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';

import { ClampedText } from '@/components/common/ClampedText';
import { DrawerSectionCard } from '@/components/common/Drawer';
import { FormFieldsSkeleton } from '@/components/common/skeletons';
import { FileLinkList } from '@/components/forms/rhf/RhfFileList';
import { useDevProjectVersions } from '@/hooks/queries/useDevelopmentProjects';
import { findCrmUser } from '@/services/masterData.store';
import { VERSION_FILE_FIELDS, type DevelopmentProject, type DevelopmentProjectVersion, type VersionResult } from '@/types/developmentProject.types';
import { fmtInstant } from '@/utils/formats';

const RESULT_HUE: Record<VersionResult, string> = { Waiting: 'amber', Passed: 'emerald', 'Issues found': 'red', Replaced: 'slate' };
const RESULT_LABEL: Record<VersionResult, string> = { Waiting: 'Waiting for test', Passed: 'Passed', 'Issues found': 'Issues found', Replaced: 'Replaced' };

const userName = (username: string) => (username ? findCrmUser(username)?.name || username : '');
const labelSx = { fontSize: '0.7rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)', letterSpacing: '0.04em', textTransform: 'uppercase' } as const;
const textSx = { fontSize: '0.85rem', color: 'var(--crm-slate-900)' } as const;

export function VersionResultChip({ result }: { result: VersionResult }) {
    const hue = RESULT_HUE[result];
    return (
        <Box
            component="span"
            sx={{
                display: 'inline-flex',
                alignItems: 'center',
                px: 0.9,
                py: 0.2,
                borderRadius: '12px',
                fontSize: '0.72rem',
                fontWeight: 700,
                whiteSpace: 'nowrap',
                backgroundColor: `var(--crm-${hue}-50)`,
                color: `var(--crm-${hue}-700)`,
                border: `1px solid var(--crm-${hue}-200)`,
            }}
        >
            {RESULT_LABEL[result]}
        </Box>
    );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={labelSx}>{label}</Typography>
            <Box sx={{ mt: 0.4 }}>{children}</Box>
        </Box>
    );
}

function VersionCard({ version, project }: { version: DevelopmentProjectVersion; project: DevelopmentProject }) {
    const delivered = project.requirements.filter((r) => version.deliveredRequirementIds.includes(r.id));
    const tested = version.result === 'Passed' || version.result === 'Issues found';
    return (
        <DrawerSectionCard
            title={
                <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                    <Typography sx={{ fontSize: '0.85rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                        Version {version.versionNumber}
                        {version.isFinal ? ' · Final' : ''}
                    </Typography>
                    <VersionResultChip result={version.result} />
                </Box>
            }
        >
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)' }}>
                    Sent by {userName(version.createdBy)} on {fmtInstant(version.createdAt)}
                </Typography>
                <ClampedText sx={textSx}>{version.comment}</ClampedText>
                {delivered.length > 0 && (
                    <Labeled label="Delivers">
                        <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                            {delivered.map((r) => (
                                <Typography component="li" key={r.id} sx={{ ...textSx, overflowWrap: 'anywhere' }}>
                                    {r.text}
                                </Typography>
                            ))}
                        </Box>
                    </Labeled>
                )}
                {VERSION_FILE_FIELDS.filter((f) => version[f.key].length > 0).map((f) => (
                    <Labeled key={f.key} label={f.label}>
                        <FileLinkList files={version[f.key]} />
                    </Labeled>
                ))}
                {tested && (
                    <Box
                        sx={{
                            p: 1.25,
                            borderRadius: '8px',
                            backgroundColor: 'var(--mui-palette-background-subtle)',
                            border: '1px solid var(--mui-palette-border-light)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 1,
                            minWidth: 0,
                        }}
                    >
                        <Typography sx={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--crm-slate-700)' }}>
                            {version.result} · tested by {userName(version.testedBy)}
                            {version.testedAt ? ` on ${fmtInstant(version.testedAt)}` : ''}
                        </Typography>
                        {version.testNotes && <ClampedText sx={textSx}>{version.testNotes}</ClampedText>}
                        {version.testFiles.length > 0 && <FileLinkList files={version.testFiles} />}
                    </Box>
                )}
            </Box>
        </DrawerSectionCard>
    );
}

/** The Versions tab: every version, newest first, with its files and test result. */
export function DevProjectVersionsPanel({ project }: { project: DevelopmentProject }) {
    const { data, isPending, isError } = useDevProjectVersions(project.id);
    if (isPending) return <FormFieldsSkeleton fields={3} columns={1} />;
    if (isError) return <Typography sx={{ fontSize: '0.85rem', color: 'var(--mui-palette-error-main)' }}>The versions could not be loaded.</Typography>;
    if (!data.length) {
        return (
            <Box sx={{ textAlign: 'center', py: 4, px: 2 }}>
                <LayersOutlinedIcon sx={{ fontSize: 40, color: 'var(--mui-palette-text-muted)' }} />
                <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-700)', mt: 1 }}>No versions yet</Typography>
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.5 }}>The developer&apos;s versions show here, with their files and test results.</Typography>
            </Box>
        );
    }
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {data.map((v) => (
                <VersionCard key={v.id} version={v} project={project} />
            ))}
        </Box>
    );
}
