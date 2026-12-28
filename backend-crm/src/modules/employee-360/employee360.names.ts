import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { dealTitle, firstLine, NAMING_LINES, NAMING_REQUIREMENT, projectTitle } from '../customer-360/customer360.names.js';
import type { Clock } from '../dashboards/screens/screen.context.js';
import { CONTACT_SELECT, mayCall, relatedPhones, rupeesOf, whoToCall } from '../dashboards/screens/screen.rows.js';
import { visibleRecords } from '../pulse/pulse.records.js';
import { remindersOf } from '../pulse/pulse.remind.js';
import { canDo } from '../shared/accessControl.js';
import { canEditRecord } from '../shared/recordEditAccess.js';
import type { OpenItem } from './employee360.work.js';
import type { WorkModule, WorkRow } from './employee360.types.js';

/**
 * Open work as rows of a list: what each thing is about, for a viewer who may open its record. How much somebody has to do says
 * nothing about a customer; a name does, so of a record the viewer may not open there is only the kind and the day.
 */

/** What a record says of itself. */
export type Words = Pick<WorkRow, 'title' | 'organization' | 'contact' | 'amount' | 'phone'>;

const MOST = 120;
const keyOf = (module: string, id: string) => `${module}:${id.toLowerCase()}`;

const organizationOf = (id: string | null, name: string | null | undefined): WorkRow['organization'] => (name?.trim() ? { id, name: name.trim() } : null);

/** What the records `ids` of a module say. */
async function wordsOf(module: WorkModule, ids: string[], viewer: AuthUser): Promise<[string, Words][]> {
    const where = { id: { in: ids } };
    const none = { contact: null, amount: null, phone: null };
    switch (module) {
        case 'leads': {
            const rows = await prisma.lead.findMany({ where, select: { id: true, name: true, organizationName: true, mobile: true, productCategoryJson: true } });
            return rows.map(({ id, name, organizationName, mobile, productCategoryJson }) => [id, { ...none, title: dealTitle({ lineItems: [], productCategoryJson }), organization: organizationOf(null, organizationName), contact: name, phone: whoToCall(viewer, name, mobile)?.phone ?? null }]);
        }
        case 'opportunities': {
            const rows = await prisma.opportunity.findMany({ where, select: { id: true, organizationId: true, organizationName: true, contact: true, contactNumber: true, contactRecord: CONTACT_SELECT, productCategoryJson: true, lineItems: NAMING_LINES } });
            return rows.map((row) => [row.id, { ...none, title: dealTitle(row), organization: organizationOf(row.organizationId, row.organizationName), contact: row.contact, phone: whoToCall(viewer, row.contact, row.contactNumber, row.contactRecord)?.phone ?? null }]);
        }
        case 'quotations': {
            const rows = await prisma.quotation.findMany({ where, select: { id: true, organizationId: true, organizationName: true, preparedFor: true, contact: true, grandTotal: true, currency: true, exchangeRate: true, productCategoryJson: true, lineItems: NAMING_LINES } });
            return rows.map((row) => [row.id, { ...none, title: dealTitle(row), organization: organizationOf(row.organizationId, row.organizationName ?? row.preparedFor), contact: row.contact, amount: rupeesOf(row.grandTotal, row.currency, row.exchangeRate) }]);
        }
        case 'contracts': {
            const rows = await prisma.contract.findMany({ where, select: { id: true, organizationId: true, organizationName: true, contact: true, contractTitle: true } });
            return rows.map(({ id, organizationId, organizationName, contact, contractTitle }) => [id, { ...none, title: contractTitle, organization: organizationOf(organizationId, organizationName), contact }]);
        }
        case 'tickets': {
            const rows = await prisma.ticket.findMany({ where, select: { id: true, organizationId: true, organizationName: true, contact: true, ticketSubject: true, problemReported: true } });
            return rows.map(({ id, organizationId, organizationName, contact, ticketSubject, problemReported }) => [id, { ...none, title: ticketSubject?.trim() || firstLine(problemReported, MOST), organization: organizationOf(organizationId, organizationName), contact }]);
        }
        case 'development-projects': {
            const rows = await prisma.developmentProject.findMany({ where, select: { id: true, organizationId: true, organizationName: true, contact: true, requirements: NAMING_REQUIREMENT } });
            return rows.map((row) => [row.id, { ...none, title: projectTitle(row), organization: organizationOf(row.organizationId, row.organizationName), contact: row.contact }]);
        }
        case 'activities': {
            const rows = await prisma.activity.findMany({ where, select: { id: true, subject: true, organizationId: true, organizationName: true, contact: true, contactRecord: CONTACT_SELECT, relatedModule: true, relatedId: true, assignedTo: true, createdBy: true } });
            const related = await relatedPhones(rows.filter((row) => mayCall(viewer, row)), viewer);
            return rows.map((row) => {
                const own = mayCall(viewer, row) && !row.contactRecord?.doNotCall ? (whoToCall(viewer, row.contact, null, row.contactRecord) ?? (row.contactRecord ? null : (related.get(`${row.relatedModule}:${row.relatedId}`) ?? null))) : null;
                return [row.id, { ...none, title: row.subject, organization: organizationOf(row.organizationId, row.organizationName), contact: row.contact, phone: own?.phone ?? null }];
            });
        }
    }
}

/** What each of `items` says of itself; nothing of those the viewer may not open. */
export async function wordsFor(items: readonly Pick<OpenItem, 'module' | 'id'>[], viewer: AuthUser): Promise<(item: Pick<OpenItem, 'module' | 'id'>) => Words | null> {
    const visible = await visibleRecords(items, viewer);
    const found = await Promise.all([...visible].filter(([, ids]) => ids.length > 0).map(async ([module, ids]) => (await wordsOf(module as WorkModule, ids, viewer)).map(([id, words]) => [keyOf(module, id), words] as const)));
    const words = new Map(found.flat());
    return ({ module, id }) => words.get(keyOf(module, id)) ?? null;
}

/** What the button of a row does: on somebody's own page what is to do, on another's page a reminder of what is late. */
function actionOf({ kind, type, late, deal }: OpenItem, words: Words | null, self: boolean, viewer: AuthUser): WorkRow['action'] {
    if (!self) return late ? 'remind' : null;
    if (!words) return null;
    if (kind === 'renewal' && canDo(viewer, 'quotations', 'create') && (deal ? canEditRecord(viewer, 'opportunities', deal) : canDo(viewer, 'opportunities', 'create'))) return 'quote';
    return type === 'call' && words.phone ? 'call' : 'open';
}

/** `items` as rows of the page of the person they are of. */
export async function workRows(items: readonly OpenItem[], self: boolean, viewer: AuthUser, { now }: Pick<Clock, 'now'>): Promise<WorkRow[]> {
    const [words, reminded] = await Promise.all([wordsFor(items, viewer), self ? new Map<string, Date>() : remindersOf(items.filter(({ late }) => late), now)]);
    return items.map((item) => {
        const { module, id, kind, type, day, at, late, deal } = item;
        const its = words(item);
        const action = actionOf(item, its, self, viewer);
        return {
            module,
            id,
            kind,
            open: its !== null,
            title: its?.title ?? null,
            organization: its?.organization ?? null,
            contact: its?.contact ?? null,
            amount: its?.amount ?? null,
            type,
            day,
            at,
            late,
            action,
            phone: action === 'call' ? its!.phone : null,
            opportunityId: action === 'quote' && deal ? deal.id : null,
            remindedAt: reminded.get(`${module}:${id}`)?.toISOString() ?? null,
        };
    });
}
