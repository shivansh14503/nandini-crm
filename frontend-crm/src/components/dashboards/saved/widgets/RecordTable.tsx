'use client';

import SearchOffIcon from '@mui/icons-material/SearchOff';
import { Box } from '@mui/material';
import { RecordLink } from '@/components/common/RecordLink';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import type { ReportModule, TableReportResult } from '@/types/report.types';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { Card, MoreButton } from '../../kit/Card';
import { dash, ellipsis } from '../../kit/dash';
import { Figure } from '../../kit/Figure';
import { EmptyNote } from '../../kit/States';
import { MoreLink } from './MoreRows';
import { isNumeric, linkColumn, readCell } from './reportCells';
import type { ReportFormProps } from './reportForm';
import { scrollSx, tableSx } from './tableSx';
import { useOpenRecord } from './useOpenRecord';

export interface RecordTableProps extends Pick<ReportFormProps, 'frame' | 'today' | 'onOpen'> {
    result: TableReportResult;
    module: ReportModule;
    /** The report, which has all the rows; without one the records drawer lists them. */
    href?: string;
}

const classOf = (type: string, at: number) => [at === 0 && 'lead', isNumeric(type) && 'number'].filter(Boolean).join(' ') || undefined;

/** The first records, with the columns of the definition. A press on a row opens the record. */
export function RecordTable({ frame, result, module, href, today, onOpen }: RecordTableProps) {
    useDisplayFormats();
    const open = useOpenRecord();
    const { columns, rows, total } = result;
    const link = linkColumn(columns);
    return (
        <Card {...frame} figure={total > 0 && fmtCount(total)} flush>
            {rows.length === 0 ? (
                <EmptyNote Icon={SearchOffIcon} title="Nothing found" />
            ) : (
                <Box sx={scrollSx}>
                    <Box component="table" aria-label={frame.title} sx={tableSx}>
                        <thead>
                            <tr>
                                {columns.map(({ key, label, type }, at) => (
                                    <th key={key} scope="col" className={classOf(type, at)}>
                                        {label}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(({ id, cells }, i) => {
                                const page = recordHref(module, id);
                                // A record is listed once for each related record the report shows: its id can repeat.
                                return (
                                    <Box component="tr" key={`${id}:${i}`} onClick={() => open(module, id)} sx={{ cursor: 'pointer' }}>
                                        {columns.map((column, at) => {
                                            const { text, rupees, tip } = readCell(cells[at] ?? '', column, module, today);
                                            const shown = rupees !== null ? <Figure value={rupees} money /> : text || '—';
                                            return (
                                                <Box component="td" key={column.key} className={classOf(column.type, at)} sx={{ ...ellipsis, maxWidth: at ? 220 : { xs: 150, md: 220 }, ...(text || rupees !== null ? {} : { color: dash.muted }) }} data-tip={tip}>
                                                    {at === link && page && text ? (
                                                        // Without `onOpen` a plain click goes on to the row; Ctrl or the middle button open the page in a new tab.
                                                        <RecordLink href={page} sx={{ font: 'inherit', fontWeight: 500 }}>
                                                            {shown}
                                                        </RecordLink>
                                                    ) : (
                                                        shown
                                                    )}
                                                </Box>
                                            );
                                        })}
                                    </Box>
                                );
                            })}
                        </tbody>
                    </Box>
                </Box>
            )}
            {total > rows.length &&
                rows.length > 0 &&
                (href ? (
                    <MoreLink href={href} sx={{ mx: { xs: '6px', md: '10px' } }}>
                        See all {fmtCount(total)}
                    </MoreLink>
                ) : (
                    <MoreButton onClick={() => onOpen({ marks: [] })} sx={{ mx: { xs: '6px', md: '10px' } }}>
                        Show all {fmtCount(total)}
                    </MoreButton>
                ))}
        </Card>
    );
}
