import { ROUTES } from '@/config/constants';
import type { AutoAssignModule } from '@/types/autoAssignment.types';

/** How each auto-assignment module reads on Admin › Automation › Auto-assignment. */
export interface AssignmentModuleText {
    /** Tab label. */
    title: string;
    /** "lead", "leads". */
    one: string;
    many: string;
    /** The form's label of the field the rules fill in. */
    assignedLabel: string;
    /** "Lead number". */
    numberLabel: string;
    numberExample: string;
    ruleNameExample: string;
    emptyHint: string;
    href: (id: string) => string;
}

export const ASSIGNMENT_MODULE_TEXT: Readonly<Record<AutoAssignModule, AssignmentModuleText>> = {
    leads: {
        title: 'Leads',
        one: 'lead',
        many: 'leads',
        assignedLabel: 'Assigned To',
        numberLabel: 'Lead number',
        numberExample: 'LD-1004',
        ruleNameExample: 'IndiaMART leads in Maharashtra',
        emptyHint: 'Add a rule to say who gets which leads, for example IndiaMART leads take turns between the inside sales team.',
        href: ROUTES.LEAD_DETAIL,
    },
    tickets: {
        title: 'Tickets',
        one: 'ticket',
        many: 'tickets',
        assignedLabel: 'Assigned to',
        numberLabel: 'Ticket number',
        numberExample: 'TKT-0042',
        ruleNameExample: 'Urgent AMC tickets',
        emptyHint: 'Add a rule to say who gets which tickets, for example AMC tickets go to the support team’s queue and urgent ones take turns between its members.',
        href: ROUTES.TICKET_DETAIL,
    },
};
