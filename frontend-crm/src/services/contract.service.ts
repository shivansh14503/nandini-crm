import type { Contract, ContractFormData } from '../types/contract.types';
import { createCrudService } from './base.service';
import { createListQueryApi, type ListQuery, type ListSummary, type ListSummaryQuery } from './listQuery.service';

/** Quick view pill of the Contracts list (`'all'` = none). */
export type ContractListPill = 'my_contracts' | 'expiring_soon';
/** The Contracts list has no built-in bucket cards: its status cards are the default scorecard (`card`). */
export type ContractListBucket = never;
export type ContractListQuery = ListQuery<ContractListPill, ContractListBucket>;
export type ContractListSummaryQuery = ListSummaryQuery<ContractListPill>;
export type ContractListSummary = ListSummary<ContractListPill>;

const baseContractService = createCrudService<Contract, ContractFormData, Partial<ContractFormData>>('/api/contracts');

export const contractService = {
    ...baseContractService,
    /** Server-side list: page, counts, export rows, ids, count and rows by id (POST /query, /summary, /export, /ids, /count, /rows). */
    ...createListQueryApi<Contract, ContractListPill, ContractListBucket>('/api/contracts'),
};
