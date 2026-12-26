'use client';

import type { ReactNode } from 'react';
import AddIcon from '@mui/icons-material/Add';
import CallOutlinedIcon from '@mui/icons-material/CallOutlined';
import MailOutlinedIcon from '@mui/icons-material/MailOutlined';
import { Box } from '@mui/material';
import { userInitials } from '@/components/common/UserAvatar';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, tnum, type } from '@/components/dashboards/kit/dash';
import { daysApart } from '@/components/dashboards/kit/numbers';
import { useShowAll } from '@/components/dashboards/kit/useShowAll';
import { WarnChip } from '@/components/pulse/kit/marks';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import { RowButton } from '@/components/pulse/kit/RowButton';
import { momentText } from '@/components/pulse/kit/time';
import { ROUTES } from '@/config/constants';
import type { Contact360 } from '@/types/customer360.types';
import { telHref } from '@/utils/contactLinks';
import { fmtCount } from '@/utils/formats';
import type { WriteEmail } from './EmailDesk';
import { Aside, listEndSx, listSx, Nothing, PAD, RecordTitle } from './kit';
import { sinceText } from './words';

const FIRST = 5;
/** The main contact not talked with for this long asks for attention. */
const QUIET_DAYS = 30;
const iconButtonSx = { width: 32, minHeight: 32, px: 0, '@media (pointer: coarse)': { width: 40, minHeight: 40, px: 0 } } as const;

/** When we last talked with somebody, and who did. */
function LastTalk({ talk, main, today }: Pick<Contact360, 'talk' | 'main'> & { today: string }) {
    if (!talk) return <Box sx={{ ...type.small, color: dash.ink2 }}>No talk yet</Box>;
    const quiet = main && daysApart(talk.day, today) >= QUIET_DAYS;
    const text = sinceText(talk.day, today);
    return (
        <Box data-tip={momentText(talk.at, today)} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', minWidth: 0, ...tnum }}>
            {quiet ? <WarnChip>{text}</WarnChip> : <Box sx={{ fontSize: '0.8125rem', lineHeight: 1.5, color: dash.ink }}>{text}</Box>}
            <Box sx={{ ...type.small, color: dash.ink2, textAlign: 'right' }}>{talk.person?.name}</Box>
        </Box>
    );
}

function Person({ person, today, onEmail }: { person: Contact360; today: string; onEmail: WriteEmail }) {
    const { id, name, designation, main, left, phone, canEmail, talk } = person;
    const call = telHref(phone);
    return (
        <Box component="li" sx={{ display: 'flex', alignItems: 'center', gap: '12px', minHeight: 55, px: PAD, py: '8px' }}>
            <Box aria-hidden sx={{ width: 30, height: 30, borderRadius: '50%', display: 'grid', placeItems: 'center', flexShrink: 0, fontSize: '0.69rem', fontWeight: 700, color: dash.ink2, backgroundColor: dash.soft }}>
                {userInitials(name)}
            </Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '1px 8px', fontSize: '0.84rem', lineHeight: 1.4 }}>
                    <RecordTitle record={{ module: 'contacts', id }} sx={{ fontWeight: 600 }}>
                        {name}
                    </RecordTitle>
                    {main && <Tag>Main</Tag>}
                </Box>
                <Box sx={{ ...type.small, color: dash.ink2, overflowWrap: 'anywhere' }}>{designation}</Box>
            </Box>
            {left ? (
                <Box sx={{ ...type.small, color: dash.ink2, whiteSpace: 'nowrap' }}>Left the job</Box>
            ) : (
                <>
                    <LastTalk talk={talk} main={main} today={today} />
                    {(call || canEmail) && (
                        <Box sx={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                            {call && (
                                <RowButton href={call} label={`Call ${name}`} tip={`Call ${phone}`} sx={iconButtonSx}>
                                    <CallOutlinedIcon sx={{ fontSize: 16 }} />
                                </RowButton>
                            )}
                            {canEmail && (
                                <RowButton onClick={() => onEmail({ module: 'contacts', id })} label={`Email ${name}`} tip="Write an email" sx={iconButtonSx}>
                                    <MailOutlinedIcon sx={{ fontSize: 16 }} />
                                </RowButton>
                            )}
                        </Box>
                    )}
                </>
            )}
        </Box>
    );
}

const Tag = ({ children }: { children: ReactNode }) => (
    <Box component="span" sx={{ px: '6px', borderRadius: '5px', fontSize: '0.69rem', fontWeight: 700, lineHeight: 1.6, color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' }}>
        {children}
    </Box>
);

export interface PeopleCardProps {
    organizationId: string;
    people: readonly Contact360[];
    today: string;
    canAdd: boolean;
    onEmail: WriteEmail;
}

/** The people at the customer, and when each was last talked with, by whom. */
export function PeopleCard({ organizationId, people, today, canAdd, onEmail }: PeopleCardProps) {
    const [all, showAll] = useShowAll(FIRST);
    const shown = all || people.length <= FIRST + 1 ? people : people.slice(0, FIRST);
    return (
        <PulseCard title="People" aside={people.length > 0 && <Aside>Last talk</Aside>}>
            {people.length === 0 && <Nothing>No contact was added yet.</Nothing>}
            <Box component="ul" sx={listSx}>
                {shown.map((person) => (
                    <Person key={person.id} person={person} today={today} onEmail={onEmail} />
                ))}
            </Box>
            {people.length > shown.length && (
                <Box sx={listEndSx}>
                    <MoreButton onClick={showAll}>Show all {fmtCount(people.length)}</MoreButton>
                </Box>
            )}
            {canAdd && (
                <Box sx={{ px: PAD, py: '10px', borderTop: `1px solid ${dash.line}` }}>
                    <RowButton Icon={AddIcon} href={`${ROUTES.CONTACT_NEW}?organizationId=${encodeURIComponent(organizationId)}`} label="Add a contact to this organization">
                        Add contact
                    </RowButton>
                </Box>
            )}
        </PulseCard>
    );
}
