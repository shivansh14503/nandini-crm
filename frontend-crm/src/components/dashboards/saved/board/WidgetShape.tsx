'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import type { BuiltInWidgetKey } from '@/types/dashboard.types';
import { dash, tint, type Sx } from '../../kit/dash';

/** What a widget looks like, roughly: a row of figures, columns over time, a line, ranked rows, a list of records, a table or one figure. */
export type Shape = 'tiles' | 'bars' | 'line' | 'rank' | 'list' | 'table' | 'number';

/** The shape of each built-in panel; one that isn't named here is a list. */
const PANEL_SHAPES: Partial<Record<BuiltInWidgetKey, Shape>> = {
    'today-tiles': 'tiles',
    'next-up': 'number',
    'week-ahead': 'bars',
    'my-goals': 'rank',
    'monthly-goals': 'rank',
    'sales-trend': 'bars',
    'sales-pipeline': 'rank',
    'sales-sources': 'rank',
    'sales-people': 'rank',
    'sales-categories': 'rank',
    'lead-sources': 'rank',
    'product-categories': 'rank',
    'renewal-tiles': 'tiles',
    'renewal-calendar': 'bars',
    'renewal-people': 'rank',
    'ticket-tiles': 'tiles',
    'ticket-load': 'rank',
    'ticket-trend': 'bars',
    'ticket-topics': 'rank',
    'team-tiles': 'tiles',
    'team-table': 'table',
    'team-leaderboard': 'table',
    'team-workload': 'table',
};
export const panelShape = (key: BuiltInWidgetKey): Shape => PANEL_SHAPES[key] ?? 'list';

/** Panels that count rupees wear the colour of money. */
const MONEY_PANELS: ReadonlySet<BuiltInWidgetKey> = new Set(['sales-trend', 'sales-pipeline', 'deals-to-push', 'product-categories', 'won-and-billed', 'contract-renewals', 'renewal-calendar', 'renewal-tiles', 'renewal-people', 'my-renewals']);
export const panelColor = (key: BuiltInWidgetKey): string => (MONEY_PANELS.has(key) ? dash.money : dash.accent);

const rect = (x: number, y: number, width: number, height: number, fill: string, r = 1) => <rect key={`${x} ${y}`} x={x} y={y} width={width} height={height} rx={r} fill={fill} />;

const DRAWN: Record<Shape, (color: string) => ReactNode> = {
    tiles: (color) => [2, 12.5, 23].map((x, i) => [rect(x, 5, 7, 12, tint(color, i ? 22 : 60), 1.5), rect(x + 1.5, 8, 4, 2.5, i ? tint(color, 80) : dash.card, 0.75)]),
    bars: (color) => [8, 13, 10, 17, 14].map((height, i) => rect(2 + i * 6, 20 - height, 4, height, i === 3 ? color : tint(color, 45))),
    line: (color) => (
        <>
            <path d="M2 16 8 11l6 3 6-7 5 3 5-6v16H2Z" fill={tint(color, 18)} />
            <path d="M2 16 8 11l6 3 6-7 5 3 5-6" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </>
    ),
    rank: (color) => [28, 19, 11].map((width, i) => [rect(2, 3 + i * 6.5, 28, 3, dash.track, 1.5), <rect key={i} x="2" y={3 + i * 6.5} width={width} height="3" rx="1.5" fill={color} />]),
    list: (color) => [18, 14, 20].map((width, i) => [<circle key={i} cx="4" cy={4.5 + i * 6.5} r="2" fill={color} />, rect(9, 3.25 + i * 6.5, width, 2.5, dash.lineStrong, 1.25)]),
    table: (color) => [rect(2, 2, 28, 3.5, color), ...[8.5, 13, 17.5].flatMap((y) => [rect(2, y, 11, 2.5, dash.lineStrong), rect(16, y, 5.5, 2.5, dash.lineStrong), rect(24.5, y, 5.5, 2.5, dash.lineStrong)])],
    number: (color) => (
        <>
            {rect(2, 4, 17, 10, color, 2)}
            <path d="M25.5 6.5 29 12h-7Z" fill={tint(color, 55)} />
            {rect(2, 17.5, 12, 2.5, dash.lineStrong, 1.25)}
        </>
    ),
};

/** A tiny picture of a shape. */
export const WidgetShape = ({ shape, color = dash.accent, sx }: { shape: Shape; color?: string; sx?: Sx }) => (
    <Box component="svg" viewBox="0 0 32 22" aria-hidden sx={{ width: 32, height: 22, display: 'block', flexShrink: 0, ...sx }}>
        {DRAWN[shape](color)}
    </Box>
);
