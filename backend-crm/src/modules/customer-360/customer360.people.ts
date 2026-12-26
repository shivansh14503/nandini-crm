import { prisma } from '../../config/prisma.js';
import { daysBetween } from '../../utils/zonedTime.js';
import type { People } from '../dashboards/screens/screen.people.js';
import { canEditRecord } from '../shared/recordEditAccess.js';
import { QUIET_DAYS } from './customer360.health.js';
import { opens, recordsOf, type Customer } from './customer360.scope.js';
import { talkOf, type FoundTalk } from './customer360.talk.js';
import type { Contact360 } from './customer360.types.js';

/** The people at the customer: the main one first, then whom we talked with last; who left the job stands at the end. */

const LEFT = 'yes';

export interface FoundContact {
    id: string;
    name: string;
    designation: string | null;
    isPrimaryContact: boolean;
    leftJob: string;
    doNotCall: boolean;
    mobile: string;
    assignedTo: string;
    createdBy: string;
    emailAddress: { isOptedOut: boolean }[];
}

export async function findContacts(customer: Customer): Promise<FoundContact[] | null> {
    if (!opens(customer, 'contacts')) return null;
    return prisma.contact.findMany({
        where: recordsOf(customer, 'contacts'),
        select: { id: true, name: true, designation: true, isPrimaryContact: true, leftJob: true, doNotCall: true, mobile: true, assignedTo: true, createdBy: true, emailAddress: { select: { isOptedOut: true } } },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
}

export function contactsOf(found: readonly FoundContact[], talks: ReadonlyMap<string, FoundTalk>, people: Pick<People, 'ownerOf'>, { user, clock }: Pick<Customer, 'user' | 'clock'>): Contact360[] {
    return found
        .map((row): Contact360 => {
            const left = row.leftJob.trim().toLowerCase() === LEFT;
            const main = row.isPrimaryContact && !left;
            const talk = talkOf(talks.get(row.id), people, clock);
            return {
                id: row.id,
                name: row.name,
                designation: row.designation?.trim() || null,
                main,
                left,
                phone: left || row.doNotCall ? null : row.mobile.trim() || null,
                canEmail: !left && row.emailAddress.some(({ isOptedOut }) => !isOptedOut) && canEditRecord(user, 'contacts', row),
                talk,
                quiet: main && talk !== null && daysBetween(talk.day, clock.day) >= QUIET_DAYS,
            };
        })
        .sort((a, b) => Number(a.left) - Number(b.left) || Number(b.main) - Number(a.main) || (b.talk?.at ?? '').localeCompare(a.talk?.at ?? ''));
}
