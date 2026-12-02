import { activityListQueries } from '../activities/activity.listQuery.js';
import { activityService } from '../activities/activity.service.js';
import { contactListQueries } from '../contacts/contact.listQuery.js';
import { contactService } from '../contacts/contact.service.js';
import { contractListQueries } from '../contracts/contract.listQuery.js';
import { contractService } from '../contracts/contract.service.js';
import { leadListQueries } from '../leads/lead.listQuery.js';
import { leadService } from '../leads/lead.service.js';
import { opportunityListQueries } from '../opportunities/opportunity.listQuery.js';
import { opportunityService } from '../opportunities/opportunity.service.js';
import { organizationListQueries } from '../organizations/organization.listQuery.js';
import { organizationService } from '../organizations/organization.service.js';
import { partnerCompanyListQueries } from '../partner-companies/partnerCompany.listQuery.js';
import { partnerCompanyService } from '../partner-companies/partnerCompany.service.js';
import { productListQueries } from '../products/product.listQuery.js';
import { productService } from '../products/product.service.js';
import { quotationListQueries } from '../quotations/quotation.listQuery.js';
import { quotationService } from '../quotations/quotation.service.js';
import { referralListQueries } from '../referrals/referral.listQuery.js';
import { referralService } from '../referrals/referral.service.js';
import { ticketListQueries } from '../tickets/ticket.listQuery.js';
import { ticketService } from '../tickets/ticket.service.js';
import type { ListQueries } from '../shared/listQuery/listEngine.js';
import type { MassModuleKey } from './massAction.modules.js';
import type { MassRecordService } from './massAction.runner.js';

/** A module's list engine (record selection, preview rows) and its service (every write of a run). */
export interface MassModuleRuntime {
    queries: Pick<ListQueries, 'massSelection' | 'rows'>;
    service: MassRecordService;
}

export const MASS_RUNTIME: Readonly<Record<MassModuleKey, MassModuleRuntime>> = {
    leads: { queries: leadListQueries, service: leadService },
    contacts: { queries: contactListQueries, service: contactService },
    organizations: { queries: organizationListQueries, service: organizationService },
    opportunities: { queries: opportunityListQueries, service: opportunityService },
    quotations: { queries: quotationListQueries, service: quotationService },
    contracts: { queries: contractListQueries, service: contractService },
    tickets: { queries: ticketListQueries, service: ticketService },
    referrals: { queries: referralListQueries, service: referralService },
    activities: { queries: activityListQueries, service: activityService },
    products: { queries: productListQueries, service: productService },
    'partner-companies': { queries: partnerCompanyListQueries, service: partnerCompanyService },
};
