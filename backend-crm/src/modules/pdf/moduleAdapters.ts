import type { PdfModuleAdapter } from './contexts/contextTypes.js';
import { contactPdfAdapter } from './contexts/contactContext.js';
import { contractPdfAdapter } from './contexts/contractContext.js';
import { developmentProjectPdfAdapter } from './contexts/developmentProjectContext.js';
import { leadPdfAdapter } from './contexts/leadContext.js';
import { opportunityPdfAdapter } from './contexts/opportunityContext.js';
import { organizationPdfAdapter } from './contexts/organizationContext.js';
import { quotationPdfAdapter } from './contexts/quotationContext.js';
import { ticketPdfAdapter } from './contexts/ticketContext.js';
import type { PdfModule } from './pdf.types.js';
import { buildSampleQuotationContext } from './sampleContext.js';

/** One entry per PDF module: how to load a record's meta, its context, and the preview sample. */
export const PDF_MODULE_ADAPTERS: Record<PdfModule, PdfModuleAdapter> = {
    QUOTATION: { ...quotationPdfAdapter, buildSampleContext: buildSampleQuotationContext },
    CONTRACT: contractPdfAdapter,
    OPPORTUNITY: opportunityPdfAdapter,
    LEAD: leadPdfAdapter,
    ORGANIZATION: organizationPdfAdapter,
    CONTACT: contactPdfAdapter,
    TICKET: ticketPdfAdapter,
    DEVELOPMENT_PROJECT: developmentProjectPdfAdapter,
};
