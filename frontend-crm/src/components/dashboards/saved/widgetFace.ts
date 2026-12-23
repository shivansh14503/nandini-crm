import type { WidgetDto, WidgetSize } from '@/types/dashboard.types';

/** What a widget of a saved dashboard is called: the title it was given, else the name of what it shows. */
export const widgetName = (widget: WidgetDto): string => widget.title ?? widget.report?.name ?? widget.builtin?.name ?? 'Widget';

/** Columns of the twelve a widget takes, by the width of the page: one below the other on a phone. */
export const WIDGET_COLUMNS: Readonly<Record<WidgetSize, { xs: number; sm: number; md: number }>> = {
    small: { xs: 12, sm: 6, md: 4 },
    medium: { xs: 12, sm: 12, md: 6 },
    wide: { xs: 12, sm: 12, md: 8 },
    large: { xs: 12, sm: 12, md: 12 },
};
