import { activityListQueries } from '../activities/activity.listQuery.js';
import { contactListQueries } from '../contacts/contact.listQuery.js';
import { contractListQueries } from '../contracts/contract.listQuery.js';
import { devProjectListQueries } from '../development-projects/devProject.listQuery.js';
import { leadListQueries } from '../leads/lead.listQuery.js';
import { opportunityListQueries } from '../opportunities/opportunity.listQuery.js';
import { organizationListQueries } from '../organizations/organization.listQuery.js';
import { productListQueries } from '../products/product.listQuery.js';
import { quotationListQueries } from '../quotations/quotation.listQuery.js';
import { referralListQueries } from '../referrals/referral.listQuery.js';
import { subOpportunityListQueries } from '../sub-opportunities/subOpportunity.listQuery.js';
import { ticketListQueries } from '../tickets/ticket.listQuery.js';
import type { ListQueries } from '../shared/listQuery/listEngine.js';
import type { ReportModule } from './report.definition.js';

/**
 * What reports use of a module's list engine: its row access, table pages, summaries, export files and condition
 * check; as the far side of a link (RPT-06) or the child records of a total (RPT-08), its table and fields
 * (`relatedSource`) and rows by id (`fullRows`); its records' totals of child records (`childTotalValues`); and the
 * records a condition keeps, for the numbers of the dashboards (`conditionIds`).
 */
export type ReportQueries = Pick<
    ListQueries,
    'permissionModule' | 'fullPage' | 'aggregate' | 'prepareExportFile' | 'conditionProblems' | 'conditionIds' | 'relatedSource' | 'fullRows' | 'childTotalValues'
>;

/** Each report module's list engine (RPT-02). */
export const REPORT_QUERIES: Readonly<Record<ReportModule, ReportQueries>> = {
    leads: leadListQueries,
    opportunities: opportunityListQueries,
    quotations: quotationListQueries,
    organizations: organizationListQueries,
    contacts: contactListQueries,
    contracts: contractListQueries,
    tickets: ticketListQueries,
    'development-projects': devProjectListQueries,
    referrals: referralListQueries,
    activities: activityListQueries,
    products: productListQueries,
    // CRM-476: fields from form-configs/virtualForms.ts, access through the parent opportunity.
    'sub-opportunities': subOpportunityListQueries,
};
