'use client';

import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import { Box } from '@mui/material';
import type { PipelineStageDto, SalesScreenDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { Card, LegendItem, Swatch } from '../../kit/Card';
import { dash, ellipsis, focusRing, hatch, HOVER, MORPH, stillSx, tint, tnum, type } from '../../kit/dash';
import { Figure } from '../../kit/Figure';
import { exactMoney, plural } from '../../kit/numbers';
import { useDesk } from '../../records/desk';
import { NoRows } from '../asked';

export interface PipelinePanelProps {
    pipeline: NonNullable<SalesScreenDto['pipeline']>;
    stale: boolean;
    title: string;
}

/** Under this width of the card a stage's bar goes under its name. */
const NARROW = '@container (max-width: 479px)';

/** The open deals stage by stage, in the order of the Sales Stage dropdown; the striped end of a bar has gone quiet. */
export function PipelinePanel({ pipeline, stale, title }: PipelinePanelProps) {
    const desk = useDesk();
    const { stages, count, amount } = pipeline;
    // Deals without line items are worth nothing yet: then the bars follow how many there are.
    const weigh = amount > 0 ? (part: { amount: number }) => part.amount : (part: { count: number }) => part.count;
    const max = Math.max(...stages.map(weigh), 0);
    const wide = (value: number) => (value > 0 ? `max(${((100 * value) / max).toFixed(2)}%, 4px)` : '0');
    const quiet = stages.some((stage) => stage.quiet.count > 0);
    const tipOf = (stage: PipelineStageDto) => [exactMoney(stage.amount), `${stage.label} · ${plural(stage.count, 'deal')}`, stage.quiet.count ? `${fmtCount(stage.quiet.count)} quiet: ${exactMoney(stage.quiet.amount)}` : ''].join('\n');

    return (
        <Card
            title={title}
            figure={
                count > 0 && (
                    <span data-tip={`${exactMoney(amount)}\nGrand Total of the open deals, as they stand now`}>
                        {fmtCount(count)} · <Figure value={amount} money />
                    </span>
                )
            }
            aside={
                quiet && (
                    <span data-tip={'Quiet\nUntouched for 14 days, with nothing planned'}>
                        <LegendItem mark={<Swatch sx={{ background: hatch(dash.warn) }} />}>Quiet</LegendItem>
                    </span>
                )
            }
            stale={stale}
        >
            {count === 0 ? (
                <NoRows of={['opportunities']} Icon={InsightsOutlinedIcon} title="Open deals show here by Sales Stage" />
            ) : (
                <Box sx={{ containerType: 'inline-size', mx: '-10px' }}>
                    <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
                        {stages.map((stage) => (
                            <Box component="li" key={stage.key}>
                                <Box
                                    component="button"
                                    type="button"
                                    disabled={stage.count === 0}
                                    onClick={() => desk.show({ title: 'Open deals', set: 'open-deals', where: [{ field: 'stage', value: stage.key, label: stage.label }] })}
                                    aria-label={`${stage.label}: ${plural(stage.count, 'deal')}, ${exactMoney(stage.amount)}${stage.quiet.count ? `, ${fmtCount(stage.quiet.count)} quiet` : ''}`}
                                    data-tip={stage.count ? tipOf(stage) : undefined}
                                    sx={{
                                        appearance: 'none',
                                        width: '100%',
                                        minHeight: 44,
                                        px: '10px',
                                        py: '6px',
                                        border: 0,
                                        borderRadius: '10px',
                                        background: 'none',
                                        font: 'inherit',
                                        color: 'inherit',
                                        textAlign: 'left',
                                        display: 'grid',
                                        gridTemplateColumns: 'minmax(96px, 27%) minmax(0, 1fr) 76px 30px',
                                        gridTemplateAreas: '"name bar amount count"',
                                        alignItems: 'center',
                                        columnGap: '12px',
                                        transition: `background-color ${HOVER}`,
                                        [NARROW]: { gridTemplateColumns: 'minmax(0, 1fr) auto 28px', gridTemplateAreas: '"name amount count" "bar bar bar"', rowGap: '5px', py: '8px' },
                                        '&:not(:disabled)': { cursor: 'pointer' },
                                        '&:not(:disabled):hover': { backgroundColor: tint(dash.accent, 6) },
                                        ...focusRing,
                                    }}
                                >
                                    <Box component="span" sx={{ gridArea: 'name', ...type.body, ...ellipsis, ...(stage.count ? {} : { color: dash.muted }) }}>
                                        {stage.label}
                                    </Box>
                                    <Box component="span" aria-hidden data-ink data-tip-at sx={{ gridArea: 'bar', height: 14, display: 'flex', gap: '2px', borderRadius: '4px', '& > span': { borderRadius: '4px', transition: `width ${MORPH}`, ...stillSx }, [NARROW]: { height: 8 } }}>
                                        <Box component="span" sx={{ backgroundColor: dash.money }} style={{ width: wide(weigh(stage) - weigh(stage.quiet)) }} />
                                        <Box component="span" style={{ width: wide(weigh(stage.quiet)), background: hatch(dash.warn) }} />
                                    </Box>
                                    <Box component="span" sx={{ gridArea: 'amount', textAlign: 'right', ...type.body, fontWeight: 500, ...(stage.count ? {} : { color: dash.muted, fontWeight: 400 }) }}>
                                        {stage.count ? <Figure value={stage.amount} money /> : '—'}
                                    </Box>
                                    <Box component="span" sx={{ gridArea: 'count', textAlign: 'right', fontSize: '0.8125rem', color: dash.muted, ...tnum }}>
                                        {fmtCount(stage.count)}
                                    </Box>
                                </Box>
                            </Box>
                        ))}
                    </Box>
                </Box>
            )}
        </Card>
    );
}
