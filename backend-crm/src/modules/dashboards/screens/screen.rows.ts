import { prisma } from '../../../config/prisma.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import type { AuthUser } from '../../../types/user.types.js';
import { zonedDayOf } from '../../../utils/zonedTime.js';
import { activityLocks, canEditActivity } from '../../activities/activity.access.js';
import { PLANNED_STATUS } from '../../activities/activity.schedule.js';
import { BASE_CURRENCY } from '../../currencies/currency.catalog.js';
import { shownNumberModules } from '../../document-series/documentSeries.service.js';
import { canAccessTicket } from '../../helpdesk-teams/helpdeskTeam.access.js';
import { reportService } from '../../reports/report.service.js';
import { canAccessRecord, canDo } from '../../shared/accessControl.js';
import { labelsOf, loadConfigs, type Asked, type Clock, type CountedModule } from './screen.context.js';
import { loadPeople } from './screen.people.js';
import type { RecordRowDto, RowAction } from './screen.types.js';

/**
 * Records as the dashboard lists them: one row shape for the queues, the lists beside the charts and the records panel,
 * so a record reads the same wherever it shows. A row starts neutral (`state: null`); the set that lists it says how it
 * stands (`withState`). Record numbers show only for modules that have a Document Series.
 *
 * The callers pass ids they found within the viewer's access: nothing is checked again here except what the viewer may
 * do from the row. The fields a dashlet adds to its rows (`cells`) are read as a report reads them, with its own access.
 */

/** What a row says besides its title, the empty parts left out. */
export const joinParts = (...parts: (string | null | undefined)[]) => parts.map((part) => part?.trim()).filter(Boolean).join(' · ');

/** The same without a name the title already ends on: "Meeting with Acme Traders" is with Acme Traders. */
const besides = (title: string, ...names: (string | null | undefined)[]) => joinParts(...names.filter((name) => !name || !` ${title.trim()}`.toLowerCase().endsWith(` ${name.trim().toLowerCase()}`)));

/** What is read of the contact a record is linked to: the number, and what says who may open the contact. */
const CONTACT_SELECT = { select: { mobile: true, doNotCall: true, assignedTo: true, createdBy: true, isDeleted: true } } as const;
type LinkedContact = Prisma.ContactGetPayload<typeof CONTACT_SELECT>;

/**
 * Who to call: by the number on the record itself (`own`), else by the linked contact's, which only somebody who may open that
 * contact is told. A record is linked by the names typed on it, and typing a customer's name doesn't open that customer.
 * Nobody without a number, or when the contact asked not to be called.
 */
export function whoToCall(user: AuthUser, name: string | null | undefined, own: string | null | undefined, contact: LinkedContact | null = null): RecordRowDto['contact'] {
    if (contact?.doNotCall) return null;
    const theirs = contact && !contact.isDeleted && canAccessRecord(user, contact, 'contacts') ? contact.mobile : null;
    const phone = own?.trim() || theirs?.trim();
    return phone ? { name: name?.trim() || null, phone } : null;
}

/** A quotation's amount in rupees; one in another currency without a rate counts as nothing, as in every total. */
export const rupeesOf = (amount: Prisma.Decimal, currency: string, rate: Prisma.Decimal | null): number =>
    currency === BASE_CURRENCY ? Number(amount) : rate ? Math.round(Number(amount.times(rate)) * 100) / 100 : 0;

/**
 * Whether an activity's row may carry the number to call. Not for somebody who only sees it because they are invited: the
 * number is a customer's, and the invitation doesn't open that customer's record to them.
 */
export const mayCall = (user: AuthUser, activity: { assignedTo: string; createdBy: string }): boolean => canAccessRecord(user, activity, 'activities', 'list');

/** What a row needs of an activity: also read by the Today screen, which finds its activities itself. */
export const ACTIVITY_ROW_SELECT = {
    id: true,
    subject: true,
    followupType: true,
    status: true,
    startAt: true,
    allDay: true,
    relatedModule: true,
    relatedId: true,
    relatedTo: true,
    relatedCode: true,
    organizationName: true,
    contact: true,
    assignedTo: true,
    createdBy: true,
    origin: true,
    externalOrganizer: true,
    organizerEmail: true,
    contactRecord: CONTACT_SELECT,
} as const satisfies Prisma.ActivitySelect;

type Built = Omit<RecordRowDto, 'key' | 'owner' | 'state' | 'tone'> & { ownerText: string | null };

/** What a planned activity's owner may do from its row: a follow-up is finished on its record, an outside meeting is moved in its calendar. */
function activityActions(user: AuthUser, row: Prisma.ActivityGetPayload<{ select: typeof ACTIVITY_ROW_SELECT }>): RowAction[] {
    if (row.status !== PLANNED_STATUS || !canEditActivity(user, row)) return [];
    const locked = new Set(activityLocks.lockFor(row)?.fields ?? []);
    return (['done', 'move'] as const).filter((action) => !locked.has(action === 'done' ? 'status' : 'startAt'));
}

async function loadBuilt(module: CountedModule, ids: string[], user: AuthUser, clock: Clock): Promise<Built[]> {
    const [shown, configs] = await Promise.all([shownNumberModules(), loadConfigs()]);
    const where = { id: { in: ids } };
    const plan: RowAction[] = canDo(user, 'activities', 'create') ? ['plan'] : [];
    const neutral = { type: null, at: null, day: null };
    switch (module) {
        case 'leads': {
            const rows = await prisma.lead.findMany({ where, select: { id: true, leadCode: true, name: true, organizationName: true, status: true, mobile: true, assignedTo: true } });
            const status = labelsOf(configs, 'leads', 'status');
            return rows.map((row) => {
                const organization = row.organizationName?.trim();
                return {
                    ...neutral,
                    module,
                    id: row.id,
                    title: organization || row.name,
                    detail: joinParts(shown.has('lead') ? row.leadCode : null, organization ? row.name : null, status(row.status)) || null,
                    amount: null,
                    contact: whoToCall(user, row.name, row.mobile),
                    actions: plan,
                    ownerText: row.assignedTo,
                };
            });
        }
        case 'opportunities': {
            const rows = await prisma.opportunity.findMany({
                where,
                select: { id: true, opportunityCode: true, organizationName: true, salesStage: true, grandTotal: true, contact: true, contactNumber: true, contactRecord: CONTACT_SELECT, assignedTo: true },
            });
            const stage = labelsOf(configs, 'opportunities', 'salesStage');
            return rows.map((row) => ({
                ...neutral,
                module,
                id: row.id,
                title: row.organizationName,
                detail: joinParts(shown.has('opportunity') ? row.opportunityCode : null, stage(row.salesStage)) || null,
                amount: Number(row.grandTotal),
                contact: whoToCall(user, row.contact, row.contactNumber, row.contactRecord),
                actions: plan,
                ownerText: row.assignedTo,
            }));
        }
        case 'quotations': {
            const rows = await prisma.quotation.findMany({
                where,
                select: {
                    id: true,
                    quotationCode: true,
                    organizationName: true,
                    preparedFor: true,
                    quoteStage: true,
                    grandTotal: true,
                    currency: true,
                    exchangeRate: true,
                    contact: true,
                    contactNumber: true,
                    contactRecord: CONTACT_SELECT,
                    assignedTo: true,
                },
            });
            const stage = labelsOf(configs, 'quotations', 'quoteStage');
            return rows.map((row) => ({
                ...neutral,
                module,
                id: row.id,
                title: row.organizationName?.trim() || row.preparedFor,
                detail: joinParts(shown.has('quotation') ? row.quotationCode : null, stage(row.quoteStage)) || null,
                amount: rupeesOf(row.grandTotal, row.currency, row.exchangeRate),
                contact: whoToCall(user, row.contact, row.contactNumber, row.contactRecord),
                actions: plan,
                ownerText: row.assignedTo,
            }));
        }
        case 'tickets': {
            const rows = await prisma.ticket.findMany({
                where,
                select: {
                    id: true,
                    ticketNumber: true,
                    ticketSubject: true,
                    organizationName: true,
                    ticketPriority: true,
                    contact: true,
                    contactNumber: true,
                    contactRecord: CONTACT_SELECT,
                    assignedTo: true,
                    createdBy: true,
                    teamId: true,
                },
            });
            const priority = labelsOf(configs, 'tickets', 'ticketPriority');
            return rows.map((row) => {
                const subject = row.ticketSubject?.trim();
                return {
                    ...neutral,
                    module,
                    id: row.id,
                    title: subject || row.organizationName,
                    detail: joinParts(shown.has('ticket') ? row.ticketNumber : null, subject && besides(subject, row.organizationName), priority(row.ticketPriority)) || null,
                    amount: null,
                    contact: whoToCall(user, row.contact, row.contactNumber, row.contactRecord),
                    actions: !row.assignedTo.trim() && canAccessTicket(user, row, 'edit') ? ['take', 'assign'] : plan,
                    ownerText: row.assignedTo,
                };
            });
        }
        case 'contracts': {
            const rows = await prisma.contract.findMany({
                where,
                select: { id: true, contractNumber: true, contractTitle: true, organizationName: true, contractValue: true, contact: true, contactRecord: CONTACT_SELECT, assignedTo: true },
            });
            return rows.map((row) => ({
                ...neutral,
                module,
                id: row.id,
                title: row.organizationName,
                detail: joinParts(shown.has('contract') ? row.contractNumber : null, row.contractTitle) || null,
                amount: row.contractValue === null ? null : Number(row.contractValue),
                contact: whoToCall(user, row.contact, null, row.contactRecord),
                actions: plan,
                ownerText: row.assignedTo,
            }));
        }
        case 'activities': {
            const rows = await prisma.activity.findMany({ where, select: ACTIVITY_ROW_SELECT });
            const relatedOf = await relatedPhones(rows.filter((row) => mayCall(user, row)), user);
            // Its contact; without one, or one whose number they aren't told, who the lead or deal it is about says to call, unless that is somebody else.
            const toCall = (row: (typeof rows)[number]) => {
                if (!mayCall(user, row) || row.contactRecord?.doNotCall) return null;
                const related = relatedOf.get(`${row.relatedModule}:${row.relatedId}`) ?? null;
                const same = !row.contactRecord || related?.name?.toLowerCase() === row.contact?.trim().toLowerCase();
                return whoToCall(user, row.contact, null, row.contactRecord) ?? (same ? related : null);
            };
            return rows.map((row) => ({
                module,
                id: row.id,
                title: row.subject,
                detail: besides(row.subject, row.relatedTo, row.organizationName?.trim() === row.relatedTo?.trim() ? null : row.organizationName) || null,
                type: row.followupType,
                amount: null,
                at: row.startAt && !row.allDay ? row.startAt.toISOString() : null,
                day: row.startAt && row.allDay ? zonedDayOf(row.startAt, clock.timeZone) : null,
                contact: toCall(row),
                actions: activityActions(user, row),
                ownerText: row.assignedTo,
            }));
        }
    }
}

/** Who the leads and opportunities that activities are about say to call. */
async function relatedPhones(rows: readonly { relatedModule: string | null; relatedId: string | null }[], user: AuthUser): Promise<Map<string, RecordRowDto['contact']>> {
    const idsOf = (module: string) => [...new Set(rows.flatMap((row) => (row.relatedModule === module && row.relatedId ? [row.relatedId] : [])))];
    const [leadIds, dealIds] = [idsOf('leads'), idsOf('opportunities')];
    const [leads, deals] = await Promise.all([
        leadIds.length ? prisma.lead.findMany({ where: { id: { in: leadIds } }, select: { id: true, name: true, mobile: true } }) : [],
        dealIds.length ? prisma.opportunity.findMany({ where: { id: { in: dealIds } }, select: { id: true, contact: true, contactNumber: true, contactRecord: CONTACT_SELECT } }) : [],
    ]);
    return new Map([
        ...leads.map((lead) => [`leads:${lead.id}`, whoToCall(user, lead.name, lead.mobile)] as const),
        ...deals.map((deal) => [`opportunities:${deal.id}`, whoToCall(user, deal.contact, deal.contactNumber, deal.contactRecord)] as const),
    ]);
}

/** The records with these ids as rows, in the ids' order, with the fields that were asked for; one deleted meanwhile is left out. */
export async function presentRows(module: CountedModule, ids: readonly string[], { user, clock, records }: Pick<Asked, 'user' | 'clock' | 'records'>): Promise<RecordRowDto[]> {
    if (ids.length === 0) return [];
    const unique = [...new Set(ids)];
    const [built, cells] = await Promise.all([loadBuilt(module, unique, user, clock), reportService.cells(module, records[module]?.columns ?? [], unique, user)]);
    const people = await loadPeople(
        built.map((row) => row.ownerText),
        clock.day,
    );
    const byId = new Map(built.map((row) => [row.id.toLowerCase(), row]));
    return ids.flatMap((id): RecordRowDto[] => {
        const row = byId.get(id.toLowerCase());
        if (!row) return [];
        const { ownerText, ...rest } = row;
        const added = cells.get(row.id.toLowerCase());
        return [{ ...rest, key: `${module}:${row.id}`, owner: people.ownerOf(ownerText), state: null, tone: 'plain', ...(added ? { cells: added } : {}) }];
    });
}

/** A row as its set sees it: how it stands, and the moment or day that goes by. */
export const withState = (row: RecordRowDto, stands: Pick<RecordRowDto, 'state' | 'tone'> & Partial<Pick<RecordRowDto, 'at' | 'day' | 'amount'>>): RecordRowDto => ({ ...row, ...stands });
