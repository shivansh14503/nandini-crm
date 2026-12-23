'use client';

import type { SvgIconComponent } from '@mui/icons-material';
import CheckIcon from '@mui/icons-material/Check';
import ErrorOutlinedIcon from '@mui/icons-material/ErrorOutlined';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import Link from 'next/link';
import { Box } from '@mui/material';
import { relativeTime } from '@/components/settings/audit-log/auditLogUi';
import { ROUTES } from '@/config/constants';
import { useDiagnostics } from '@/hooks/queries/useSystemHealth';
import type { ServiceStatus } from '@/types/systemHealth.types';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { dash, ellipsis, hueText, tint, type } from '../../kit/dash';
import { plural } from '../../kit/numbers';
import { FailNote } from '../../kit/States';
import { useNow } from '../../records/useNow';
import { failureText } from '../../screens/ScreenGate';
import { lineListSx, lineRowSx, pressRowSx, wholeRowSx } from './lineList';
import { Wide } from './reportForm';
import { GhostRows, WidgetFrame, type WidgetFrameProps } from './WidgetFrame';

/** Every read runs all the checks: less often than the rest of the dashboard. */
const READ_AGAIN_MS = 5 * 60_000;

const STATUS: Readonly<Record<ServiceStatus, { Icon: SvgIconComponent; tone?: 'bad' | 'warn'; rank: number; say: string }>> = {
    error: { Icon: ErrorOutlinedIcon, tone: 'bad', rank: 0, say: 'Down' },
    warning: { Icon: WarningAmberIcon, tone: 'warn', rank: 1, say: 'Needs a look' },
    ok: { Icon: CheckIcon, rank: 2, say: 'Working' },
};

interface Check {
    key: string;
    label: string;
    status: ServiceStatus;
    text: string;
    tip?: string;
}

/** What the CRM runs on: what is down or needs a look first, in its colour; what works in grey. A press opens the page that says more. */
export function SystemHealth({ title }: { title: string }) {
    useDisplayFormats();
    const now = useNow().getTime();
    const { data, error, refetch } = useDiagnostics(true, READ_AGAIN_MS);
    const frame: Omit<WidgetFrameProps, 'children'> = { title, href: ROUTES.ADMIN_SYSTEM_HEALTH };
    if (!data) return <WidgetFrame {...frame}>{error ? <FailNote onRetry={() => void refetch()}>{failureText(error, 'Couldn’t run the checks.')}</FailNote> : <GhostRows rows={7} height={44} />}</WidgetFrame>;
    const checks = data.services.map(({ key, label, status, summary, detail }): Check => ({ key, label, status, text: summary, tip: detail && detail !== summary ? `${summary}\n${detail}` : undefined })).sort((a, b) => STATUS[a.status].rank - STATUS[b.status].rank);
    const problems = checks.filter(({ status }) => status !== 'ok');
    const worst = problems[0] && STATUS[problems[0].status].tone;
    // Settings that hold something back, mostly behind one of the services above: one row for all of them.
    const settings = data.readiness.filter(({ status }) => status === 'warning');
    if (settings.length) checks.splice(problems.length, 0, { key: 'settings', label: 'Settings', status: 'warning', text: `${fmtCount(settings.length)} to check`, tip: ['Settings to check', ...settings.map(({ label }) => label)].join('\n') });
    return (
        <WidgetFrame
            {...frame}
            tip={`Checked ${relativeTime(data.checkedAt, now).toLowerCase()}`}
            figure={
                worst ? (
                    <Box component="span" sx={{ color: hueText(worst), fontWeight: 600 }}>
                        {plural(problems.length, 'problem')}
                    </Box>
                ) : (
                    'All working'
                )
            }
            flush
        >
            <Wide>
                <Box component="ul" aria-label={title} sx={lineListSx}>
                    {checks.map(({ key, label, status, text, tip }) => {
                        const { Icon, tone, say } = STATUS[status];
                        return (
                            <Box component="li" key={key} data-tip={tip} sx={{ ...lineRowSx, ...pressRowSx, minHeight: 44, py: '6px' }}>
                                <Box component="span" role="img" aria-label={say} sx={{ width: 24, height: 24, borderRadius: '8px', display: 'grid', placeItems: 'center', flexShrink: 0, ...(tone ? { color: hueText(tone), backgroundColor: tint(dash[tone], 13) } : { color: dash.muted }) }}>
                                    <Icon sx={{ fontSize: 16 }} />
                                </Box>
                                <Box component={Link} href={ROUTES.ADMIN_SYSTEM_HEALTH} sx={{ color: 'inherit', textDecoration: 'none', flex: 1, ...ellipsis, ...wholeRowSx, fontWeight: tone ? 600 : 400, ...(tone ? {} : { color: dash.ink2 }) }}>
                                    {label}
                                </Box>
                                <Box component="span" sx={{ ...type.small, ...ellipsis, maxWidth: '55%', ...(tone ? { color: hueText(tone), fontWeight: 600 } : {}) }}>
                                    {text}
                                </Box>
                            </Box>
                        );
                    })}
                </Box>
            </Wide>
        </WidgetFrame>
    );
}
