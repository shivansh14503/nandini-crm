'use client';

import { createContext, useContext, type ReactNode } from 'react';
import SearchOffIcon from '@mui/icons-material/SearchOff';
import type { ScreenInput } from '@/types/dashboard.types';
import type { ReportModule } from '@/types/report.types';
import { useBusinessToday } from '@/utils/userAvailability';
import { periodText } from '../filters/dashboardFilters';
import { EmptyNote, type EmptyNoteProps } from '../kit/States';
import { nothingOf, type Looked } from './nothing';

const AskedContext = createContext<ScreenInput | null>(null);
/** Around the panel of a dashlet: what it asks its tab for, so that the panel knows what isn't in the answer. */
export const AskedProvider = ({ asked, children }: { asked: ScreenInput | null; children: ReactNode }) => <AskedContext value={asked}>{children}</AskedContext>;
export const useAsked = (): ScreenInput | null => useContext(AskedContext);

/** What a list of records of some modules says without rows, while the dashlet looks at less of them than there is; null = it looks at all of them. */
export function useNothing(): (modules: readonly ReportModule[], looked?: Looked) => string | null {
    const asked = useAsked();
    const today = useBusinessToday();
    return (modules, looked) => nothingOf(asked, modules, (period) => periodText(period, today), looked);
}

/** In place of the rows of a list. `of`: the modules of its records. What is said of all of them is only said when it looked at all of them. */
export function NoRows({ of, Icon, title, ...looked }: Pick<EmptyNoteProps, 'Icon' | 'title'> & Looked & { of: readonly ReportModule[] }) {
    const narrowed = useNothing()(of, looked);
    return narrowed ? <EmptyNote Icon={SearchOffIcon} title={narrowed} /> : <EmptyNote Icon={Icon} title={title} />;
}
