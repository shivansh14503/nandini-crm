import type { AdminAreaKey } from '@/config/adminPages';

/** Admin areas: the sections of the admin home (config/adminPages.tsx ADMIN_AREAS; backend settings.registry.ts). */
export type { AdminAreaKey };

/** A company setting of the settings registry (GET /api/admin/settings/:key, admin plan F-01). */
export interface AdminSettingDto<T = unknown> {
    key: string;
    area: AdminAreaKey;
    label: string;
    value: T;
    /** Nothing saved: `value` is the default. */
    isDefault: boolean;
    /** Send back as `clientVersion`; null while nothing is saved. */
    version: number | null;
    updatedBy: string | null;
    updatedAt: string | null;
}
