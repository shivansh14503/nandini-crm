'use client';

import HistoryIcon from '@mui/icons-material/History';
import { Box } from '@mui/material';
import { RecordLink } from '@/components/common/RecordLink';
import { ModuleIconTile, SEARCH_CATEGORY_META } from '@/components/search/searchCategories';
import { relativeTime } from '@/components/settings/audit-log/auditLogUi';
import { useRecentlyOpened } from '@/hooks/queries/useDashboards';
import { useDisplayFormats } from '@/utils/formats';
import { dash, ellipsis, type } from '../../kit/dash';
import { EmptyNote, FailNote } from '../../kit/States';
import { useNow } from '../../records/useNow';
import { failureText } from '../../screens/ScreenGate';
import { lineListSx, lineRowSx, pressRowSx, wholeRowSx } from './lineList';
import { Wide } from './reportForm';
import { useOpenRecord } from './useOpenRecord';
import { GhostRows, WidgetFrame } from './WidgetFrame';

/** The records the viewer opened last, across modules: a press opens one again. */
export function RecentlyOpened({ title }: { title: string }) {
    useDisplayFormats();
    const now = useNow().getTime();
    const open = useOpenRecord();
    const { data, error, refetch } = useRecentlyOpened();
    if (!data) return <WidgetFrame title={title}>{error ? <FailNote onRetry={() => void refetch()}>{failureText(error, 'Couldn’t read these records.')}</FailNote> : <GhostRows rows={6} height={56} />}</WidgetFrame>;
    return (
        <WidgetFrame title={title} flush>
            {data.length === 0 ? (
                <EmptyNote Icon={HistoryIcon} title="Records you open show here" />
            ) : (
                <Wide>
                    <Box component="ul" aria-label={title} sx={lineListSx}>
                        {data.map(({ module, recordId, title: name, subtitle, meta, href, openedAt }) => (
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
        </WidgetFrame>
    );
}
