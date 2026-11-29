import type { ApiResponse } from '../types/api.types';
import type { CrmUser } from '../types/user.types';
import type { NatureOfCallItem } from '../types/ticket.types';
import { apiClient } from './apiClient';
import { setMasterData, type MasterData } from './masterData.store';

/**
 * Sync entity for writes that change the master data behind it (e.g. a user's company email on Admin › API
 * Integrations): `notifyCrmUpdate(MASTER_DATA_SYNC_ENTITY)` makes QueryProvider refetch only the master data, in
 * this tab and every other open tab.
 */
export const MASTER_DATA_SYNC_ENTITY = 'master-data';

/**
 * Loads users and Nature of Call from `/api/lookups/*` into the master-data store. Partner companies and contacts
 * are not loaded here (CRM-153): pickers ask `/api/lookups/partner-*?search&limit` as the user types and the
 * partner popups load the list only while open (`usePartnerMasterList`).
 * Components pick it up through `useMasterData()`. Deliberately no `notifyCrmUpdate`: QueryProvider would
 * invalidate every query (including this one) and loop.
 */
export async function loadMasterData(): Promise<MasterData> {
    const [users, natureOfCalls] = await Promise.all([
        apiClient.get<ApiResponse<CrmUser[]>>('/api/lookups/users', { params: { includeInactive: true } }),
        apiClient.get<ApiResponse<NatureOfCallItem[]>>('/api/lookups/nature-of-calls'),
    ]);
    const data: MasterData = { users: users.data, natureOfCalls: natureOfCalls.data };
    setMasterData(data);
    return data;
}
