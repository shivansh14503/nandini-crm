import { useQuery } from '@tanstack/react-query';
import { ticketEmailService } from '@/services/ticketEmail.service';

/** The emails of a ticket's support mailbox thread (SVC-02), oldest first. */
export function useTicketEmails(ticketId: string, enabled = true) {
    return useQuery({ queryKey: ['ticket-emails', ticketId], queryFn: () => ticketEmailService.list(ticketId), enabled: enabled && Boolean(ticketId), staleTime: 30_000 });
}
