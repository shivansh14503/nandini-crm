'use client';

import { useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import type { SvgIconComponent } from '@mui/icons-material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CallOutlinedIcon from '@mui/icons-material/CallOutlined';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import MailOutlinedIcon from '@mui/icons-material/MailOutlined';
import { Box, Button, type ButtonProps } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { dash, focusRing, HOVER, stillSx, surface, type } from '@/components/dashboards/kit/dash';
import { SignChip } from '@/components/dashboards/kit/SignChip';
import { monthName } from '@/components/dashboards/kit/numbers';
import { secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import type { Employee360Dto } from '@/types/employee360.types';
import { mailtoHref, telHref } from '@/utils/contactLinks';
import { fmtShortDay } from '@/utils/formats';
import { awayText } from '../words';

const SetGoalsDialog = dynamic(() => import('@/components/dashboards/saved/SetGoalsDialog').then((m) => m.SetGoalsDialog), { ssr: false });

const buttonSx = { ...secondaryButtonSx, height: 36, flex: { xs: '1 1 auto', sm: '0 0 auto' }, borderColor: 'var(--mui-palette-border-main)', whiteSpace: 'nowrap', '@media (pointer: coarse)': { height: 40 } } as const;

type HeadButtonProps = { Icon: SvgIconComponent; label?: string; tip?: string; children: ReactNode } & ({ href: string } | { onClick: ButtonProps['onClick'] });

/** `href`: another page, or a number or an address to write to. */
const HeadButton = ({ Icon, label, tip, children, ...does }: HeadButtonProps) => (
    <Button {...('href' in does ? { component: does.href.startsWith('/') ? Link : 'a', href: does.href } : does)} variant="outlined" startIcon={<Icon sx={{ fontSize: 16 }} />} aria-label={label} data-tip={tip} sx={buttonSx}>
        {children}
    </Button>
);

/** Whether they are at work, and the next days they aren't. */
function Presence({ person: { onLeave, away }, day }: Pick<Employee360Dto, 'person' | 'day'>) {
    const now = away !== null && away.from <= day;
    if (onLeave) return <SignChip tone="warn">On leave</SignChip>;
    if (now) return <SignChip tone="warn">Away until {fmtShortDay(away.to)}</SignChip>;
    return (
        <>
            <SignChip tone="good">At work</SignChip>
            {away && <SignChip tone="quiet">Away {awayText(away)}</SignChip>}
        </>
    );
}

const Dot = () => (
    <Box component="span" aria-hidden sx={{ mx: '7px', color: dash.muted }}>
        ·
    </Box>
);

export interface PersonHeaderProps {
    data: Employee360Dto;
    /** The viewer has a list of employees to go back to. */
    hasList: boolean;
    /** One line at the top of the page: what was done. */
    onSaid: (message: string) => void;
}

/** Who they are, and how to reach them; on somebody's own page a way to set the days they are away. */
export function PersonHeader({ data: { person, self, day, can }, hasList, onSaid }: PersonHeaderProps) {
    const [settingGoals, setSettingGoals] = useState(false);
    const { username, name, photoUrl, role, jobTitle, department, phone, email, reportsTo, since } = person;
    const [call, mail] = [telHref(phone), mailtoHref(email)];
    const facts: { key: string; text: ReactNode }[] = [
        { key: 'job', text: jobTitle ?? role },
        ...(department ? [{ key: 'department', text: department }] : []),
        ...(reportsTo
            ? [
                  {
                      key: 'boss',
                      text: (
                          <>
                              Reports to{' '}
                              {reportsTo.open ? (
                                  <Box component={Link} href={ROUTES.EMPLOYEE(reportsTo.username)} sx={{ fontWeight: 600, color: 'var(--crm-text-blue-700)', textDecoration: 'none', borderRadius: '4px', transition: `color ${HOVER}`, '&:hover': { color: 'var(--crm-text-blue-600)', textDecoration: 'underline' }, ...focusRing, ...stillSx }}>
                                      {reportsTo.name}
                                  </Box>
                              ) : (
                                  <Box component="span" sx={{ fontWeight: 600, color: dash.ink }}>
                                      {reportsTo.name}
                                  </Box>
                              )}
                          </>
                      ),
                  },
              ]
            : []),
        { key: 'since', text: `In the CRM since ${monthName(since)} ${since.slice(0, 4)}` },
    ];
    return (
        <Box component="header" sx={{ ...surface, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '14px', px: { xs: '14px', md: '18px' }, py: '14px' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '14px', flex: '1 1 380px', minWidth: 0 }}>
                <UserAvatar name={name} photoUrl={photoUrl} size={56} />
                <Box sx={{ minWidth: 0 }}>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 10px' }}>
                        <Box component="h1" sx={{ m: 0, ...type.title, fontSize: { xs: '1.125rem', md: '1.375rem' }, fontWeight: 700, lineHeight: 1.3, overflowWrap: 'anywhere' }}>
                            {name}
                        </Box>
                        <Presence person={person} day={day} />
                    </Box>
                    <Box sx={{ mt: '3px', ...type.label, lineHeight: 1.5 }}>
                        {facts.map(({ key, text }, i) => (
                            <span key={key}>
                                {i > 0 && <Dot />}
                                {text}
                            </span>
                        ))}
                    </Box>
                </Box>
            </Box>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '8px', width: { xs: '100%', sm: 'auto' } }}>
                {self ? (
                    <HeadButton Icon={EventBusyOutlinedIcon} href={ROUTES.PROFILE_NOTIFICATIONS} tip={'Set the days you are out of office\nOpens My Profile'}>
                        Set days away
                    </HeadButton>
                ) : (
                    <>
                        {hasList && (
                            <HeadButton Icon={ArrowBackIcon} href={ROUTES.EMPLOYEES}>
                                Back to List
                            </HeadButton>
                        )}
                        {call && (
                            <HeadButton Icon={CallOutlinedIcon} href={call} label={`Call ${name}`} tip={phone ?? undefined}>
                                Call
                            </HeadButton>
                        )}
                        {mail && (
                            <HeadButton Icon={MailOutlinedIcon} href={mail} label={`Email ${name}`} tip={email ?? undefined}>
                                Email
                            </HeadButton>
                        )}
                        {can.setGoals && (
                            <HeadButton Icon={FlagOutlinedIcon} onClick={() => setSettingGoals(true)} tip={'Monthly goals\nWon value, new leads, activities done'}>
                                Set goals
                            </HeadButton>
                        )}
                    </>
                )}
            </Box>
            {settingGoals && <SetGoalsDialog person={username} say={onSaid} onClose={() => setSettingGoals(false)} />}
        </Box>
    );
}
