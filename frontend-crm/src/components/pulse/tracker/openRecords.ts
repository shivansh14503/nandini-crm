import { useEffect } from 'react';
import type { OpenRecord } from '@/types/pulse.types';

/**
 * The records open in drawers on top of the page, the last one opened on top: what the person looks at, which the
 * address bar doesn't say (Pulse, CRM-686).
 */
const open = new Map<symbol, OpenRecord>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

export const topRecord = (): OpenRecord | null => [...open.values()].at(-1) ?? null;

/** Calls `listener` whenever another record is on top; returns the unsubscribe function. */
export function subscribeOpenRecords(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** Says that a drawer shows a record, for as long as it does; null while it is closed. */
export function useOpenRecord(module: string | undefined, id: string | undefined): void {
    useEffect(() => {
        if (!module || !id) return;
        const key = Symbol();
        open.set(key, { module, id });
        changed();
        return () => {
            open.delete(key);
            changed();
        };
    }, [module, id]);
}
