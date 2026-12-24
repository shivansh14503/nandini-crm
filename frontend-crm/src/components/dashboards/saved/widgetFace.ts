import { runsDefinition, type DashboardDto, type WidgetDto } from '@/types/dashboard.types';
import { evened, keepOnly } from './board/arrange';
import type { TabShape } from './tabShape';

/** What a widget of a board is called: the name it was given, else the name of what it shows. */
export const widgetName = (widget: WidgetDto): string => widget.title ?? widget.report?.name ?? widget.builtin?.name ?? 'Dashlet';

/** What a dashlet of the library shows, in a sentence; after the library's name for it, once it was given another. */
export const widgetAbout = ({ title, builtin }: WidgetDto): string | undefined => builtin && [title && title !== builtin.name ? builtin.name : '', builtin.description].filter(Boolean).join('\n') || undefined;

/** What is open to the viewer; a report that is gone stays, so that its maker can see and replace it. */
const isOpen = ({ source, builtin }: WidgetDto) => runsDefinition(source) || builtin !== null;

/** A board as it is shown: a built-in tab leaves out what the viewer's role doesn't open, and the others of the row take its place. */
export const shownBoard = (board: DashboardDto): DashboardDto => (board.scope === 'screen' ? { ...board, widgets: keepOnly(board.widgets, isOpen) } : board);

/** A built-in tab as it comes, without a hole under the cards that have little or nothing to say; what somebody made of it stands as they made it. */
export const evenedBoard = (board: DashboardDto, { hidden, short }: TabShape): DashboardDto => (board.scope === 'screen' && !board.personalized ? { ...board, widgets: evened(board.widgets, ({ id }) => !hidden.includes(id) && !short.includes(id)) } : board);

/** It is one of those a built-in tab comes with: where it has nothing to say, it stays out of sight. What somebody added says it in a few words. */
export const cameWithTab = ({ id }: Pick<WidgetDto, 'id'>): boolean => id.startsWith('tab-');
