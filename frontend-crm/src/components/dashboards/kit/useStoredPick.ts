import { useSyncExternalStore } from 'react';

/** What was picked on a dashboard and is remembered on this device: the figure a chart shows, how it is drawn. */

const keyOf = (name: string) => `crm:dashboard:${name}`;
const listeners = new Set<() => void>();
/** Picks storage refused to keep: they last for this visit. */
const unsaved = new Map<string, string>();

function read(name: string): string | null {
    const kept = unsaved.get(name);
    if (kept !== undefined) return kept;
    try {
        return window.localStorage.getItem(keyOf(name));
    } catch {
        return null;
    }
}

function write(name: string, value: string): void {
    try {
        window.localStorage.setItem(keyOf(name), value);
        unsaved.delete(name);
    } catch {
        unsaved.set(name, value);
    }
    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    // Another tab picked something else.
    window.addEventListener('storage', listener);
    return () => {
        listeners.delete(listener);
        window.removeEventListener('storage', listener);
    };
}

/** A pick among `options`; the first of them until something is picked, or when what was picked isn't offered any more. */
export function useStoredPick<K extends string>(name: string, options: readonly K[]): [K, (next: K) => void] {
    const stored = useSyncExternalStore(
        subscribe,
        () => read(name),
        () => null,
    );
    return [options.find((option) => option === stored) ?? options[0], (next) => write(name, next)];
}
