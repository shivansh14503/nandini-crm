'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { adminPageForPath } from '@/config/adminPages';
import { recordRecentAdminPage } from '@/utils/adminRecentPages';

/**
 * Remembers each admin page this browser opens, however it was reached (admin home, menu, link, address bar), for the
 * admin home's "Recently opened" row. Mounted once in the root layout; renders nothing.
 */
export function AdminRecentPagesTracker() {
    const pathname = usePathname();
    useEffect(() => {
        if (!pathname?.startsWith('/admin/')) return;
        const page = adminPageForPath(pathname);
        if (page) recordRecentAdminPage(page.key);
    }, [pathname]);
    return null;
}
