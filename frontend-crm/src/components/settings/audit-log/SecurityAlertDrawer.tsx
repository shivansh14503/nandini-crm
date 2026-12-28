'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Alert, Box, Button, Drawer, IconButton, Skeleton, Typography } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import ManageSearchRoundedIcon from '@mui/icons-material/ManageSearchRounded';
import { ClampedText } from '@/components/common/ClampedText';
import type { FilterCondition } from '@/components/common/TableFilter';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { errorMessage, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { personHref } from '@/components/pulse/tabs';
import { usePulseMe } from '@/hooks/queries/usePulse';
import { useAcknowledgeAlert, useResolveAlert, useSecurityAlert } from '@/hooks/queries/useSecurityAlerts';
import { ADMIN_GRANT_VIA_LABELS, securityAlertRuleLabel, type AdminGrantVia, type SecurityAlertDetail } from '@/types/securityAlert.types';
import { businessWallClock, fmtCount, fmtInstant } from '@/utils/formats';
import { displayUser } from './auditLogUi';
import { AlertStatusPill, SeverityPill } from './SecurityAlertsPanel';

type Notify = (message: string, severity?: 'success' | 'error') => void;

/** The business-calendar day of an instant, as the log's Date filter reads it. */
const dayOf = (iso: string) => (businessWallClock(iso) ?? iso).slice(0, 10);

/** The user an alert is about: from its details, else from its subject (`asha`, or `ravi:leads` for an export). */
function alertUser(alert: SecurityAlertDetail): string | null {
    if (alert.details.username) return alert.details.username;
    if (alert.rule === 'admin_granted') return alert.details.actor ?? null;
    if (alert.rule === 'mass_deletes') return alert.subjectKey || null;
    if (alert.rule === 'large_export') return alert.subjectKey.split(':')[0] || null;
    return null;
}

/**
 * The Audit Log filter that lists what the alert counted: its action, IP address or user, over the days of its window.
 * null when the alert has nothing to filter by.
 */
export function matchingConditions(alert: SecurityAlertDetail): Record<string, FilterCondition> | null {
    const time: FilterCondition = { op: 'between', value: dayOf(alert.windowStart), value2: dayOf(alert.windowEnd) };
    const user = alertUser(alert);
    const byUser: Record<string, FilterCondition> = user && user !== 'system' ? { user: { op: 'in', values: [user] } } : {};
    switch (alert.rule) {
        case 'failed_sign_ins': {
            const ip = alert.details.ip ?? alert.subjectKey;
            return { action: { op: 'in', values: ['LOGIN_FAILED'] }, ...(ip ? { ip: { op: 'contains', value: ip } } : {}), time };
        }
        case 'mass_deletes':
            return { action: { op: 'in', values: ['DELETE'] }, ...byUser, time };
        case 'large_export':
            return { action: { op: 'in', values: ['EXPORT'] }, ...byUser, time };
        case 'new_device':
            return { action: { op: 'in', values: ['LOGIN'] }, ...byUser, time };
        case 'many_records':
        case 'admin_granted':
            return Object.keys(byUser).length ? { ...byUser, time } : null;
        case 'virus_found':
            return { action: { op: 'in', values: ['VIRUS_FOUND'] }, time };
        default:
            return null;
    }
}

const sectionTitleSx = {
    fontSize: '0.72rem',
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    color: 'var(--mui-palette-text-secondary)',
    mb: 1,
} as const;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <Box sx={{ px: { xs: 2, sm: 2.5 }, py: 2, borderBottom: '1px solid var(--mui-palette-border-main)' }}>
            <Typography sx={sectionTitleSx}>{title}</Typography>
            {children}
        </Box>
    );
}

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
    return (
        <Box
            sx={{
                display: 'grid',
                gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: '130px minmax(0, 1fr)' },
                columnGap: 1.5,
                rowGap: 0.25,
                py: 0.6,
                borderBottom: '1px solid var(--mui-palette-border-light)',
            }}
        >
            <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>{label}</Typography>
            <Typography component="div" sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere', minWidth: 0 }}>
                {value ?? '—'}
            </Typography>
        </Box>
    );
}

const linkButtonSx = {
    ...secondaryButtonSx,
    p: 0,
    minWidth: 0,
    minHeight: 32,
    border: 'none',
    justifyContent: 'flex-start',
    color: 'var(--crm-text-blue-700)',
    '&:hover': { backgroundColor: 'transparent', color: 'var(--crm-text-blue-600)', textDecoration: 'underline' },
} as const;

const minutes = (n: number) => `${fmtCount(n)} minute${n === 1 ? '' : 's'}`;

/** What the alert counted, by rule. */
function AlertFacts({ alert, userNames }: { alert: SecurityAlertDetail; userNames: Map<string, string> }) {
    const d = alert.details;
    const user = alertUser(alert);
    const windowText = `${fmtInstant(alert.windowStart)} – ${fmtInstant(alert.windowEnd)}`;
    return (
        <Box>
            <InfoRow label="Rule" value={securityAlertRuleLabel(alert.rule)} />
            {alert.rule === 'failed_sign_ins' && (
                <>
                    <InfoRow label="IP address" value={d.ip ?? alert.subjectKey} />
                    <InfoRow label="Failed sign-ins" value={fmtCount(alert.eventCount)} />
                    {d.usernames && d.usernames.length > 0 && <InfoRow label="Accounts tried" value={d.usernames.join(', ')} />}
                </>
            )}
            {alert.rule === 'mass_deletes' && (
                <>
                    <InfoRow label="Deleted by" value={user ? displayUser(user, userNames) : null} />
                    <InfoRow label="Records deleted" value={fmtCount(alert.eventCount)} />
                    {d.modules && d.modules.length > 0 && <InfoRow label="By module" value={d.modules.map((m) => `${m.label}: ${fmtCount(m.count)}`).join(' · ')} />}
                </>
            )}
            {alert.rule === 'large_export' && (
                <>
                    <InfoRow label="Exported by" value={user ? displayUser(user, userNames) : null} />
                    <InfoRow label="From" value={d.source === 'audit-log' ? 'Audit Log' : (d.moduleLabel ?? d.module ?? null)} />
                    <InfoRow
                        label="Rows"
                        value={`${fmtCount(d.rows ?? alert.eventCount)}${d.total !== undefined && d.total !== (d.rows ?? alert.eventCount) ? ` of ${fmtCount(d.total)}` : ''}${d.truncated ? ' (cut at the export limit)' : ''}`}
                    />
                </>
            )}
            {alert.rule === 'many_records' && (
                <>
                    <InfoRow label="Opened by" value={user ? displayUser(user, userNames) : null} />
                    <InfoRow label="Records opened" value={fmtCount(alert.eventCount)} />
                    <InfoRow label="Usual day" value={d.usual == null ? 'Not known yet' : fmtCount(d.usual)} />
                    {d.modules && d.modules.length > 0 && <InfoRow label="By module" value={d.modules.map((m) => `${m.label}: ${fmtCount(m.count)}`).join(' · ')} />}
                </>
            )}
            {alert.rule === 'new_device' && (
                <>
                    <InfoRow label="Signed in" value={user ? displayUser(user, userNames) : null} />
                    <InfoRow label="Device" value={d.device ?? null} />
                    <InfoRow label="IP address" value={d.ip ?? 'Unknown'} />
                    <InfoRow label="What to do" value="Ask them whether it was them. The CRM told them too." />
                </>
            )}
            {alert.rule === 'admin_granted' && (
                <>
                    <InfoRow label="Changed by" value={d.actor ? displayUser(d.actor, userNames) : null} />
                    {d.via && <InfoRow label="Through" value={ADMIN_GRANT_VIA_LABELS[d.via as AdminGrantVia] ?? d.via} />}
                    {d.role && <InfoRow label="Role" value={d.role} />}
                    <InfoRow label="People" value={fmtCount(d.userCount ?? d.users?.length ?? alert.eventCount)} />
                </>
            )}
            {alert.rule === 'virus_found' && (
                <>
                    <InfoRow label="Virus" value={d.signature ?? null} />
                    <InfoRow label="File" value={d.fileName ?? null} />
                    <InfoRow label="Where" value={d.whereLabel ?? null} />
                    <InfoRow label="Uploaded by" value={user && user !== 'system' ? displayUser(user, userNames) : null} />
                    <InfoRow label="What happened" value={d.stored ? 'Found in a stored file: its downloads are blocked' : 'The upload was refused: the file was not saved'} />
                </>
            )}
            {d.threshold !== undefined && (
                <InfoRow
                    label="Rule threshold"
                    value={`${fmtCount(d.threshold)}${alert.rule === 'large_export' ? ' rows' : ''}${d.windowMinutes ? ` in ${minutes(d.windowMinutes)}` : ''}${d.timesUsual ? ` in a day, and ${fmtCount(d.timesUsual)} times the usual` : ''}`}
                />
            )}
            <InfoRow label="Time window" value={windowText} />
            <InfoRow label="Raised" value={fmtInstant(alert.createdAt)} />
            {alert.rule === 'admin_granted' && d.users && d.users.length > 0 && (
                <Box component="ul" sx={{ listStyle: 'none', m: 0, mt: 1.25, p: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                    {d.users.map((u) => (
                        <Box
                            component="li"
                            key={u.username}
                            sx={{ px: 1.25, py: 0.9, borderRadius: '8px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' }}
                        >
                            <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                                {u.name || u.username}{' '}
                                <Box component="span" sx={{ fontWeight: 400, color: 'var(--mui-palette-text-secondary)' }}>
                                    ({u.username})
                                </Box>
                            </Typography>
                            <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                                {u.role}
                                {u.areas.length ? ` · ${u.areas.join(', ')}` : ''}
                            </Typography>
                        </Box>
                    ))}
                    {(d.userCount ?? 0) > d.users.length && (
                        <Typography component="li" sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                            and {fmtCount((d.userCount ?? 0) - d.users.length)} more
                        </Typography>
                    )}
                </Box>
            )}
        </Box>
    );
}

export interface SecurityAlertDrawerProps {
    id: number | null;
    userNames: Map<string, string>;
    onClose: () => void;
    /** Opens one audit entry the alert counted. */
    onOpenEntry: (auditId: string) => void;
    /** "Show matching entries": applies this filter to the Audit Log. */
    onShowMatching: (conditions: Record<string, FilterCondition>) => void;
    notify: Notify;
}

/** One security alert: what it counted, the entries behind it, and Acknowledge / Resolve (with an optional note). */
export function SecurityAlertDrawer({ id, userNames, onClose, onOpenEntry, onShowMatching, notify }: SecurityAlertDrawerProps) {
    const query = useSecurityAlert(id);
    const acknowledge = useAcknowledgeAlert();
    const resolve = useResolveAlert();
    const [resolving, setResolving] = useState(false);
    const [note, setNote] = useState('');
    const [openFor, setOpenFor] = useState<number | null>(id);
    // Another alert (or none): drop the half-written resolution.
    if (openFor !== id) {
        setOpenFor(id);
        setResolving(false);
        setNote('');
    }

    const alert = query.data && query.data.id === id ? query.data : undefined;
    const pending = acknowledge.isPending || resolve.isPending;
    const matching = alert ? matchingConditions(alert) : null;
    const samples = alert?.details.sampleAuditIds ?? [];
    const user = alert ? alertUser(alert) : null;
    const pulse = usePulseMe();

    // 409 ALERT_STATE_CHANGED (resolved by someone else) says so; the alert is reloaded either way.
    const failed = (err: unknown, fallback: string) => notify(errorMessage(err, fallback), 'error');

    const onAcknowledge = async () => {
        if (!alert) return;
        try {
            await acknowledge.mutateAsync(alert.id);
            notify('Alert acknowledged.');
        } catch (err) {
            failed(err, 'Could not acknowledge the alert.');
        }
    };
    const onResolve = async () => {
        if (!alert) return;
        try {
            await resolve.mutateAsync({ id: alert.id, note: note.trim() || undefined });
            setResolving(false);
            setNote('');
            notify('Alert resolved.');
        } catch (err) {
            failed(err, 'Could not resolve the alert.');
        }
    };

    return (
        <Drawer
            anchor="right"
            open={id !== null}
            onClose={pending ? undefined : onClose}
            slotProps={{ paper: { sx: { width: { xs: '100%', sm: 560 }, backgroundColor: 'var(--mui-palette-background-paper)', backgroundImage: 'none', display: 'flex', flexDirection: 'column' } } }}
        >
            {/* Header */}
            <Box
                sx={{
                    px: { xs: 2, sm: 2.5 },
                    py: 1.75,
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 1.5,
                    borderBottom: '1px solid var(--mui-palette-border-main)',
                    backgroundColor: 'var(--mui-palette-background-subtle)',
                    flexShrink: 0,
                }}
            >
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    {alert ? (
                        <>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.5 }}>
                                <SeverityPill severity={alert.severity} />
                                <AlertStatusPill status={alert.status} />
                                <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                                    {fmtInstant(alert.createdAt)} · Alert #{alert.id}
                                </Typography>
                            </Box>
                            <Typography component="h2" sx={{ fontSize: '1rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                                {alert.title}
                            </Typography>
                        </>
                    ) : (
                        <>
                            <Skeleton width={160} height={22} />
                            <Skeleton width="80%" height={26} />
                        </>
                    )}
                </Box>
                <IconButton
                    size="small"
                    onClick={onClose}
                    disabled={pending}
                    aria-label="Close"
                    sx={{
                        width: 36,
                        height: 36,
                        color: 'var(--mui-palette-text-secondary)',
                        '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
                    }}
                >
                    <CloseRoundedIcon fontSize="small" />
                </IconButton>
            </Box>

            <Box sx={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
                {query.isError && (
                    <Alert severity="error" sx={{ m: 2 }}>
                        {errorMessage(query.error, 'Could not load this alert.')}
                    </Alert>
                )}
                {query.isLoading && (
                    <Box sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {[0, 1, 2, 3, 4].map((i) => (
                            <Skeleton key={i} height={28} />
                        ))}
                    </Box>
                )}
                {alert && (
                    <>
                        <Section title="What happened">
                            <AlertFacts alert={alert} userNames={userNames} />
                            {alert.rule === 'many_records' && user && pulse.data?.enabled && pulse.data.sees === 'everyone' && (
                                <Button component={Link} href={personHref(user, { days: alert.details.day ? { from: alert.details.day, to: alert.details.day } : null })} target="_blank" variant="outlined" size="small" sx={{ ...secondaryButtonSx, minHeight: 36, mt: 1.25 }}>
                                    Open their day in Pulse
                                </Button>
                            )}
                        </Section>

                        <Section title="Audit entries">
                            {matching && (
                                <Button
                                    variant="outlined"
                                    size="small"
                                    startIcon={<ManageSearchRoundedIcon />}
                                    sx={{ ...secondaryButtonSx, minHeight: 36, mb: samples.length ? 1.25 : 0 }}
                                    onClick={() => onShowMatching(matching)}
                                >
                                    Show matching entries
                                </Button>
                            )}
                            {samples.length > 0 ? (
                                <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.25 }}>
                                    {samples.map((auditId) => (
                                        <Button key={auditId} size="small" onClick={() => onOpenEntry(auditId)} sx={linkButtonSx}>
                                            Entry #{auditId}
                                        </Button>
                                    ))}
                                </Box>
                            ) : (
                                !matching && (
                                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                                        No audit entries are linked to this alert.
                                    </Typography>
                                )
                            )}
                            {alert.rule === 'failed_sign_ins' && (
                                <Typography sx={{ mt: 1, fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.45 }}>
                                    Sign-ins with a username that doesn&apos;t exist are counted but not written to the audit log, and the name typed is never kept.
                                </Typography>
                            )}
                        </Section>

                        {alert.status !== 'open' && (
                            <Section title="Follow-up">
                                {alert.acknowledgedBy && (
                                    <InfoRow label="Acknowledged" value={`${displayUser(alert.acknowledgedBy, userNames)}, ${fmtInstant(alert.acknowledgedAt)}`} />
                                )}
                                {alert.resolvedBy && <InfoRow label="Resolved" value={`${displayUser(alert.resolvedBy, userNames)}, ${fmtInstant(alert.resolvedAt)}`} />}
                                {alert.note && (
                                    <Box sx={{ pt: 1 }}>
                                        <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', mb: 0.25 }}>Note</Typography>
                                        <ClampedText sx={{ fontSize: '0.82rem', color: 'var(--crm-slate-900)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{alert.note}</ClampedText>
                                    </Box>
                                )}
                            </Section>
                        )}

                        {resolving && alert.status !== 'resolved' && (
                            <Section title="Resolve">
                                <LongTextInput
                                    label="Note (optional)"
                                    value={note}
                                    onChange={setNote}
                                    disabled={pending}
                                    placeholder="What you found and what was done, e.g. a known user who forgot their password."
                                    autoFocus
                                />
                            </Section>
                        )}
                    </>
                )}
            </Box>

            {/* Actions */}
            {alert && alert.status !== 'resolved' && (
                <Box
                    sx={{
                        px: { xs: 2, sm: 2.5 },
                        py: 1.5,
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'flex-end',
                        gap: 1,
                        borderTop: '1px solid var(--mui-palette-border-main)',
                        backgroundColor: 'var(--mui-palette-background-paper)',
                        flexShrink: 0,
                    }}
                >
                    {resolving ? (
                        <>
                            <Button variant="outlined" disabled={pending} onClick={() => setResolving(false)} sx={{ ...secondaryButtonSx, minHeight: 40, flex: { xs: 1, sm: 'none' } }}>
                                Cancel
                            </Button>
                            <Button variant="contained" disabled={pending} onClick={() => void onResolve()} sx={{ ...primaryButtonSx, minHeight: 40, flex: { xs: 1, sm: 'none' } }}>
                                {resolve.isPending ? 'Resolving…' : 'Resolve alert'}
                            </Button>
                        </>
                    ) : (
                        <>
                            {alert.status === 'open' && (
                                <Button variant="outlined" disabled={pending} onClick={() => void onAcknowledge()} sx={{ ...secondaryButtonSx, minHeight: 40, flex: { xs: 1, sm: 'none' } }}>
                                    {acknowledge.isPending ? 'Acknowledging…' : 'Acknowledge'}
                                </Button>
                            )}
                            <Button variant="contained" disabled={pending} onClick={() => setResolving(true)} sx={{ ...primaryButtonSx, minHeight: 40, flex: { xs: 1, sm: 'none' } }}>
                                Resolve…
                            </Button>
                        </>
                    )}
                </Box>
            )}
        </Drawer>
    );
}
