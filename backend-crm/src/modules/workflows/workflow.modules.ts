import { prisma } from '../../config/prisma.js';
import { devProjectListQueries } from '../development-projects/devProject.listQuery.js';
import { devProjectService } from '../development-projects/devProject.service.js';
import { MASS_MODULES, type MassModuleInfo } from '../mass-actions/massAction.modules.js';
import { MASS_RUNTIME, type MassModuleRuntime } from '../mass-actions/massAction.registry.js';
import type { MassRecordService } from '../mass-actions/massAction.runner.js';
import { subOpportunityListQueries } from '../sub-opportunities/subOpportunity.listQuery.js';
import { subOpportunityService } from '../sub-opportunities/subOpportunity.service.js';
import type { WorkflowModule } from './workflow.constants.js';

/**
 * What the workflow engine knows of each module it watches: the Mass Update modules' own entries, plus development
 * projects (CRM-638) and sub-opportunities (CRM-640), which a mass update doesn't offer but a workflow does.
 */
export type WorkflowModuleInfo = Omit<MassModuleInfo, 'key'> & {
    key: WorkflowModule;
    /**
     * Its Assigned To is its parent's (a sub-opportunity's is the opportunity's): the owner gets notifications and
     * emails, but a rule can't change it ("Change the owner", "Owner changed").
     */
    ownerFromParent?: boolean;
};

export const WORKFLOW_MODULE_INFO: Readonly<Record<WorkflowModule, WorkflowModuleInfo>> = {
    ...MASS_MODULES,
    'development-projects': {
        key: 'development-projects',
        permission: 'development-projects',
        entityType: 'DevelopmentProject',
        singular: 'development project',
        plural: 'development projects',
        codeKey: 'projectNumber',
        hasOwner: true,
        endpoint: '/api/development-projects',
    },
    'sub-opportunities': {
        key: 'sub-opportunities',
        permission: 'opportunities',
        entityType: 'SubOpportunity',
        singular: 'sub-opportunity',
        plural: 'sub-opportunities',
        codeKey: 'subOpportunityCode',
        hasOwner: true,
        ownerFromParent: true,
        endpoint: '/api/sub-opportunities',
    },
};

/** Whether a rule may change the module's owner (its own Assigned To). */
export const ownerSettable = (module: WorkflowModule): boolean => WORKFLOW_MODULE_INFO[module].hasOwner && !WORKFLOW_MODULE_INFO[module].ownerFromParent;

/** A module's list engine (record selection, condition trees) and the service calls a rule makes (read, save). */
export interface WorkflowModuleRuntime {
    queries: MassModuleRuntime['queries'];
    service: Pick<MassRecordService, 'getById' | 'update'>;
    /** The id of the record with this number, for a module whose number isn't one of its list fields (null: none). */
    idByCode?: (code: string) => Promise<string | null>;
    /** A deleted record for "Deleted" rules, for a module whose own row lacks what they read (none: its stored row). */
    deletedRecord?: (id: string) => Promise<Record<string, unknown> | null>;
}

/** A live sub-opportunity by its number (`OPP-0042-S1`); its number isn't one of its report fields. */
async function subOpportunityIdByCode(code: string): Promise<string | null> {
    const row = await prisma.subOpportunity.findFirst({ where: { subOpportunityCode: code, isDeleted: false, opportunity: { isDeleted: false } }, select: { id: true } });
    return row?.id ?? null;
}

/** Each module's list engine (record selection, condition trees) and its service (every write a rule makes). */
export const WORKFLOW_RUNTIME: Readonly<Record<WorkflowModule, WorkflowModuleRuntime>> = {
    ...MASS_RUNTIME,
    'development-projects': { queries: devProjectListQueries, service: devProjectService },
    // Read with the parent's organization and contact ids, which its conditions and texts reach (CRM-640).
    'sub-opportunities': {
        queries: subOpportunityListQueries,
        service: { getById: subOpportunityService.getForRules, update: subOpportunityService.update },
        idByCode: subOpportunityIdByCode,
        // Its owner is its opportunity's, not on its own row.
        deletedRecord: subOpportunityService.deletedForRules,
    },
};
