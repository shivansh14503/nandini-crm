import { useRouter } from 'next/navigation';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import type { RowModule } from '@/types/dashboardScreens.types';
import { useDesk } from '../../records/desk';

/** The modules whose records open over the dashboard. */
const DRAWERS: readonly RowModule[] = ['activities', 'contracts', 'leads', 'opportunities', 'quotations', 'tickets'];

/** Opens a record of any module: in its drawer over the dashboard, or on its page where the module has no drawer here. */
export function useOpenRecord(): (module: string, id: string) => void {
    const desk = useDesk();
    const router = useRouter();
    return (module, id) => {
        const drawer = DRAWERS.find((other) => other === module);
        const page = recordHref(module, id);
        if (drawer) desk.open({ module: drawer, id });
        else if (page) router.push(page);
    };
}
