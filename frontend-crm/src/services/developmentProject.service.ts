import type { ApiResponse } from '../types/api.types';
import type { DevelopmentProject, DevelopmentProjectPayload } from '../types/developmentProject.types';
import { apiClient } from './apiClient';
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

const baseDevelopmentProjectService = createCrudService<DevelopmentProject, DevelopmentProjectPayload, Partial<DevelopmentProjectPayload>>(ENDPOINT);

/** A user the Developer picker offers. */
export interface DeveloperOption {
    username: string;
    fullName: string;
}

export const developmentProjectService = {
    ...baseDevelopmentProjectService,
    /**
     * The Developer picker's people: active users whose role has Send versions (Admin › Roles); `everyone` is true when
     * no role has it yet and every active user is listed instead.
     */
    developers: async (): Promise<{ developers: DeveloperOption[]; everyone: boolean }> =>
        (await apiClient.get<ApiResponse<{ developers: DeveloperOption[]; everyone: boolean }>>(`${ENDPOINT}/developers`)).data,
    /** Server-side list: page, counts, export rows, ids, count and rows by id (POST /query, /summary, /export, /ids, /count, /rows). */
    ...createListQueryApi<DevelopmentProject, DevelopmentProjectListPill, DevelopmentProjectListBucket>(ENDPOINT),
};
