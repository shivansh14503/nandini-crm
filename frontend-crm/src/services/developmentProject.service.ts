import type { DevelopmentProject, DevelopmentProjectFormData } from '../types/developmentProject.types';
import { createCrudService } from './base.service';
import { createListQueryApi, type ListQuery, type ListSummary, type ListSummaryQuery } from './listQuery.service';

/** Quick view pill of the Development Projects list (`'all'` = none). */
export type DevelopmentProjectListPill = 'my_projects' | 'overdue';
/** Built-in cards: Running, Pending Testing, Pending Developer Reply, Closed. */
export type DevelopmentProjectListBucket = 'running' | 'pending_testing' | 'pending_developer' | 'closed';
export type DevelopmentProjectListQuery = ListQuery<DevelopmentProjectListPill, DevelopmentProjectListBucket>;
export type DevelopmentProjectListSummaryQuery = ListSummaryQuery<DevelopmentProjectListPill>;
export type DevelopmentProjectListSummary = ListSummary<DevelopmentProjectListPill>;

const ENDPOINT = '/api/development-projects';

const baseDevelopmentProjectService = createCrudService<DevelopmentProject, DevelopmentProjectFormData, Partial<DevelopmentProjectFormData>>(ENDPOINT);

export const developmentProjectService = {
    ...baseDevelopmentProjectService,
    /** Server-side list: page, counts, export rows, ids, count and rows by id (POST /query, /summary, /export, /ids, /count, /rows). */
    ...createListQueryApi<DevelopmentProject, DevelopmentProjectListPill, DevelopmentProjectListBucket>(ENDPOINT),
};
