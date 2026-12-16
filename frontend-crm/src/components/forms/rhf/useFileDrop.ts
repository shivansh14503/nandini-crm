'use client';

import { useRef, useState, type DragEvent } from 'react';

/** True when the drag carries files from the computer (not text or an element dragged inside the page). */
export function dragHasFiles(e: { dataTransfer: DataTransfer | null }): boolean {
    return Array.from(e.dataTransfer?.types ?? []).includes('Files');
}

export interface FileDropProps {
    onDragEnter: (e: DragEvent<HTMLElement>) => void;
    onDragOver: (e: DragEvent<HTMLElement>) => void;
    onDragLeave: (e: DragEvent<HTMLElement>) => void;
    onDrop: (e: DragEvent<HTMLElement>) => void;
}

/**
 * Makes an element take files dropped from the computer (CRM-551). Spread `dropProps` on the element; `dragging` is
 * true while files are held over it (also over its children, which fire their own enter / leave events).
 *
 * The browser's own handling of the drop (opening or downloading the file) is always stopped over the element, also
 * while it is `disabled`; then the drop does nothing. Drags that carry no files (text, rows being reordered) are left
 * alone. Anywhere else on the page `PreventFileDropNavigation` stops the browser from opening a dropped file.
 */
export function useFileDrop(onFiles: (files: FileList) => void, disabled = false): { dragging: boolean; dropProps: FileDropProps } {
    const [dragging, setDragging] = useState(false);
    const depth = useRef(0);

    const dropProps: FileDropProps = {
        onDragEnter: (e) => {
            if (!dragHasFiles(e)) return;
            e.preventDefault();
            if (disabled) return;
            depth.current += 1;
            setDragging(true);
        },
        onDragOver: (e) => {
            if (!dragHasFiles(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
        },
        onDragLeave: (e) => {
            if (!dragHasFiles(e)) return;
            depth.current = Math.max(0, depth.current - 1);
            if (depth.current === 0) setDragging(false);
        },
        onDrop: (e) => {
            if (!dragHasFiles(e)) return;
            e.preventDefault();
            e.stopPropagation();
            depth.current = 0;
            setDragging(false);
            if (!disabled && e.dataTransfer.files.length) onFiles(e.dataTransfer.files);
        },
    };

    return { dragging, dropProps };
}
