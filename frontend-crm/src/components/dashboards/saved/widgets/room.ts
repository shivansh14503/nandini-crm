import type { WidgetSize } from '@/types/dashboard.types';

/** Rows of a list before "Show all", by the width of its card: on a wide one they stand in two or three columns. */
export const ROWS: Readonly<Record<WidgetSize, number>> = { small: 7, medium: 7, wide: 10, large: 12 };
