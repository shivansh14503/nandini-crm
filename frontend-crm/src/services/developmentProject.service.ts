import type { ApiResponse } from '../types/api.types';
import type {
    ClosingFileKey,
    DevelopmentProject,
    DevelopmentProjectComment,
    DevelopmentProjectPayload,
    DevProjectTimelineEntry,
    DevelopmentProjectVersion,
    TestResult,
    VersionFileKey,
} from '../types/developmentProject.types';
import { apiClient } from './apiClient';
import { notifyCrmUpdate } from './crmSync';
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

/** What Send version posts: file ids per file field. */
export type SendVersionPayload = { comment: string; isFinal: boolean; requirementIds: string[] } & Record<VersionFileKey, string[]>;

/** What Close Project posts: file ids per closing file field. */
export type CloseProjectPayload = { closureDate: string; finalCustomizationList: string; finalRemarks: string } & Record<ClosingFileKey, string[]>;

/** A version loop action: the saved project goes into this tab's caches and lists, as a save does. */
async function projectAction(id: string, path: string, body: object = {}): Promise<DevelopmentProject> {
    const project = (await apiClient.post<ApiResponse<DevelopmentProject>>(`${ENDPOINT}/${id}/${path}`, body)).data;
    notifyCrmUpdate(ENDPOINT, id, project);
    return project;
}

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
    // ── The version loop: each action answers the updated project ──────────────
    versions: async (id: string): Promise<DevelopmentProjectVersion[]> =>
        (await apiClient.get<ApiResponse<DevelopmentProjectVersion[]>>(`${ENDPOINT}/${id}/versions`)).data,
    comments: async (id: string): Promise<DevelopmentProjectComment[]> =>
        (await apiClient.get<ApiResponse<DevelopmentProjectComment[]>>(`${ENDPOINT}/${id}/comments`)).data,
    timeline: async (id: string): Promise<DevProjectTimelineEntry[]> =>
        (await apiClient.get<ApiResponse<DevProjectTimelineEntry[]>>(`${ENDPOINT}/${id}/timeline`)).data,
    addComment: async (id: string, body: { body: string; isQuestion?: boolean; replyToId?: string }): Promise<DevelopmentProjectComment> =>
        (await apiClient.post<ApiResponse<DevelopmentProjectComment>>(`${ENDPOINT}/${id}/comments`, body)).data,
    startDevelopment: (id: string) => projectAction(id, 'start-development'),
    sendVersion: (id: string, body: SendVersionPayload) => projectAction(id, 'versions', body),
    testVersion: (id: string, versionId: string, body: { result: TestResult; notes?: string; files: string[] }) =>
        projectAction(id, `versions/${versionId}/test`, body),
    deploy: (id: string, body: { deployedOn?: string; notes?: string }) => projectAction(id, 'deploy', body),
    hold: (id: string, reason: string) => projectAction(id, 'hold', { reason }),
    resume: (id: string) => projectAction(id, 'resume'),
    cancel: (id: string, reason: string) => projectAction(id, 'cancel', { reason }),
    // ── Closing (step 5): the creator or an admin ──────────────────────────────
    close: (id: string, body: CloseProjectPayload) => projectAction(id, 'close', body),
    reopen: (id: string, reason: string) => projectAction(id, 'reopen', { reason }),
    /** Server-side list: page, counts, export rows, ids, count and rows by id (POST /query, /summary, /export, /ids, /count, /rows). */
    ...createListQueryApi<DevelopmentProject, DevelopmentProjectListPill, DevelopmentProjectListBucket>(ENDPOINT),
};
