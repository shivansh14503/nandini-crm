/** A ticket's emails (SVC-02): backend `GET /api/tickets/:id/emails` (modules/tickets/ticket.routes.ts). */
import { ENV } from '../config/env';
import type { ApiResponse } from '../types/api.types';
import type { TicketEmail, TicketEmailAttachment } from '../types/ticketEmail.types';
import { apiClient } from './apiClient';

export const ticketEmailService = {
    /** Oldest first, at most 200. */
    async list(ticketId: string): Promise<TicketEmail[]> {
        return (await apiClient.get<ApiResponse<TicketEmail[]>>(`/api/tickets/${encodeURIComponent(ticketId)}/emails`)).data;
    },
    /** Absolute URL of a kept file (opens with the session cookie: PDFs and pictures in the browser, others download). */
    fileUrl: (file: Pick<TicketEmailAttachment, 'url'>): string | null => (file.url ? `${ENV.API_URL}${file.url}` : null),
};
