import type { ReactNode } from 'react';
import CheckIcon from '@mui/icons-material/Check';
import UndoOutlinedIcon from '@mui/icons-material/UndoOutlined';
import { Box, IconButton } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { PAD, RecordTile, RecordTitle, twoLines } from '@/components/customer-360/kit';
import { lateText } from '@/components/customer-360/words';
import { dash, ellipsis, tnum, type } from '@/components/dashboards/kit/dash';
import { StateMark } from '@/components/pulse/kit/marks';
import type { AwayItem, HandedOver } from '@/types/employee360.types';
import { onDayText, workText } from '../words';

/** How wide the right half of a row is; on a phone, where the note stands beside it, a little less. */
const WHO = 200;
const WHO_PHONE = 180;

export interface AwayRowProps {
    item: AwayItem;
    today: string;
    /** When it was read. */
    now: string;
    /** Who does it. */
    children: ReactNode;
    /** Under them, in few words. */
    note: ReactNode;
}

/** One thing that is due while somebody is away, and who does it. On a phone who does it stands under it. */
export function AwayRow({ item, today, now, children, note }: AwayRowProps) {
    const { kind, module, id, open, type: activityType, day, late } = item;
    const { title, about } = workText(item);
    const when = late ? lateText(item, today, now) : day && onDayText({ ...item, day }, today);
    return (
        <Box component="li" sx={{ display: 'flex', flexWrap: { xs: 'wrap', sm: 'nowrap' }, alignItems: 'center', gap: '8px 12px', minHeight: 64, px: PAD, py: '7px' }}>
            <RecordTile module={kind === 'renewal' ? 'quotations' : kind === 'followup' ? 'activities' : module} type={activityType} />
            <Box sx={{ flex: '1 1 0', minWidth: 0 }}>
                <Box data-tip-cut sx={{ ...twoLines, fontSize: '0.84rem', lineHeight: 1.4 }}>
                    {open ? (
                        <RecordTitle record={{ module, id }} sx={{ fontWeight: 600 }}>
                            {title}
                        </RecordTitle>
                    ) : (
                        <Box component="span" sx={{ color: dash.ink2 }}>
                            {title}
                        </Box>
                    )}
                </Box>
                <Box sx={{ ...type.small, color: dash.ink2, overflowWrap: 'anywhere' }}>
                    {about}
                    {about && when && ' · '}
                    {when && (
                        <Box component="span" sx={{ whiteSpace: 'nowrap', ...tnum, ...(late ? { color: dash.warnText, fontWeight: 600 } : {}) }}>
                            {late && (
                                <Box component="span" sx={{ display: 'inline-block', mr: '4px' }}>
                                    <StateMark mark="attention" size={9} />
                                </Box>
                            )}
                            {when}
                        </Box>
                    )}
                </Box>
            </Box>
            <Box sx={{ flex: { xs: '1 1 100%', sm: `0 0 ${WHO}px` }, minWidth: 0, pl: { xs: '42px', sm: 0 }, display: { xs: 'flex', sm: 'block' }, alignItems: 'center', gap: '10px' }}>
                {children && <Box sx={{ flex: { xs: `0 1 ${WHO_PHONE}px`, sm: 'none' }, minWidth: 0 }}>{children}</Box>}
                <Box sx={{ ...type.small, flex: { xs: '1 1 0', sm: 'none' }, minWidth: 0, color: dash.ink2, ...(children ? { mt: { sm: '2px' }, pl: { sm: '12px' } } : {}) }}>{note}</Box>
            </Box>
        </Box>
    );
}

/** Who has a thing now, with a way to give it back. */
export function WithDeputy({ row: { deputy, done }, label, disabled, onUndo }: { row: HandedOver; label: string; disabled: boolean; onUndo: () => void }) {
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '7px', minHeight: 32, pl: '5px', fontSize: '0.8125rem' }}>
            <UserAvatar name={deputy.name} photoUrl={deputy.photoUrl} size={22} />
            <Box data-tip-cut sx={{ flex: 1, fontWeight: 500, color: dash.ink, ...ellipsis }}>
                {deputy.name}
            </Box>
            {!done && (
                <IconButton aria-label={label} data-tip="Give it back now" disabled={disabled} onClick={onUndo} sx={{ width: 28, height: 28, color: dash.ink2, '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' }, '@media (pointer: coarse)': { width: 40, height: 40 } }}>
                    <UndoOutlinedIcon sx={{ fontSize: 17 }} />
                </IconButton>
            )}
        </Box>
    );
}

/** `✓ Handed over`. */
export const Good = ({ children }: { children: ReactNode }) => (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 600, color: dash.goodText }}>
        <CheckIcon aria-hidden sx={{ fontSize: 14 }} />
        {children}
    </Box>
);
