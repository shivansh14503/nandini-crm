'use client';

import HistoryIcon from '@mui/icons-material/History';
import { Box } from '@mui/material';
import { RecordLink } from '@/components/common/RecordLink';
import { ModuleIconTile, SEARCH_CATEGORY_META } from '@/components/search/searchCategories';
import { relativeTime } from '@/components/settings/audit-log/auditLogUi';
import { useRecentlyOpened } from '@/hooks/queries/useDashboards';
import { useDisplayFormats } from '@/utils/formats';
import { Card } from '../../kit/Card';
import { dash, ellipsis, type } from '../../kit/dash';
import { failureText } from '../../kit/failureText';
import { EmptyNote, FailNote, GhostRows } from '../../kit/States';
import { useNow } from '../../records/useNow';
import type { BuiltInProps } from '../builtins';
import { limitOf } from '../dashlet/settings';
import { lineListSx, lineRowSx, pressRowSx, wholeRowSx } from './lineList';
import { MoreRows, useRowLimit } from './MoreRows';
import { Wide } from './reportForm';
import { useOpenRecord } from './useOpenRecord';

/** The records the viewer opened last, across modules: a press opens one again. */
export function RecentlyOpened({ widget, name: title }: BuiltInProps) {
    useDisplayFormats();
    const now = useNow().getTime();
    const open = useOpenRecord();
    const { data, error, refetch } = useRecentlyOpened();
    const [shown, more] = useRowLimit(data ?? [], limitOf(widget));
    if (!data) return <Card title={title}>{error ? <FailNote onRetry={() => void refetch()}>{failureText(error, 'Couldn’t read these records.')}</FailNote> : <GhostRows rows={6} height={56} />}</Card>;
    return (
        <Card title={title} flush>
            {data.length === 0 ? (
                <EmptyNote Icon={HistoryIcon} title="Records you open show here" />
            ) : (
                <Wide>
                    <Box component="ul" aria-label={title} sx={lineListSx}>
                        {shown.map(({ module, recordId, title: name, subtitle, meta, href, openedAt }) => (
                            <Box component="li" key={`${module}:${recordId}`} onClick={() => open(module, recordId)} sx={{ ...lineRowSx, ...pressRowSx, cursor: 'pointer' }}>
                                <Box component="span" role="img" aria-label={SEARCH_CATEGORY_META[module].singular} data-tip={SEARCH_CATEGORY_META[module].singular} sx={{ position: 'relative', zIndex: 1, display: 'inline-flex' }}>
                                    <ModuleIconTile category={module} size={32} />
                                </Box>
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <RecordLink href={href} onOpen={() => open(module, recordId)} sx={{ display: 'block', ...ellipsis, ...wholeRowSx, '&:hover': { color: dash.ink, textDecoration: 'none' } }}>
                                        {name}
                                    </RecordLink>
                                    {subtitle && <Box sx={{ ...type.small, ...ellipsis }}>{subtitle}</Box>}
                                </Box>
                                <Box sx={{ ...type.small, display: 'grid', justifyItems: 'end', flexShrink: 0, maxWidth: '40%' }}>
                                    {meta && (
                                        <Box component="span" sx={{ ...ellipsis, maxWidth: '100%', color: dash.ink2 }}>
                                            {meta}
                                        </Box>
                                    )}
                                    <Box component="span" sx={{ whiteSpace: 'nowrap' }}>
                                        {relativeTime(openedAt, now)}
                                    </Box>
                                </Box>
                            </Box>
                        ))}
                    </Box>
                </Wide>
            )}
            <MoreRows {...more} sx={{ mx: { xs: '6px', md: '10px' } }} />
        </Card>
    );
}
