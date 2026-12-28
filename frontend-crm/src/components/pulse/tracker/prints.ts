import { pulseService } from '@/services/pulse.service';
import { topRecord } from './openRecords';
import { isPublicPage } from './publicPages';

/** The same page printed again within this is the same print: another printer, other margins. */
const AGAIN_MS = 60_000;

/**
 * Tells the server that the browser's Print window was opened on a page (Pulse, CRM-731), until it is stopped. A record's
 * PDF is printed in a frame of its own, which isn't heard here: the server knows of the PDF.
 */
export function watchPrints(): () => void {
    let last = { place: '', at: 0 };
    const onPrint = () => {
        const page = window.location.pathname;
        if (isPublicPage(page)) return;
        const record = topRecord();
        const place = `${page} ${record ? `${record.module}/${record.id}` : ''}`;
        const now = Date.now();
        if (place === last.place && now - last.at < AGAIN_MS) return;
        last = { place, at: now };
        // Offline or the server restarts: the page is printed all the same.
        void pulseService.print({ page, record }).catch(() => undefined);
    };
    window.addEventListener('beforeprint', onPrint);
    return () => window.removeEventListener('beforeprint', onPrint);
}
