'use client';

import React, { useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import RocketLaunchOutlinedIcon from '@mui/icons-material/RocketLaunchOutlined';
import PauseCircleOutlinedIcon from '@mui/icons-material/PauseCircleOutlined';
import PlayCircleOutlinedIcon from '@mui/icons-material/PlayCircleOutlined';
import CancelOutlinedIcon from '@mui/icons-material/CancelOutlined';
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined';
import ReplayOutlinedIcon from '@mui/icons-material/ReplayOutlined';

import { useAuth } from '@/context/AuthContext';
import { usePermissions } from '@/hooks/usePermissions';
import { useDevProjectAction, useDevProjectVersions } from '@/hooks/queries/useDevelopmentProjects';
import { developmentProjectService } from '@/services/developmentProject.service';
import {
    DEV_PROJECT_BEFORE_DEVELOPMENT,
    DEV_PROJECT_CLOSE_FROM,
    DEV_PROJECT_ENDED_STATUSES,
    DEV_PROJECT_TESTING_STATUSES,
    devProjectWaitingOn,
    type DevelopmentProject,
} from '@/types/developmentProject.types';
import { fmtDayOrRaw } from '@/utils/formats';
import { ClampedText } from '@/components/common/ClampedText';
import { DevProjectStatusPill } from './devProjectBadges';
import type { DevProjectNotify } from './DevProjectActionDialogs';
import { destructiveButtonSx, outlinedButtonSx, primaryButtonSx } from './devProjectUi';
import { lazyOnOpen } from '@/components/common/lazyOnOpen';

// The dialogs behind the buttons (file upload, long text and their form fields) are fetched when one is first opened,
// not with the drawer or the project's page: see lazyOnOpen. One file, so the first opens all five.
const loadDialogs = () => import('./DevProjectActionDialogs');
const SendVersionDialog = lazyOnOpen(() => loadDialogs().then((m) => m.SendVersionDialog));
const TestVersionDialog = lazyOnOpen(() => loadDialogs().then((m) => m.TestVersionDialog));
const DeployDialog = lazyOnOpen(() => loadDialogs().then((m) => m.DeployDialog));
const ReasonDialog = lazyOnOpen(() => loadDialogs().then((m) => m.ReasonDialog));
const CloseProjectDialog = lazyOnOpen(() => loadDialogs().then((m) => m.CloseProjectDialog));

type OpenDialog = 'send' | 'test' | 'deploy' | 'hold' | 'cancel' | 'close' | 'reopen' | null;

/** What the signed-in user may do on the project now (rights from Admin › Roles; the API checks the same). */
export function useDevProjectActions(project: DevelopmentProject) {
    const { can, canRecord, isAdmin } = usePermissions();
    const { user } = useAuth();
    const versions = useDevProjectVersions(project.id);
    const visible = canRecord('development-projects', 'view', project);
    const develops = visible && can('development-projects', 'develop');
    const tests = visible && can('development-projects', 'test');
    const ended = DEV_PROJECT_ENDED_STATUSES.includes(project.status);
    const onHold = project.status === 'On Hold';
    const active = !ended && !onHold;
    const waiting = versions.data?.find((v) => v.result === 'Waiting');
    // Close and Reopen: the project's creator or an admin (owner's answer Q16).
    const closer = visible && (isAdmin || (Boolean(user?.username) && project.createdBy.toLowerCase() === user!.username.toLowerCase()));
    return {
        waiting,
        /** Versions newest first: the first passed one gives the Final TCP. */
        passed: versions.data?.find((v) => v.result === 'Passed'),
        canClose: closer && project.status === DEV_PROJECT_CLOSE_FROM && versions.isSuccess,
        canReopen: closer && project.status === 'Project Closed',
        canStart: develops && DEV_PROJECT_BEFORE_DEVELOPMENT.includes(project.status),
        canSend: develops && active,
        canTest: tests && active && Boolean(waiting) && DEV_PROJECT_TESTING_STATUSES.includes(project.status),
        canDeploy: tests && project.status === 'Ready for Deployment',
        canHold: tests && active,
        canResume: tests && onHold,
        canCancel: tests && !ended,
    };
}

/**
 * The project's work header: status, who it waits on, the hold / cancel / reopen reason or deployment, and the buttons
 * the user's rights allow (Start development, Send version, Test version, Mark deployed, Put on hold / Resume, Cancel;
 * Close project and Reopen for the creator or an admin).
 */
export function DevProjectWorkBar({ project, onNotify }: { project: DevelopmentProject; onNotify: DevProjectNotify }) {
    const [dialog, setDialog] = useState<OpenDialog>(null);
    const actions = useDevProjectActions(project);
    const start = useDevProjectAction(project.id, () => developmentProjectService.startDevelopment(project.id));
    const resume = useDevProjectAction(project.id, () => developmentProjectService.resume(project.id));
    const waitingOn = devProjectWaitingOn(project.status);
    const close = () => setDialog(null);

    const run = async (mutation: typeof start, success: string, failure: string) => {
        try {
            await mutation.mutateAsync(undefined);
            onNotify(success);
        } catch (err) {
            onNotify(err instanceof Error && err.message ? err.message : failure, 'error');
        }
    };

    const anyAction =
        actions.canStart || actions.canSend || actions.canTest || actions.canDeploy || actions.canHold || actions.canResume || actions.canCancel || actions.canClose || actions.canReopen;
    const reason = project.statusReason
        ? { title: project.status === 'Cancelled' ? 'Why it was cancelled' : 'Why it is on hold', text: project.statusReason }
        : project.status === 'Rework In Progress' && project.reopenReason
          ? { title: 'Why it was reopened', text: project.reopenReason }
          : null;

    return (
        <Box
            sx={{
                display: 'flex',
                flexDirection: 'column',
                gap: 1.25,
                p: 1.75,
                borderRadius: '10px',
                border: '1px solid var(--mui-palette-border-main)',
                backgroundColor: 'var(--mui-palette-background-paper)',
                minWidth: 0,
            }}
        >
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, minWidth: 0 }}>
                <DevProjectStatusPill status={project.status} />
                {waitingOn && (
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)' }}>
                        Waiting on {waitingOn === 'Developer' ? 'the developer' : 'Support'}
                    </Typography>
                )}
                {project.status === 'Deployed' && project.deployedOn && (
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>Deployed on {fmtDayOrRaw(project.deployedOn)}</Typography>
                )}
                {project.status === 'Project Closed' && project.closureDate && (
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>Closed on {fmtDayOrRaw(project.closureDate)}</Typography>
                )}
            </Box>
            {reason && (
                <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        {reason.title}
                    </Typography>
                    <ClampedText sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>{reason.text}</ClampedText>
                </Box>
            )}
            {anyAction && (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                    {actions.canTest && (
                        <Button variant="contained" startIcon={<FactCheckOutlinedIcon sx={{ fontSize: 18 }} />} onClick={() => setDialog('test')} sx={primaryButtonSx}>
                            Test version {actions.waiting?.versionNumber}
                        </Button>
                    )}
                    {actions.canStart && (
                        <Button
                            variant="contained"
                            startIcon={<PlayArrowRoundedIcon sx={{ fontSize: 18 }} />}
                            disabled={start.isPending}
                            onClick={() => run(start, 'Development started.', 'Development could not be started.')}
                            sx={primaryButtonSx}
                        >
                            Start development
                        </Button>
                    )}
                    {actions.canSend && (
                        <Button
                            variant={actions.canStart || actions.canTest ? 'outlined' : 'contained'}
                            startIcon={<UploadFileOutlinedIcon sx={{ fontSize: 18 }} />}
                            onClick={() => setDialog('send')}
                            sx={actions.canStart || actions.canTest ? outlinedButtonSx : primaryButtonSx}
                        >
                            Send version
                        </Button>
                    )}
                    {actions.canDeploy && (
                        <Button variant="contained" startIcon={<RocketLaunchOutlinedIcon sx={{ fontSize: 18 }} />} onClick={() => setDialog('deploy')} sx={primaryButtonSx}>
                            Mark deployed
                        </Button>
                    )}
                    {actions.canClose && (
                        <Button variant="contained" startIcon={<TaskAltOutlinedIcon sx={{ fontSize: 18 }} />} onClick={() => setDialog('close')} sx={primaryButtonSx}>
                            Close project
                        </Button>
                    )}
                    {actions.canReopen && (
                        <Button variant="outlined" startIcon={<ReplayOutlinedIcon sx={{ fontSize: 18 }} />} onClick={() => setDialog('reopen')} sx={outlinedButtonSx}>
                            Reopen
                        </Button>
                    )}
                    {actions.canResume && (
                        <Button
                            variant="contained"
                            startIcon={<PlayCircleOutlinedIcon sx={{ fontSize: 18 }} />}
                            disabled={resume.isPending}
                            onClick={() => run(resume, 'Project resumed.', 'The project could not be resumed.')}
                            sx={primaryButtonSx}
                        >
                            Resume
                        </Button>
                    )}
                    {actions.canHold && (
                        <Button variant="outlined" startIcon={<PauseCircleOutlinedIcon sx={{ fontSize: 18 }} />} onClick={() => setDialog('hold')} sx={outlinedButtonSx}>
                            Put on hold
                        </Button>
                    )}
                    {actions.canCancel && (
                        <Button variant="outlined" startIcon={<CancelOutlinedIcon sx={{ fontSize: 18 }} />} onClick={() => setDialog('cancel')} sx={destructiveButtonSx}>
                            Cancel project
                        </Button>
                    )}
                </Box>
            )}

            {dialog === 'send' && <SendVersionDialog project={project} open onClose={close} onNotify={onNotify} />}
            {dialog === 'test' && actions.waiting && <TestVersionDialog project={project} version={actions.waiting} open onClose={close} onNotify={onNotify} />}
            {dialog === 'deploy' && <DeployDialog project={project} open onClose={close} onNotify={onNotify} />}
            {(dialog === 'hold' || dialog === 'cancel' || dialog === 'reopen') && <ReasonDialog project={project} kind={dialog} open onClose={close} onNotify={onNotify} />}
            {dialog === 'close' && <CloseProjectDialog project={project} passedVersion={actions.passed} open onClose={close} onNotify={onNotify} />}
        </Box>
    );
}
