'use client';

import React, { useSyncExternalStore } from 'react';
import { AppToast } from './AppToast';

// Failures reported and failures the user has seen: the toast shows while the first is ahead of the second.
let reported = 0;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/**
 * Says that a part of the app loaded on demand (a drawer, a dialog) couldn't be fetched. The notice is shown by
 * `CodeLoadNotice` in the root layout, because the piece that asked has usually closed (and unmounted) by then.
 */
export function reportCodeLoadFailed(): void {
    reported += 1;
    listeners.forEach((listener) => listener());
}

/** Mounted once in the root layout: the toast for `reportCodeLoadFailed`. */
export function CodeLoadNotice() {
    const count = useSyncExternalStore(
        subscribe,
        () => reported,
        () => 0
    );
    const [seen, setSeen] = React.useState(0);
    return (
        <AppToast
            open={count > seen}
            severity="error"
            autoHideDuration={6000}
            message="Couldn't load this part of the app. Check your connection, or refresh the page, and try again."
            onClose={() => setSeen(count)}
        />
    );
}
