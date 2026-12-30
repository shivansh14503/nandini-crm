/**
 * Whether a person answered the message about their location in this browser (CRM-751). Kept for good, so signing in again
 * doesn't bring it back, whatever they answered.
 */

/** One per person: two people can use one computer after each other. */
const KEY = 'crm.location.asked.';

export function wasAsked(userId: number): boolean {
    try {
        return window.localStorage.getItem(KEY + userId) !== null;
    } catch {
        // No storage: nobody could be told apart from who was asked, and asking on every page is worse than not asking.
        return true;
    }
}

export function rememberAsked(userId: number): void {
    try {
        window.localStorage.setItem(KEY + userId, '1');
    } catch {
        // See wasAsked.
    }
}
