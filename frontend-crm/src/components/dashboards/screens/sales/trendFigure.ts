import { useId, useLayoutEffect, useSyncExternalStore } from 'react';
import type { SalesMetricKey } from '@/types/dashboardScreens.types';

/**
 * The figure each "Sales over time" on the page shows. The breakdowns beside it go by the same one, also when that isn't
 * what was picked last on this device: the picked one may have been taken off the chart.
 */
const shown = new Map<string, SalesMetricKey>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
}

/** Says which figure a chart shows, as long as it is on the page. */
export function useShownFigure(figure: SalesMetricKey | undefined): void {
    const chart = useId();
    useLayoutEffect(() => {
        if (!figure) return;
        shown.set(chart, figure);
        tell();
        return () => {
            shown.delete(chart);
            tell();
        };
    }, [chart, figure]);
}

/** What a breakdown goes by: the `picked` figure, unless the charts on the page show others only. */
export const useFigureBeside = (picked: SalesMetricKey): SalesMetricKey =>
    useSyncExternalStore(
        subscribe,
        () => {
            const figures = [...shown.values()];
            return figures.length && !figures.includes(picked) ? figures[0] : picked;
        },
        () => picked,
    );
