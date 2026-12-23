'use client';

import LoginIcon from '@mui/icons-material/Login';
import { Box } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { relativeTime } from '@/components/settings/audit-log/auditLogUi';
import { groupByPerson } from '@/components/settings/sessions/sessionPeople';
import { ROUTES } from '@/config/constants';
import { DASHBOARD_REFRESH_MS } from '@/hooks/queries/dashboardKeys';
import { useAdminSessions } from '@/hooks/queries/useSessionsAdmin';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { ellipsis, type } from '../../kit/dash';
import { plural } from '../../kit/numbers';
import { EmptyNote, FailNote } from '../../kit/States';
import { useNow } from '../../records/useNow';
import { failureText } from '../../screens/ScreenGate';
import { lineListSx, lineRowSx } from './lineList';
import { MoreLink } from './MoreRows';
import { Wide } from './reportForm';
import { GhostRows, WidgetFrame, type WidgetFrameProps } from './WidgetFrame';

const LIMIT = 6;

/** Who has a live session, the one who did something last first. Signing someone out is done on the Sessions page. */
export function SignedInNow({ title }: { title: string }) {
    useDisplayFormats();
    const now = useNow().getTime();
    const { data, error, refetch } = useAdminSessions(DASHBOARD_REFRESH_MS);
    const frame: Omit<WidgetFrameProps, 'children'> = { title, href: ROUTES.ADMIN_SESSIONS };
    if (!data) return <WidgetFrame {...frame}>{error ? <FailNote onRetry={() => void refetch()}>{failureText(error, 'Couldn’t read who is signed in.')}</FailNote> : <GhostRows rows={LIMIT} height={56} />}</WidgetFrame>;
    const people = groupByPerson(data.sessions);
    // The server lists the latest sessions only: past those there are more.
    const orMore = data.more ? '+' : '';
    const shown = people.length <= LIMIT + 1 ? people : people.slice(0, LIMIT);
    return (
        <WidgetFrame {...frame} tip={data.available ? `${plural(data.sessions.length, 'session')}${orMore && ' or more'}` : undefined} figure={people.length > 0 && `${fmtCount(people.length)}${orMore}`} flush>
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
        </WidgetFrame>
    );
}
