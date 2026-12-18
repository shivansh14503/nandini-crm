import { devProjectListQueries } from '../development-projects/devProject.listQuery.js';
import { devProjectService } from '../development-projects/devProject.service.js';
import { MASS_MODULES, type MassModuleInfo } from '../mass-actions/massAction.modules.js';
import { MASS_RUNTIME, type MassModuleRuntime } from '../mass-actions/massAction.registry.js';
import type { WorkflowModule } from './workflow.constants.js';

/**
 * What the workflow engine knows of each module it watches: the Mass Update modules' own entries, plus development
 * projects (CRM-638), which a mass update doesn't offer but a workflow does.
 */
export type WorkflowModuleInfo = Omit<MassModuleInfo, 'key'> & { key: WorkflowModule };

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
};

/** Each module's list engine (record selection, condition trees) and its service (every write a rule makes). */
export const WORKFLOW_RUNTIME: Readonly<Record<WorkflowModule, MassModuleRuntime>> = {
    ...MASS_RUNTIME,
    'development-projects': { queries: devProjectListQueries, service: devProjectService },
};
