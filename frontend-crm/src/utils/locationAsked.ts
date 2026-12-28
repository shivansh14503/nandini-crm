/**
 * Whether a person was asked for their location in this browser since they last signed in here (CRM-739). Signing in
 * forgets it (AuthContext); nothing else does, so whatever they answered, they aren't asked again before.
 */

/** One per person: two people can use one computer after each other. */
const KEY = 'crm.location.asked.';

export function wasLocationAsked(userId: number): boolean {
    try {
        return window.localStorage.getItem(KEY + userId) !== null;
    } catch {
        // No storage: nobody could be told apart from who was asked, and asking on every page is worse than not asking.
        return true;
    }
}

export function setLocationAsked(userId: number, asked: boolean): void {
    try {
        if (asked) window.localStorage.setItem(KEY + userId, '1');
        else window.localStorage.removeItem(KEY + userId);
    } catch {
        // See wasLocationAsked.
    }
}
