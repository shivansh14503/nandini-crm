'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, IconButton, Tooltip, Typography } from '@mui/material';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import ReplyRoundedIcon from '@mui/icons-material/ReplyRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import SendRoundedIcon from '@mui/icons-material/SendRounded';

import { ClampedText } from '@/components/common/ClampedText';
import { FormFieldsSkeleton } from '@/components/common/skeletons';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { useAuth } from '@/context/AuthContext';
import { useDevProjectAction, useDevProjectComments } from '@/hooks/queries/useDevelopmentProjects';
import { usePermissions } from '@/hooks/usePermissions';
import { findCrmUser } from '@/services/masterData.store';
import { developmentProjectService } from '@/services/developmentProject.service';
import { DEV_PROJECT_ENDED_STATUSES, type DevelopmentProject, type DevelopmentProjectComment } from '@/types/developmentProject.types';
import { fmtInstant } from '@/utils/formats';
import { outlinedButtonSx, primaryButtonSx } from './devProjectUi';
import type { DevProjectNotify } from './DevProjectActionDialogs';

const userName = (username: string) => (username ? findCrmUser(username)?.name || username : '');

function QuestionChip({ answered }: { answered: boolean }) {
    const hue = answered ? 'emerald' : 'amber';
    return (
        <Box
            component="span"
            sx={{
                px: 0.8,
                py: 0.1,
                borderRadius: '10px',
                fontSize: '0.68rem',
                fontWeight: 700,
                whiteSpace: 'nowrap',
                backgroundColor: `var(--crm-${hue}-50)`,
                color: `var(--crm-${hue}-700)`,
                border: `1px solid var(--crm-${hue}-200)`,
            }}
        >
            {answered ? 'Answered' : 'Question'}
        </Box>
    );
}

function Message({ comment, replyTo, canReply, onReply }: { comment: DevelopmentProjectComment; replyTo?: DevelopmentProjectComment; canReply: boolean; onReply: () => void }) {
    return (
        <Box
            sx={{
                p: 1.5,
                borderRadius: '10px',
                border: `1px solid ${comment.isQuestion && !comment.answeredAt ? 'var(--crm-amber-200)' : 'var(--mui-palette-border-main)'}`,
                backgroundColor: 'var(--mui-palette-background-paper)',
                display: 'flex',
                flexDirection: 'column',
                gap: 0.75,
                minWidth: 0,
            }}
        >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{userName(comment.createdBy)}</Typography>
                <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-muted)' }}>{fmtInstant(comment.createdAt)}</Typography>
                {comment.isQuestion && <QuestionChip answered={Boolean(comment.answeredAt)} />}
                <Box sx={{ flex: 1 }} />
                {canReply && (
                    <Tooltip title="Reply">
                        <IconButton size="small" aria-label="Reply" onClick={onReply} sx={{ width: 32, height: 32, color: 'var(--mui-palette-text-secondary)', '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' } }}>
                            <ReplyRoundedIcon sx={{ fontSize: 18 }} />
                        </IconButton>
                    </Tooltip>
                )}
            </Box>
            {replyTo && (
                <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', borderLeft: '3px solid var(--mui-palette-border-strong)', pl: 1, overflowWrap: 'anywhere' }}>
                    Reply to {userName(replyTo.createdBy)}: {replyTo.body.length > 120 ? `${replyTo.body.slice(0, 120)}…` : replyTo.body}
                </Typography>
            )}
            <ClampedText sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>{comment.body}</ClampedText>
        </Box>
    );
}

/**
 * The Discussion tab: questions and answers between the developer and Support, oldest first. A question stays open
 * until someone else replies to it; a developer's question before development starts moves the project to
 * Requirement Verification.
 */
export function DevProjectDiscussionPanel({ project, onNotify }: { project: DevelopmentProject; onNotify: DevProjectNotify }) {
    const { user } = useAuth();
    const { canRecord } = usePermissions();
    const { data, isPending, isError } = useDevProjectComments(project.id);
    const [body, setBody] = useState('');
    const [isQuestion, setIsQuestion] = useState(false);
    const [replyTo, setReplyTo] = useState<DevelopmentProjectComment | null>(null);
    const [error, setError] = useState<string | null>(null);
    const send = useDevProjectAction(project.id, () =>
        developmentProjectService.addComment(project.id, { body: body.trim(), isQuestion: !replyTo && isQuestion, replyToId: replyTo?.id })
    );
    const writable = canRecord('development-projects', 'view', project) && !DEV_PROJECT_ENDED_STATUSES.includes(project.status);
    const byId = new Map((data ?? []).map((c) => [c.id, c]));
    const openQuestions = (data ?? []).filter((c) => c.isQuestion && !c.answeredAt).length;

    const submit = async () => {
        if (!body.trim()) return;
        setError(null);
        try {
            await send.mutateAsync(undefined);
            setBody('');
            setIsQuestion(false);
            setReplyTo(null);
            onNotify(replyTo ? 'Reply posted.' : isQuestion ? 'Question posted.' : 'Message posted.');
        } catch (err) {
            setError(err instanceof Error && err.message ? err.message : 'The message could not be posted.');
        }
    };

    if (isPending) return <FormFieldsSkeleton fields={3} columns={1} />;
    if (isError) return <Typography sx={{ fontSize: '0.85rem', color: 'var(--mui-palette-error-main)' }}>The discussion could not be loaded.</Typography>;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            {openQuestions > 0 && (
                <Alert severity="warning" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    {openQuestions === 1 ? '1 question waits for an answer.' : `${openQuestions} questions wait for an answer.`} Reply to a question to answer it.
                </Alert>
            )}
            {data.length === 0 ? (
                <Box sx={{ textAlign: 'center', py: 3, px: 2 }}>
                    <ForumOutlinedIcon sx={{ fontSize: 40, color: 'var(--mui-palette-text-muted)' }} />
                    <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-700)', mt: 1 }}>No messages yet</Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.5 }}>
                        The developer asks about the requirement here, and Support answers.
                    </Typography>
                </Box>
            ) : (
                data.map((c) => (
                    <Message
                        key={c.id}
                        comment={c}
                        replyTo={c.replyToId ? byId.get(c.replyToId) : undefined}
                        canReply={writable}
                        onReply={() => {
                            setReplyTo(c);
                            setIsQuestion(false);
                        }}
                    />
                ))
            )}

            {writable && (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, pt: 1, borderTop: '1px solid var(--mui-palette-border-light)' }}>
                    {replyTo && (
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                            <Typography sx={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--crm-text-blue-700)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                Replying to {userName(replyTo.createdBy)}
                            </Typography>
                            <Tooltip title="Cancel reply">
                                <IconButton size="small" aria-label="Cancel reply" onClick={() => setReplyTo(null)} sx={{ width: 32, height: 32 }}>
                                    <CloseRoundedIcon sx={{ fontSize: 18 }} />
                                </IconButton>
                            </Tooltip>
                        </Box>
                    )}
                    <LongTextInput label="Message" inputLabel={replyTo ? 'Reply' : 'Message'} value={body} onChange={setBody} placeholder={replyTo ? 'Write your answer...' : 'Ask or tell the team something...'} />
                    {error && (
                        <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                            {error}
                        </Alert>
                    )}
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
                        {!replyTo ? (
                            <FormControlLabel
                                sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: '0.82rem' } }}
                                control={<Checkbox size="small" checked={isQuestion} onChange={(e) => setIsQuestion(e.target.checked)} />}
                                label="This is a question (needs an answer)"
                            />
                        ) : (
                            <Button onClick={() => setReplyTo(null)} sx={outlinedButtonSx}>
                                Cancel reply
                            </Button>
                        )}
                        <Button variant="contained" startIcon={<SendRoundedIcon sx={{ fontSize: 16 }} />} disabled={!body.trim() || send.isPending} onClick={submit} sx={primaryButtonSx}>
                            {send.isPending ? 'Posting...' : replyTo ? 'Post reply' : 'Post'}
                        </Button>
                    </Box>
                </Box>
            )}
            {!writable && user && DEV_PROJECT_ENDED_STATUSES.includes(project.status) && (
                <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-muted)' }}>The project has ended, so no new messages can be posted.</Typography>
            )}
        </Box>
    );
}
