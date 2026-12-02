import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdminArea } from '../../middlewares/authMiddleware.js';
import { validateRequest } from '../../middlewares/validateRequest.js';
import { sendCreated, sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { roleService } from './role.service.js';
import {
    createRoleSchema,
    deleteRoleSchema,
    roleIdParamSchema,
    updateRoleSchema,
    type CreateRoleInput,
    type DeleteRoleInput,
    type UpdateRoleInput,
} from './role.validator.js';

/**
 * /api/admin/roles (Admin › Roles; roles holding the Users and security admin area). Bodies are strict (an unknown key → 400).
 *   GET    /           → RoleDto[]  (Super Admin first, then by name; with active / inactive user counts)
 *   GET    /:id        → RoleDto   404
 *   POST   /           { name, description?, adminAreas?, permissions } → 201 RoleDto   409 DUPLICATE_RECORD (name)
 *                      · 403 ADMIN_AREA_NOT_HELD (adminAreas)
 *   PATCH  /:id        { name?, description?, adminAreas?, permissions? } → RoleDto (a rename renames it on its users)
 *                      400 SYSTEM_ROLE · 400 SELF_LOCKOUT · 400 LAST_ADMIN (field adminAreas) · 403 ADMIN_AREA_NOT_HELD
 *                      · 409 DUPLICATE_RECORD · 404
 *   DELETE /:id        ?reassignTo=<role id> → { id, movedUsers }   400 ROLE_IN_USE (has users, no reassignTo) · 400 SYSTEM_ROLE
 *                      · 400 SELF_LOCKOUT · 400 LAST_ADMIN · 403 SUPER_ADMIN_ONLY (moving users to Super Admin)
 *                      · 403 ADMIN_AREA_NOT_HELD · 404
 * adminAreas (SEC-10, roles/adminAreas.ts): a list of admin area keys (empty = no admin access) or null = full admin
 * (every area, including areas added later); ticking every area saves full admin. Older clients may send `adminPanel`
 * instead (true = full admin, false = none; ignored when adminAreas is sent). RoleDto carries `adminAreas` (every key for
 * a full admin) and `fullAdmin`. An admin who isn't a full admin can only give, edit, delete or move users to roles
 * whose areas they hold themselves (403 ADMIN_AREA_NOT_HELD). SELF_LOCKOUT: the change takes away an area the actor
 * holds; LAST_ADMIN: no active full admin would be left.
 * Permissions are normalized (roles/permissions.ts): a missing value is None, Edit / Delete never exceed View.
 */
const router = Router();
router.use(authenticate, requireAdminArea('users'));

const idOf = (req: Request) => Number(req.params.id);

router.get('/', async (_req: Request, res: Response) => {
    sendSuccess(res, await roleService.list());
});

router.get('/:id', validateRequest({ params: roleIdParamSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await roleService.get(idOf(req)));
});

router.post('/', validateRequest({ body: createRoleSchema }), async (req: Request, res: Response) => {
    sendCreated(res, await roleService.create(requireUser(req), req.body as CreateRoleInput), 'Role created');
});

router.patch('/:id', validateRequest({ params: roleIdParamSchema, body: updateRoleSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await roleService.update(requireUser(req), idOf(req), req.body as UpdateRoleInput), 'Role saved');
});

router.delete('/:id', validateRequest({ params: roleIdParamSchema, query: deleteRoleSchema }), async (req: Request, res: Response) => {
    sendSuccess(res, await roleService.remove(requireUser(req), idOf(req), req.query as DeleteRoleInput), 'Role deleted');
});

export default router;
