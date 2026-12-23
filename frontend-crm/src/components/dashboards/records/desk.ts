import { createContext, useContext } from 'react';
import type { DaysDto, RecordField, RecordRowDto, RecordSetKey, RowAction, RowModule } from '@/types/dashboardScreens.types';

/** What is asked of the records panel: which records, and what the heading and the chips say. */
export interface RecordsAsk {
    title: string;
    set: RecordSetKey;
    /** The days the whole set covers, as text; left out for a set that shows how things stand now. */
    span?: string;
    /** Only these days of it: a bar of a chart, a window of the renewals. */
    days?: (DaysDto & { label: string }) | null;
    /** Only the records that hold these values: a row of a breakdown, a stage. */
    where?: { field: RecordField; value: string; label: string }[];
}

/** What rows and marks can do, wherever on the page they are (`RecordsDesk` does it). */
export interface Desk {
    /** Opens a record's drawer over the dashboard. */
    open: (row: Pick<RecordRowDto, 'module' | 'id'>) => void;
    act: (action: RowAction, row: RecordRowDto) => void;
    /** The row whose action is running. */
    busy: string | null;
    /** What was done to a row since `asOf`, in one word: the list hasn't been counted again yet. */
    settled: (key: string, asOf: string) => string | null;
    /** Lists the records behind a number. */
    show: (ask: RecordsAsk) => void;
    /** One line at the top of the page that goes away by itself. */
    say: (message: string, failed?: boolean) => void;
}

const NOWHERE: Desk = { open: () => undefined, act: () => undefined, busy: null, settled: () => null, show: () => undefined, say: () => undefined };

export const DeskContext = createContext<Desk>(NOWHERE);
export const useDesk = (): Desk => useContext(DeskContext);

/** Modules whose records open in `RelatedRecordDrawer`; activities and approvals have their own. */
export type DrawerModule = Exclude<RowModule, 'activities' | 'approvals'>;
