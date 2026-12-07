import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PublicWebFormRoute } from '@/components/web-forms/PublicWebFormPage';
import { APP_CONFIG } from '@/config/constants';

/**
 * /web-forms/<slug>: a public web form (SAL-05). No sign-in and no app shell; it calls only the public web form API.
 * Other sites may show it in an iframe (Admin › Web Forms › Embed code, `?embed=1`). Not indexed by search engines.
 */
export const metadata: Metadata = {
    title: `Contact us · ${APP_CONFIG.companyName}`,
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
};

export default function WebFormPage() {
    return (
        <Suspense fallback={null}>
            <PublicWebFormRoute />
        </Suspense>
    );
}
