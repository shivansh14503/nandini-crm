import { runsDefinition, type DashboardDto, type WidgetDto } from '@/types/dashboard.types';
import { keepOnly } from './board/arrange';

/** What a widget of a board is called: the name it was given, else the name of what it shows. */
export const widgetName = (widget: WidgetDto): string => widget.title ?? widget.report?.name ?? widget.builtin?.name ?? 'Dashlet';

/** What is open to the viewer; a report that is gone stays, so that its maker can see and replace it. */
const isOpen = ({ source, builtin }: WidgetDto) => runsDefinition(source) || builtin !== null;

/** A board as it is shown: a built-in tab leaves out what the viewer's role doesn't open, and the others of the row take its place. */
export const shownBoard = (board: DashboardDto): DashboardDto => (board.scope === 'screen' ? { ...board, widgets: keepOnly(board.widgets, isOpen) } : board);
