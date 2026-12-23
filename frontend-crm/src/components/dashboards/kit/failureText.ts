import { ApiClientError } from '@/services/apiClient';

/** Why something couldn't be read or done: the server's own words when it refused, one plain line when it broke. */
export function failureText(error: unknown, otherwise: string): string {
    const status = error instanceof ApiClientError ? (error.status ?? 0) : 0;
    return status >= 400 && status < 500 ? (error as ApiClientError).message : otherwise;
}
