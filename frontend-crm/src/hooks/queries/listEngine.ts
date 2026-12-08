import { activityService } from '@/services/activity.service';
import { contactService } from '@/services/contact.service';
import { contractService } from '@/services/contract.service';
import { developmentProjectService } from '@/services/developmentProject.service';
import { documentService } from '@/services/document.service';
import { leadService } from '@/services/lead.service';
import type { ListQueryApi } from '@/services/listQuery.service';
import { opportunityService } from '@/services/opportunity.service';
import { organizationService } from '@/services/organization.service';
import { productService } from '@/services/product.service';
import { quotationService } from '@/services/quotation.service';
import { referralService } from '@/services/referral.service';
import { ticketService } from '@/services/ticket.service';
import type { CrmModuleKey } from '@/types/formConfig.types';
import { queryKeys, type EntityQueryKeys } from './queryKeys';

/**
 * The modules on the server-side list engine (backend shared/listQuery/listEngine.ts) and, for each, its list API
 * (`POST /query`, `/summary`, `/export`, `/ids`, `/count`, `/rows`) and query keys. Shared by the hooks that read
 * the engine outside a list screen (lookup popups, records by id, summaries, the Filter dialog's count), so every
 * such query sits under `queryKeys.<module>.lists()` and refreshes on that module's writes.
 */
const LIST_ENGINE = {
    leads: { keys: queryKeys.leads, api: leadService },
    opportunities: { keys: queryKeys.opportunities, api: opportunityService },
    quotations: { keys: queryKeys.quotations, api: quotationService },
    organizations: { keys: queryKeys.organizations, api: organizationService },
    contacts: { keys: queryKeys.contacts, api: contactService },
    products: { keys: queryKeys.products, api: productService },
    tickets: { keys: queryKeys.tickets, api: ticketService },
    contracts: { keys: queryKeys.contracts, api: contractService },
    'development-projects': { keys: queryKeys['development-projects'], api: developmentProjectService },
    activities: { keys: queryKeys.activities, api: activityService },
    referrals: { keys: queryKeys.referrals, api: referralService },
    documents: { keys: queryKeys.documents, api: documentService },
} satisfies Record<CrmModuleKey | 'documents', { keys: EntityQueryKeys; api: unknown }>;

/** A module on the list engine: every CRM module, plus Activities › Documents. */
export type ListEngineModule = keyof typeof LIST_ENGINE;

type ApiOf<M extends ListEngineModule> = (typeof LIST_ENGINE)[M]['api'];
/** The list row of a module (what `/query`, `/rows` and `/export` return, derived fields included). */
export type ListEngineRow<M extends ListEngineModule> = Awaited<ReturnType<ApiOf<M>['rows']>>[number];
/** The quick view pill type of a module's list. */
export type ListEnginePill<M extends ListEngineModule> = Parameters<ApiOf<M>['summary']>[0] extends { pill?: infer P } ? Exclude<P, undefined> : string;

/** The module's list API (typed by module). */
export function listEngineApi<M extends ListEngineModule>(module: M): ListQueryApi<ListEngineRow<M>, string, string> {
    return LIST_ENGINE[module].api as unknown as ListQueryApi<ListEngineRow<M>, string, string>;
}

/** The module's `lists()` key: queries under it refresh whenever the module's records are written. */
export function listEngineListsKey(module: ListEngineModule): readonly string[] {
    return LIST_ENGINE[module].keys.lists();
}

/** Whether a Filter dialog scope (or any string) is a module on the list engine. */
export function isListEngineModule(module: string): module is ListEngineModule {
    return Object.prototype.hasOwnProperty.call(LIST_ENGINE, module);
}
