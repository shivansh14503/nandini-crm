import { Router, type Request, type Response } from 'express';
import { prisma } from '../../config/prisma.js';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { isMailConfigured } from '../../services/mail.service.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { pushKeys } from '../push/push.keys.js';
import { NOTIFICATION_TYPES } from './notification.catalog.js';

/**
 * /api/admin/notifications (Channels and integrations admin area) — Admin › Notifications (admin plan COM-02, Jira
 * CRM-338). The company's choices per type are the setting `notifications.center` (`/api/admin/settings/notifications.center`).
 *   GET / → { types: [{ kind, group, label, description, recipients, email: switch | own | none, emailNote, emailHref,
 *           userChoiceDefault }] (catalog order), roles: [{ id, name }] (for "Also notify"), push: { available, reason,
 *           source: env | generated | null }, mail: { ready } }
 */
const router = Router();

router.use(authenticate, requireAdminArea('channels'));

router.get('/', async (_req: Request, res: Response) => {
    const [roles, push] = await Promise.all([prisma.role.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }), pushKeys()]);
    sendSuccess(res, {
        types: NOTIFICATION_TYPES,
        roles,
        push: { available: Boolean(push.keys), reason: push.reason, source: push.keys?.source ?? null },
        mail: { ready: isMailConfigured() },
    });
});

export default router;
