/**
 * Closes something that costs memory to keep (the PDF browser: several Chromium processes) once nobody has used it
 * for `idleMs` (CRM-769). Everything that uses it runs inside `use`, so it is never closed under a user, and the wait
 * starts again each time the last user finishes. `idleMs` 0 keeps it open for good.
 *
 * The timer never holds the process open (`unref`), and `close` must not throw.
 */
export class IdleClose {
    private users = 0;
    private timer: NodeJS.Timeout | null = null;
    private stopped = false;
    private readonly idleMs: number;
    private readonly close: () => void;

    constructor(idleMs: number, close: () => void) {
        this.idleMs = Math.max(0, Math.trunc(idleMs));
        this.close = close;
    }

    /** Runs `work` as a user: nothing is closed while any user is running or waiting. */
    async use<T>(work: () => Promise<T>): Promise<T> {
        this.users++;
        this.cancel();
        try {
            return await work();
        } finally {
            this.users--;
            if (this.users === 0) this.arm();
        }
    }

    /** No more closing (the process is shutting down and closes it itself). */
    stop(): void {
        this.stopped = true;
        this.cancel();
    }

    private cancel(): void {
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
    }

    private arm(): void {
        if (this.idleMs === 0 || this.stopped) return;
        this.timer = setTimeout(() => {
            this.timer = null;
            if (this.users === 0 && !this.stopped) this.close();
        }, this.idleMs);
        this.timer.unref();
    }
}
