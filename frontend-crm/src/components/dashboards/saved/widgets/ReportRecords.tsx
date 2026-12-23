'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Box, Button, Drawer, IconButton, useMediaQuery, useTheme } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import SearchOffIcon from '@mui/icons-material/SearchOff';
import { RecordLink } from '@/components/common/RecordLink';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import type { ReportModule } from '@/types/report.types';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { MoreButton } from '../../kit/Card';
import { dash, ellipsis, HOVER, tint, type } from '../../kit/dash';
import { Figure } from '../../kit/Figure';
import { FilterChip } from '../../kit/FilterChip';
import { plural } from '../../kit/numbers';
import { EmptyNote, FailNote, Ghost } from '../../kit/States';
import { dateColumn } from './recordsTable';
import { linesOf, type RecordLine } from './reportCells';
import { ReportFigure, type ReportAsk } from './reportForm';
import { exactText } from './reportPoints';
import { useOpenRecord } from './useOpenRecord';
import { useRecordsTable, useReportRecords, type ReportListInput } from './useReportRecords';

export interface ReportRecordsProps extends ReportListInput {
    /** The dashlet's name. */
    title: string;
    /** The report's own page, where there is one. */
    href?: string;
    ask: ReportAsk;
    today: string;
    onClose: () => void;
}

const PAD = { xs: '16px', md: '20px' } as const;

/**
 * The records behind a mark of a report dashlet: exactly the ones it counts, a page at a time. The groups that were pressed
 * show as chips that can be taken off again. A drawer at the side, a sheet from the bottom on phones, as for the marks of
 * the other panels.
 */
export function ReportRecords({ title, href, ask, today, onClose, ...input }: ReportRecordsProps) {
    useDisplayFormats();
    const phone = useMediaQuery(useTheme().breakpoints.down('sm'));
    const [marks, setMarks] = useState(ask.marks);
    const { table, failed, retry } = useRecordsTable(input);
    const { data, isError, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = useReportRecords(
        input.module,
        table ?? null,
        marks.map(({ mark }) => mark),
    );
    const first = data?.pages[0];
    const dated = input.reached.period?.field;
    const lines = data?.pages.flatMap((page) => linesOf(page, input.module, today, dated && dateColumn(dated, page.columns))) ?? [];
    const worth = marks.length === ask.marks.length ? ask.worth : undefined;
    const broken = failed || isError;

    return (
        <Drawer
            open
            anchor={phone ? 'bottom' : 'right'}
            onClose={onClose}
            // Under the record drawers and dialogs its rows open.
            sx={{ zIndex: 1290 }}
            slotProps={{
                paper: {
                    role: 'dialog',
                    'aria-label': title,
                    sx: { backgroundColor: dash.card, display: 'flex', flexDirection: 'column', ...(phone ? { height: '92dvh', borderRadius: '18px 18px 0 0' } : { width: 'min(620px, 100vw)' }) },
                },
            }}
        >
            <Box sx={{ px: PAD, pt: '16px', pb: '12px', borderBottom: `1px solid ${dash.line}` }}>
                <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Box sx={{ ...type.label, color: dash.muted, overflowWrap: 'anywhere' }}>{title}</Box>
                        <Box aria-live="polite" sx={{ display: 'flex', alignItems: 'baseline', gap: '10px', minHeight: 36 }}>
                            {first ? (
                                <>
                                    <Box component="span" sx={type.value}>
                                        {fmtCount(first.total)}
                                    </Box>
                                    {worth && (
                                        <Box component="span" data-tip={`${exactText(worth.value, worth.plotted)}\n${worth.plotted.label}`}>
                                            <ReportFigure {...worth} sx={{ ...type.title, color: dash.ink2 }} />
                                        </Box>
                                    )}
                                </>
                            ) : (
                                table !== null && <Ghost sx={{ width: 90, height: 26, mt: '6px' }} />
                            )}
                        </Box>
                    </Box>
                    <IconButton onClick={onClose} aria-label="Close" sx={{ width: 40, height: 40, mt: '-4px', mr: '-8px', color: dash.muted, '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' } }}>
                        <CloseIcon sx={{ fontSize: 20 }} />
                    </IconButton>
                </Box>
                {marks.length > 0 && (
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px', mt: '6px' }}>
                        {marks.map((one) => (
                            <FilterChip key={one.mark.fieldKey} label={one.label} onClear={() => setMarks(marks.filter((other) => other !== one))} />
                        ))}
                    </Box>
                )}
            </Box>
            <Box sx={{ flex: 1, overflowY: 'auto', overscrollBehavior: 'contain', py: '4px', display: 'flex', flexDirection: 'column' }}>
                {broken && (
                    <Box sx={{ px: '16px', py: '12px' }}>
                        <FailNote onRetry={() => (failed ? retry() : void refetch())}>{lines.length ? 'Couldn’t refresh this list.' : 'Couldn’t read these records.'}</FailNote>
                    </Box>
                )}
                {table === null ? (
                    <EmptyNote Icon={ListAltOutlinedIcon} title={href ? 'These records are listed in the report' : 'These records can’t be listed with so many conditions inside each other'}>
                        {href && (
                            <Button component={Link} href={href} variant="contained" sx={{ ...primaryButtonSx, minHeight: 36 }}>
                                Open report
                            </Button>
                        )}
                    </EmptyNote>
                ) : first ? (
                    lines.length > 0 ? (
                        <>
                            <Lines label={title} lines={lines} module={input.module} />
                            {hasNextPage && (
                                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: '10px', py: '6px' }}>
                                    <MoreButton onClick={() => void fetchNextPage()}>{isFetchingNextPage ? 'Loading…' : `Show ${Math.min(first.limit, first.total - lines.length)} more`}</MoreButton>
                                    <Box sx={{ ...type.small, pr: '10px' }}>
                                        {fmtCount(lines.length)} of {plural(first.total, 'record')}
                                    </Box>
                                </Box>
                            )}
                        </>
                    ) : (
                        <EmptyNote Icon={SearchOffIcon} title="No records here any more" />
                    )
                ) : (
                    !broken &&
                    Array.from({ length: 8 }, (_, i) => (
                        <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: '12px', height: 56, flexShrink: 0, px: PAD }}>
                            <Ghost sx={{ height: 12, width: `${54 - ((i * 13) % 26)}%` }} />
                            <Ghost sx={{ width: 56, height: 12, ml: 'auto' }} />
                        </Box>
                    ))
                )}
            </Box>
        </Drawer>
    );
}

/** A record per line: its name, what else the report says about it, its amount and its date. A press opens it. */
function Lines({ label, lines, module }: { label: string; lines: readonly RecordLine[]; module: ReportModule }) {
    const open = useOpenRecord();
    return (
        <Box component="ul" aria-label={label} sx={{ m: 0, p: 0, listStyle: 'none' }}>
            {lines.map(({ id, title, detail, amount, when }, i) => (
                // A record is listed once for each related record the report shows: its id can repeat.
                <Box
                    component="li"
                    key={`${id}:${i}`}
                    // What has a tooltip of its own lies above the link: there the press reaches the row.
                    onClick={() => open(module, id)}
                    sx={{ cursor: 'pointer', position: 'relative', display: 'flex', alignItems: 'center', gap: '12px', minHeight: 56, px: PAD, py: '8px', transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: tint(dash.accent, 5) }, '& + li': { boxShadow: `0 -1px 0 0 ${dash.line}` } }}
                >
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <RecordLink
                            href={recordHref(module, id) ?? '#'}
                            onOpen={() => open(module, id)}
                            sx={{
                                display: 'block',
                                ...type.body,
                                fontWeight: 500,
                                ...ellipsis,
                                outline: 'none',
                                '&:hover': { color: dash.ink, textDecoration: 'none' },
                                // The whole row opens the record.
                                '&::after': { content: '""', position: 'absolute', inset: 0 },
                                '&:focus-visible::after': { boxShadow: `inset 0 0 0 2px ${tint(dash.accent, 70)}`, borderRadius: '10px' },
                            }}
                        >
                            {title}
                        </RecordLink>
                        {detail && <Box sx={{ ...type.small, ...ellipsis }}>{detail}</Box>}
                    </Box>
                    <Box sx={{ position: 'relative', zIndex: 1, display: 'grid', justifyItems: 'end', flexShrink: 0 }}>
                        {amount && (
                            <Box component="span" data-tip={amount.tip} sx={{ ...type.body, fontWeight: 600, ...(amount.rupees === null && !amount.text ? { color: dash.muted, fontWeight: 400 } : {}) }}>
                                {amount.rupees !== null ? <Figure value={amount.rupees} money /> : amount.text || '—'}
                            </Box>
                        )}
                        {when && (
                            <Box component="span" data-tip={when.tip} sx={type.small}>
                                {when.text}
                            </Box>
                        )}
                    </Box>
                </Box>
            ))}
        </Box>
    );
}
