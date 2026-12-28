import { ROUTES } from '@/config/constants';
import type { HealthFilter } from '@/services/customer360.service';
import { HEALTH_REASONS, HEALTH_VIEWS } from '@/types/customer360.types';

/** What the Customer health page is narrowed to, as its address says it: `?level=&why=&owner=`. */

const oneOf = <T extends string>(values: readonly T[], value: string | null): T | null => values.find((one) => one === value) ?? null;

export const healthFilterOf = (params: Pick<URLSearchParams, 'get'>): HealthFilter => ({
    level: oneOf(HEALTH_VIEWS, params.get('level')) ?? 'attention',
    why: oneOf(HEALTH_REASONS, params.get('why')),
    owner: params.get('owner')?.trim() || null,
});

export function healthHref({ level, why, owner }: HealthFilter): string {
    const query = new URLSearchParams({ ...(level === 'attention' ? {} : { level }), ...(why ? { why } : {}), ...(owner ? { owner } : {}) }).toString();
    return query ? `${ROUTES.CUSTOMER_HEALTH}?${query}` : ROUTES.CUSTOMER_HEALTH;
}
