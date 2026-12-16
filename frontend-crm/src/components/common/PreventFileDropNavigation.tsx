'use client';

import { useEffect } from 'react';
import { dragHasFiles } from '@/components/forms/rhf/useFileDrop';

/**
 * App-wide guard (CRM-551): a file dropped anywhere that is not a drop zone must not make the browser open or download
 * it, which would leave the page and lose a form being filled. Drop zones (`useFileDrop`, the import dropzone) handle
 * their drops first and mark them handled; everything else is refused here with the "no drop" cursor. Native file
 * inputs keep their own drop. Mounted once in the root layout; renders nothing.
 */
export function PreventFileDropNavigation() {
    useEffect(() => {
        const refuse = (e: DragEvent) => {
            if (e.defaultPrevented || !dragHasFiles(e)) return;
            if (e.target instanceof HTMLInputElement && e.target.type === 'file') return;
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
        };
        window.addEventListener('dragover', refuse);
        window.addEventListener('drop', refuse);
        return () => {
            window.removeEventListener('dragover', refuse);
            window.removeEventListener('drop', refuse);
        };
    }, []);
    return null;
}
