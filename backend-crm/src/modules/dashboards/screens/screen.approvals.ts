import { prisma } from '../../../config/prisma.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { loadApprovals } from '../../approvals/approval.setting.js';
import { userNames } from '../../shared/userNames.js';
import type { Asked } from './screen.context.js';
import { loadPeople } from './screen.people.js';
import { joinParts } from './screen.rows.js';
import type { RecordRowDto } from './screen.types.js';

/** Approvals listed at most, as many as a list can be told to show; the count still counts them all. */
const APPROVALS_READ = 50;

/** The requests that wait for the viewer's own decision, as the Approvals page lists them. */
export interface WaitingApprovals {
    count: number;
    /** The longest waiting first. */
    rows: RecordRowDto[];
}

/** "Waiting on me" of the Approvals page; null while approvals are switched off (Admin › Approvals). */
export async function waitingApprovals({ user, clock }: Pick<Asked, 'user' | 'clock'>): Promise<WaitingApprovals | null> {
    if (!(await loadApprovals()).enabled) return null;
    const where: Prisma.ApprovalRequestWhereInput = { status: 'pending', tasks: { some: { approver: user.username, status: 'waiting' } } };
    const [count, requests, people] = await Promise.all([
        prisma.approvalRequest.count({ where }),
        prisma.approvalRequest.findMany({
            where,
            select: { id: true, recordLabel: true, processName: true, submittedBy: true, stepStartedAt: true },
            orderBy: [{ stepStartedAt: 'asc' }, { id: 'asc' }],
            take: APPROVALS_READ,
        }),
        loadPeople([user.username], clock.day),
    ]);
    const nameOf = await userNames(requests.map((request) => request.submittedBy));
    // Each waits for the viewer, whoever asked for it.
    const owner = people.get(user.username);
    return {
        count,
        rows: requests.map((request) => ({
            key: `approvals:${request.id}`,
            module: 'approvals',
            id: request.id,
            title: request.recordLabel,
            detail: joinParts(request.processName, `from ${nameOf.get(request.submittedBy.toLowerCase()) ?? request.submittedBy}`),
            type: null,
            owner,
            amount: null,
            at: request.stepStartedAt.toISOString(),
            day: null,
            state: 'waits',
            tone: 'plain',
            contact: null,
            actions: ['review'],
        })),
    };
}
