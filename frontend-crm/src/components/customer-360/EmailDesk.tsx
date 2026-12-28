'use client';

import { useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { useQueryClient } from '@tanstack/react-query';
import { AppToast } from '@/components/common/AppToast';
import type { EmailStart } from '@/components/customer-emails/EmailComposeDialog';
import { CUSTOMER_360_KEY } from '@/hooks/queries/useCustomer360';
import { CUSTOMER_EMAIL_MODULES, type CustomerEmailModule } from '@/types/customerEmail.types';
import type { Record360 } from '@/types/customer360.types';

const EmailComposeDialog = dynamic(() => import('@/components/customer-emails/EmailComposeDialog').then((m) => m.EmailComposeDialog), { ssr: false });

/** Opens the email dialog on a record, with a subject and message to begin with. */
export type WriteEmail = (record: Record360, start?: EmailStart) => void;

const canBeEmailedFrom = (module: string): module is CustomerEmailModule => (CUSTOMER_EMAIL_MODULES as readonly string[]).includes(module);

/** Writing an email over the page: `write` opens the dialog, `desk` is where it stands, with the word that it was sent. */
export function useEmailDesk(): { write: WriteEmail; desk: ReactNode } {
    const queryClient = useQueryClient();
    const [mail, setMail] = useState<{ module: CustomerEmailModule; id: string; start?: EmailStart } | null>(null);
    const [sent, setSent] = useState<string | null>(null);
    return {
        write: ({ module, id }, start) => {
            if (canBeEmailedFrom(module)) setMail({ module, id, start });
        },
        desk: (
            <>
                {mail && (
                    <EmailComposeDialog
                        module={mail.module}
                        recordId={mail.id}
                        start={mail.start}
                        onClose={() => setMail(null)}
                        onSent={(message) => {
                            setMail(null);
                            setSent(message);
                            void queryClient.invalidateQueries({ queryKey: CUSTOMER_360_KEY });
                        }}
                    />
                )}
                <AppToast open={sent !== null} message={sent ?? ''} onClose={() => setSent(null)} />
            </>
        ),
    };
}
