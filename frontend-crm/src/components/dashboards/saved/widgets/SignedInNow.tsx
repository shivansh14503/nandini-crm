'use client';

import LoginIcon from '@mui/icons-material/Login';
import { Box } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { relativeTime } from '@/components/settings/audit-log/auditLogUi';
import { groupByPerson } from '@/components/settings/sessions/sessionPeople';
import { ROUTES } from '@/config/constants';
import { DASHBOARD_REFRESH_MS } from '@/hooks/queries/dashboardKeys';
import { useAdminSessions } from '@/hooks/queries/useSessionsAdmin';
import { fmtCount } from '@/utils/formats';
import { Card, type CardProps } from '../../kit/Card';
import { ellipsis, type } from '../../kit/dash';
import { failureText } from '../../kit/failureText';
import { plural } from '../../kit/numbers';
import { EmptyNote, FailNote, GhostRows } from '../../kit/States';
import { useNow } from '../../records/useNow';
import type { BuiltInProps } from '../builtins';
import { lineListSx, lineRowSx } from './lineList';
import { MoreLink } from './MoreRows';
import { Wide } from './reportForm';

const LIMIT = 6;

/** Who has a live session, the one who did something last first. Signing someone out is done on the Sessions page. */
export function SignedInNow({ name: title }: BuiltInProps) {
    const now = useNow().getTime();
    const { data, error, refetch } = useAdminSessions(DASHBOARD_REFRESH_MS);
    const frame: Omit<CardProps, 'children'> = { title, href: ROUTES.ADMIN_SESSIONS };
    if (!data) return <Card {...frame}>{error ? <FailNote onRetry={() => void refetch()}>{failureText(error, 'Couldn’t read who is signed in.')}</FailNote> : <GhostRows rows={LIMIT} height={56} />}</Card>;
    const people = groupByPerson(data.sessions);
    // The server lists the latest sessions only: past those there are more.
    const orMore = data.more ? '+' : '';
    const shown = people.length <= LIMIT + 1 ? people : people.slice(0, LIMIT);
    return (
        <Card
            {...frame}
            figure={
                people.length > 0 && (
                    <span data-tip={`${plural(data.sessions.length, 'session')}${orMore && ' or more'}`}>
                        {fmtCount(people.length)}
                        {orMore}
                    </span>
                )
            }
            flush
        >
            {!people.length ? (
                <EmptyNote Icon={LoginIcon} title={data.available ? 'Nobody is signed in' : 'Sessions can’t be read right now'} />
            ) : (
                <Wide>
                    <Box component="ul" aria-label={title} sx={lineListSx}>
                        {shown.map(({ userId, name, role, photoUrl, sessions, lastActive }) => (
                            <Box component="li" key={userId} sx={lineRowSx}>
                                <UserAvatar name={name} photoUrl={photoUrl} size={32} />
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <Box sx={{ ...type.body, fontWeight: 500, ...ellipsis }}>{name}</Box>
                                    {role && <Box sx={{ ...type.small, ...ellipsis }}>{role}</Box>}
                                </Box>
                                <Box sx={{ ...type.small, display: 'grid', justifyItems: 'end', flexShrink: 0 }}>
                                    {lastActive && <span>{relativeTime(lastActive, now)}</span>}
                                    {sessions.length > 1 && <span>{plural(sessions.length, 'session')}</span>}
                                </Box>
                            </Box>
                        ))}
                    </Box>
                </Wide>
            )}
            {people.length > shown.length && (
                <MoreLink href={ROUTES.ADMIN_SESSIONS} sx={{ mx: { xs: '6px', md: '10px' } }}>
                    See all {fmtCount(people.length)}
                    {orMore}
                </MoreLink>
            )}
        </Card>
    );
}
