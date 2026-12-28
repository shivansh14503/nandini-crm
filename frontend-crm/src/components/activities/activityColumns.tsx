'use client';

import React, { useMemo } from 'react';
import { Box, Tooltip, Typography } from '@mui/material';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import SyncOutlinedIcon from '@mui/icons-material/SyncOutlined';
import { RecordLink } from '../common/RecordLink';
import { type DataTableColumn } from '../common/DataTable';
import { ROUTES } from '@/config/constants';
import { findCrmUser } from '@/services/masterData.store';
import { useActivityResponseLabel } from '@/hooks/queries/useFormConfigs';
import { useNow } from '@/hooks/useNow';
import type { Activity, ActivityCalendarState } from '@/types/activity.types';
import { isFollowUpActivity, isVideoProvider, NOTE_TYPE, PLANNED_STATUS, VIDEO_PROVIDER_LABELS } from '@/types/activity.types';
import { ActivityStatusPill, ActivityTypeChip, ActivityTypeIcon, FollowUpChip } from './ActivityBadges';
import { attendeeLabel } from './RhfAttendeesField';
import { formatActivityWhen, formatBusinessInstant, formatDayLabel, isActivityOverdue, useBusinessClock } from './activityTime';
import { relatedModuleLabel, relatedRecordHref } from './activityLinks';
import { JoinMeetingActions } from './VideoMeeting';
import { useNewTabLinkFields } from '@/components/common/LinkedRecordField';

/**
 * The Calendar column's cell (P2-3c): the activity's copy in its owner's calendar, as one icon and a word. Null
 * `calendar` (not synced, or a type that never goes to calendars) → "-".
 */
function calendarCell(calendar: ActivityCalendarState | null | undefined): { icon: React.ReactNode; label: string; title: string } | null {
    if (!calendar) return null;
    const iconSx = { fontSize: 16, flexShrink: 0 } as const;
    if (calendar.state === 'error') {
        return { icon: <ErrorOutlineIcon sx={{ ...iconSx, color: 'var(--mui-palette-error-main)' }} />, label: 'Error', title: "The calendar refused the last change: open the activity to retry." };
    }
    if (calendar.state === 'removed_remote' || calendar.state === 'cancelled' || calendar.state === 'unsupported') {
        const label = calendar.state === 'unsupported' ? 'Not updated' : 'Not in calendar';
        return { icon: <EventBusyOutlinedIcon sx={{ ...iconSx, color: 'var(--mui-palette-text-muted)' }} />, label, title: label };
    }
    if (calendar.pending || calendar.state === 'pending') {
        return { icon: <SyncOutlinedIcon sx={{ ...iconSx, color: 'var(--mui-palette-text-secondary)' }} />, label: 'Sending', title: 'A change is being sent to the calendar.' };
    }
    if (calendar.invites === 'withhold' && calendar.invitesWaiting) {
        return {
            icon: <LockOutlinedIcon sx={{ ...iconSx, color: 'var(--crm-text-blue-600)' }} />,
            label: 'Private copy',
            title: 'In the calendar without its guests: they are invited when the owner presses Send invitations.',
        };
    }
    if (calendar.heldCount > 0) {
        // An invited copy with guests someone else added since (D41): the others are invited, these wait.
        const guests = `${calendar.heldCount} guest${calendar.heldCount === 1 ? '' : 's'}`;
        return {
            icon: <LockOutlinedIcon sx={{ ...iconSx, color: 'var(--crm-text-blue-600)' }} />,
            label: 'Guests waiting',
            title: `In the calendar; ${guests} added by someone else ${calendar.heldCount === 1 ? "isn't" : "aren't"} invited until the owner presses Send invitations.`,
        };
    }
    return { icon: <EventAvailableOutlinedIcon sx={{ ...iconSx, color: 'var(--mui-palette-success-main)' }} />, label: 'Synced', title: 'In the owner\'s calendar.' };
}

/** The Calendar column's word for an activity's calendar copy (`Synced`, `Error` …), '' when it has none (CSV export). */
export function activityCalendarLabel(calendar: ActivityCalendarState | null | undefined): string {
    return calendarCell(calendar)?.label ?? '';
}

const userName = (username: string | undefined) => (username ? findCrmUser(username)?.name || username : '');

/** When an activity is, in red once it is overdue. A cell tells the time itself, so that it changes on a page left open. */
function StartCell({ activity, timeZone }: { activity: Activity; timeZone: string }) {
    const now = useNow();
    return (
        <Typography
            sx={{
                ...plainCellSx,
                whiteSpace: 'nowrap',
                ...(isActivityOverdue(activity, now) && { color: 'var(--mui-palette-error-main)', fontWeight: 600 }),
            }}
        >
            {formatActivityWhen(activity, timeZone, now) || '-'}
        </Typography>
    );
}

function StatusCell({ activity }: { activity: Activity }) {
    const now = useNow();
    return <ActivityStatusPill status={activity.status} overdue={isActivityOverdue(activity, now)} />;
}

const plainCellSx = { fontSize: '0.78rem', color: 'var(--crm-slate-600)' } as const;
const linkCellSx = { display: 'block', fontSize: '0.8rem', fontWeight: 600, maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;
const textCellSx = { fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-slate-700)', maxWidth: 240 } as const;

/**
 * The Activity table's columns (built-in ones; form-field columns are added by the table). Shared by the list page and
 * the related-records table in other records' drawers. Times show in the business timezone. End, All Day, Reminder,
 * Location, Video meeting and Attendees are hidden at first; they carry their `fieldKey` so the table doesn't add a raw copy of
 * them (an ISO `…Z` End) from the form fields. `serverFiltered`: the Filter dialog runs on the server (the list
 * engine), so the Calendar column, whose word the browser works out from the sync state, isn't offered as a filter.
 */
export function useActivityColumns(
    openRecord: (record: Activity) => void,
    { serverFiltered = false }: { serverFiltered?: boolean } = {}
): DataTableColumn<Activity>[] {
    const { timeZone } = useBusinessClock();
    const responseLabel = useActivityResponseLabel();
    // Linked-record fields whose Form Builder switch opens the record in a new tab (CRM-380).
    const newTab = useNewTabLinkFields('activities');

    return useMemo(() => {
        const tzOf = (a: Activity) => a.timeZone || timeZone;
        return [
            {
                id: 'followupType',
                fieldKey: 'followupType',
                label: 'FOLLOWUP TYPE',
                sortable: true,
                minWidth: 130,
                render: (a) => <ActivityTypeChip type={a.followupType} />,
            },
            {
                id: 'subject',
                fieldKey: 'subject',
                locked: true,
                label: 'SUBJECT',
                sortable: true,
                minWidth: 220,
                render: (a) => (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                        <ActivityTypeIcon type={a.followupType} sx={{ flexShrink: 0 }} />
                        <RecordLink
                            href={ROUTES.ACTIVITY_DETAIL(a.id)}
                            onOpen={() => openRecord(a)}
                            sx={{
                                fontSize: '0.8rem',
                                fontWeight: 700,
                                maxWidth: 280,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                ...(a.status === 'Cancelled' && { textDecoration: 'line-through', color: 'var(--mui-palette-text-muted)' }),
                            }}
                        >
                            {a.subject || '-'}
                        </RecordLink>
                        {isFollowUpActivity(a) && <FollowUpChip relatedModule={a.relatedModule} relatedCode={a.relatedCode} compact />}
                    </Box>
                ),
            },
            {
                id: 'startAt',
                fieldKey: 'startAt',
                label: 'START',
                sortable: true,
                minWidth: 200,
                render: (a) =>
                    a.followupType === NOTE_TYPE ? (
                        <Typography sx={{ ...plainCellSx, color: 'var(--mui-palette-text-muted)' }}>-</Typography>
                    ) : (
                        <StartCell activity={a} timeZone={tzOf(a)} />
                    ),
            },
            {
                id: 'status',
                fieldKey: 'status',
                label: 'STATUS',
                sortable: true,
                minWidth: 120,
                render: (a) => (a.followupType === NOTE_TYPE ? <Typography sx={plainCellSx}>Note</Typography> : <StatusCell activity={a} />),
            },
            {
                id: 'relatedTo',
                fieldKey: 'relatedTo',
                label: 'RELATED TO',
                sortable: true,
                minWidth: 200,
                render: (a) => {
                    const href = relatedRecordHref(a.relatedModule, a.relatedId);
                    if (!a.relatedTo) return <Typography sx={plainCellSx}>-</Typography>;
                    const label = `${relatedModuleLabel(a.relatedModule)}${a.relatedModule ? ': ' : ''}${a.relatedTo}`;
                    // A plain click keeps opening this activity's drawer (Ctrl / middle / right click open the record), unless the
                    // field's Form Builder switch opens the record in a new tab on any click (CRM-380).
                    return href ? (
                        <RecordLink href={href} newTab={newTab.has('relatedTo')} sx={linkCellSx}>
                            {label}
                        </RecordLink>
                    ) : (
                        <Typography noWrap sx={textCellSx}>
                            {label}
                        </Typography>
                    );
                },
            },
            {
                id: 'organizationName',
                fieldKey: 'organizationName',
                label: 'ORGANIZATION NAME',
                sortable: true,
                minWidth: 180,
                render: (a) =>
                    a.organizationId && a.organizationName ? (
                        <RecordLink href={ROUTES.ORGANIZATION_DETAIL(a.organizationId)} newTab={newTab.has('organizationName')} sx={linkCellSx}>
                            {a.organizationName}
                        </RecordLink>
                    ) : (
                        <Typography noWrap sx={textCellSx}>
                            {a.organizationName || '-'}
                        </Typography>
                    ),
            },
            {
                id: 'contact',
                fieldKey: 'contact',
                label: 'CONTACT',
                sortable: true,
                minWidth: 160,
                defaultHidden: true,
                render: (a) =>
                    a.contactId && a.contact ? (
                        <RecordLink href={ROUTES.CONTACT_DETAIL(a.contactId)} newTab={newTab.has('contact')} sx={linkCellSx}>
                            {a.contact}
                        </RecordLink>
                    ) : (
                        <Typography noWrap sx={textCellSx}>
                            {a.contact || '-'}
                        </Typography>
                    ),
            },
            {
                id: 'assignedTo',
                fieldKey: 'assignedTo',
                label: 'ASSIGNED TO',
                sortable: true,
                minWidth: 150,
                render: (a) => <Typography sx={plainCellSx}>{userName(a.assignedTo) || '-'}</Typography>,
            },
            {
                id: 'customerResponse',
                fieldKey: 'customerResponse',
                label: 'CUSTOMER RESPONSE',
                sortable: true,
                minWidth: 170,
                render: (a) => <Typography sx={plainCellSx}>{responseLabel(a) || '-'}</Typography>,
            },
            // Hidden at first; formatted in the business timezone rather than the form field's raw value.
            {
                id: 'endAt',
                fieldKey: 'endAt',
                label: 'END',
                sortable: true,
                minWidth: 170,
                defaultHidden: true,
                render: (a) => (
                    <Typography sx={{ ...plainCellSx, whiteSpace: 'nowrap' }}>
                        {a.allDay ? formatDayLabel(a.endDay || a.startDay, { withYear: true }) || '-' : formatBusinessInstant(a.endAt, tzOf(a)) || '-'}
                    </Typography>
                ),
            },
            {
                id: 'allDay',
                fieldKey: 'allDay',
                label: 'ALL DAY',
                sortable: true,
                minWidth: 90,
                defaultHidden: true,
                render: (a) => <Typography sx={plainCellSx}>{a.allDay ? 'Yes' : 'No'}</Typography>,
            },
            {
                id: 'reminder',
                fieldKey: 'reminder',
                label: 'REMINDER',
                sortable: true,
                minWidth: 150,
                defaultHidden: true,
                render: (a) => <Typography sx={plainCellSx}>{a.reminder || '-'}</Typography>,
            },
            {
                id: 'location',
                fieldKey: 'location',
                label: 'LOCATION',
                sortable: true,
                minWidth: 180,
                defaultHidden: true,
                render: (a) => (
                    <Typography noWrap sx={{ ...plainCellSx, maxWidth: 240 }}>
                        {a.location || '-'}
                    </Typography>
                ),
            },
            {
                // Video meeting (P3-1): the provider, with Join + copy once the link is ready.
                id: 'videoMeeting',
                fieldKey: 'videoMeeting',
                label: 'VIDEO MEETING',
                sortable: false,
                minWidth: 200,
                defaultHidden: true,
                render: (a) =>
                    isVideoProvider(a.videoMeeting) ? (
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                            <Typography noWrap sx={plainCellSx}>
                                {VIDEO_PROVIDER_LABELS[a.videoMeeting]}
                            </Typography>
                            {a.conferenceJoinUrl && a.status === PLANNED_STATUS && <JoinMeetingActions url={a.conferenceJoinUrl} provider={a.videoMeeting} compact />}
                        </Box>
                    ) : (
                        <Typography sx={plainCellSx}>-</Typography>
                    ),
            },
            {
                id: 'attendees',
                fieldKey: 'attendees',
                label: 'ATTENDEES',
                sortable: true,
                minWidth: 200,
                defaultHidden: true,
                render: (a) => (
                    <Typography noWrap sx={{ ...plainCellSx, maxWidth: 260 }} title={a.attendees.map(attendeeLabel).join(', ')}>
                        {a.attendees.length > 0 ? a.attendees.map(attendeeLabel).join(', ') : '-'}
                    </Typography>
                ),
            },
            {
                // Its copy in the owner's calendar (P2-3c). Not sortable: the state lives on the sync link, not the activity.
                id: 'calendar',
                label: 'CALENDAR',
                sortable: false,
                // Worked out in the browser: the server list can't filter by it, so its list leaves it out of the dialog.
                filter: serverFiltered ? false : { kind: 'text', placeholder: 'e.g. Sending, Error...', getValue: (a) => activityCalendarLabel(a.calendar) },
                minWidth: 130,
                defaultHidden: true,
                render: (a) => {
                    const cell = calendarCell(a.calendar);
                    if (!cell) return <Typography sx={plainCellSx}>-</Typography>;
                    return (
                        <Tooltip title={cell.title}>
                            <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, minWidth: 0 }}>
                                {cell.icon}
                                <Typography noWrap sx={plainCellSx}>
                                    {cell.label}
                                </Typography>
                            </Box>
                        </Tooltip>
                    );
                },
            },
            {
                id: 'createdAt',
                label: 'DATE CREATED',
                sortable: true,
                minWidth: 170,
                render: (a) => <Typography sx={{ ...plainCellSx, whiteSpace: 'nowrap' }}>{formatBusinessInstant(a.createdAt, tzOf(a)) || '-'}</Typography>,
            },
            {
                id: 'createdBy',
                label: 'CREATED BY',
                sortable: true,
                minWidth: 140,
                defaultHidden: true,
                render: (a) => <Typography sx={plainCellSx}>{userName(a.createdBy) || '-'}</Typography>,
            },
        ] satisfies DataTableColumn<Activity>[];
    }, [timeZone, openRecord, responseLabel, serverFiltered, newTab]);
}
