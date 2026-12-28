"use client";

import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { authService } from '../services/auth.service';
import { ApiClientError, setSessionOnHold, subscribeApiErrors } from '../services/apiClient';
import type { AcceptSetPasswordLinkPayload, User, LoginPayload } from '../types/auth.types';
import { setLocationAsked } from '../utils/locationAsked';
import { hasUnsavedWork, subscribeUnsavedWork } from '../utils/unsavedWork';
import { claimQueryCache, clearQueryCache, switchQueryCacheOwner } from '../lib/queryPersistence';
import { notifyIdentitySwitch, subscribeIdentitySwitch } from '../services/crmSync';
import { ROUTES } from '../config/constants';

interface AuthContextType {
    user: User | null;
    loading: boolean;
    error: string | null;
    isAuthenticated: boolean;
    /**
     * True after the user signed out with Sign out (until they sign in again). Page guards (`useRequireAuth`) then go
     * to plain `/login`; a session that ended on its own (expired, revoked: any API 401) returns to the page via `?next=`.
     */
    signedOutByUser: boolean;
    /**
     * True when the session ended mid-session (any API 401) while unsaved edits were on screen (`hasUnsavedWork`). The
     * user stays set, so the page and its draft stay mounted, and SessionExpiredDialog asks them to sign in again
     * (`reauthenticate` clears it) or to discard the edits (`endExpiredSession`). Signing in as the same user from
     * another tab clears it too, and so does the unsaved work going away (it then falls back to /login?next=). Also set
     * when another tab switched this browser to someone else ("Sign in as" or back) while edits were on screen: the
     * draft is never saved as the other identity. While it is set, apiClient refuses every request but the sign-in and
     * the session check (`setSessionOnHold`).
     */
    sessionExpired: boolean;
    /**
     * Gives up on an expired session's unsaved edits: signs out here, so the page guard goes to /login?next=. When the
     * hold came from another tab switching this browser to someone else, reloads the page as them instead.
     */
    endExpiredSession: () => void;
    /**
     * Signs the expired session's user in again (SessionExpiredDialog); the page carries on (cached data is refetched).
     * Rejects on a wrong password, or after signing out here when the account that answered is not the expired one.
     */
    reauthenticate: (password: string) => Promise<void>;
    /**
     * Signs in and returns the signed-in user. Rejects with PasswordExpiredError (no session) when the password has
     * expired: the sign-in page then opens /set-password with its token.
     */
    login: (credentials: LoginPayload) => Promise<User>;
    /** Sets the password from an emailed link (/set-password) and signs in, like `login`. */
    setPasswordFromLink: (payload: AcceptSetPasswordLinkPayload) => Promise<User>;
    /** Signs out; while signed in as someone else ("Sign in as") it returns to the admin's account instead. */
    logout: () => Promise<void>;
    /**
     * "Sign in as" (SEC-11c, Admin › Users): this browser's session becomes the user's (an hour at most). Every cached
     * query and store is dropped, the other tabs are told, and the app reloads on the dashboard as them. Rejects with
     * the API's reason (own account, inactive, Invited, not allowed to manage them, session store down).
     */
    startImpersonation: (userId: number) => Promise<void>;
    /**
     * Ends "Sign in as": back to the admin's own session, with the same reset, on Admin › Users. When the admin's
     * session has ended meanwhile (401), this browser is signed out instead. Both refuse (reject, nothing changes) while
     * the page holds unsaved edits.
     */
    stopImpersonation: () => Promise<void>;
    /** Re-reads the user from GET /api/auth/me; only a 401 signs the user out (other errors keep the current user). */
    refreshUser: () => Promise<void>;
    /**
     * Re-reads only what the signed-in user's role allows, so an admin's change to their role reaches a tab that is
     * already open (CRM-706). Nothing re-renders while it is the same; a failed read keeps what is there.
     */
    refreshAccess: () => Promise<void>;
    /** Merges fields the app already has (a saved name or photo) into the signed-in user, without a request. */
    updateUser: (patch: Partial<User>) => void;
    clearError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Remembers (per browser) that this user was signed in, so a failed session check on reload can be told apart
// from a first visit and surfaced as "session expired" on the login page.
const HAD_SESSION_KEY = 'crm.hadSession';
export const SESSION_EXPIRED_KEY = 'crm.sessionExpired';

/** The right password, but it has expired (SEC-01): no session; `setPasswordToken` opens /set-password (15 minutes). */
export class PasswordExpiredError extends Error {
    constructor(
        readonly setPasswordToken: string,
        message = 'Your password has expired. Choose a new one.',
    ) {
        super(message);
        this.name = 'PasswordExpiredError';
    }
}
/** API error code (401) of a wrong username or password at sign-in: not a session that ended. */
const INVALID_CREDENTIALS = 'INVALID_CREDENTIALS';

function safeStorage(op: () => void) {
    try {
        op();
    } catch {
        // Storage can be blocked (private mode); the message is a nicety, never required.
    }
}

const markSignedIn = () => safeStorage(() => window.localStorage.setItem(HAD_SESSION_KEY, '1'));
const markSignedOut = () => safeStorage(() => window.localStorage.removeItem(HAD_SESSION_KEY));
const markExpiredIfHadSession = () =>
    safeStorage(() => {
        if (window.localStorage.getItem(HAD_SESSION_KEY)) {
            window.sessionStorage.setItem(SESSION_EXPIRED_KEY, '1');
            window.localStorage.removeItem(HAD_SESSION_KEY);
        }
    });

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const queryClient = useQueryClient();
    const [user, setUser] = useState<User | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);
    const [signedOutByUser, setSignedOutByUser] = useState(false);
    const [sessionExpired, setSessionExpired] = useState(false);
    // Read by the app-wide 401 listener, which is subscribed once.
    const userRef = useRef<User | null>(null);
    const sessionExpiredRef = useRef(false);
    // While this tab is held because another tab switched the browser to someone else ("Sign in as" or back): who the
    // shared cookie signs in as now. Giving up the draft then reloads as them instead of signing out.
    const switchedToRef = useRef<number | null>(null);
    useEffect(() => {
        userRef.current = user;
    }, [user]);

    const setExpired = useCallback((value: boolean) => {
        sessionExpiredRef.current = value;
        if (!value) switchedToRef.current = null;
        // Synchronously, so no request slips out (or is still refused) around the state change.
        setSessionOnHold(value);
        setSessionExpired(value);
    }, []);

    /**
     * The expired session's user is signed in again (dialog or another tab): lift the hold and refetch every active
     * query, so nothing loaded before the session ended (or refused while on hold) is left on screen.
     */
    const resumeSession = useCallback(
        (signedIn: User) => {
            claimQueryCache(queryClient, signedIn.id);
            userRef.current = signedIn;
            setUser(signedIn);
            setError(null);
            setSignedOutByUser(false);
            setExpired(false);
            markSignedIn();
            void queryClient.invalidateQueries();
        },
        [queryClient, setExpired],
    );

    const clearSession = useCallback(() => {
        userRef.current = null;
        setUser(null);
        setExpired(false);
        markExpiredIfHadSession();
    }, [setExpired]);

    /**
     * Gives up a held session's draft (SessionExpiredDialog's Discard, or the unsaved work going away): signs out here,
     * or, when another tab switched this browser to someone else meanwhile, reloads the page as them (nothing held in
     * memory for the previous identity survives a reload).
     */
    const endHeldSession = useCallback(() => {
        const switchedTo = switchedToRef.current;
        if (switchedTo === null) {
            clearSession();
            return;
        }
        switchQueryCacheOwner(queryClient, switchedTo);
        window.location.reload();
    }, [clearSession, queryClient]);

    /**
     * A request was answered 401 while signed in: the session ended on its own (expired, revoked by an admin or from
     * another device, signed out in another tab). With unsaved edits on screen the page stays mounted and
     * SessionExpiredDialog asks the user to sign in again, so a background poll or a Save never throws a draft away.
     * Otherwise sign out here, so the page guard (useRequireAuth) sends the user to /login?next=<this page> with the
     * "session expired" note, and signing in brings them back. Ignored when nobody is signed in (the initial check, the
     * login page, a late 401 after Sign out) and while the dialog is already up.
     */
    const handleSessionEnded = useCallback(() => {
        if (!userRef.current || sessionExpiredRef.current) return;
        if (userRef.current.impersonator) {
            // A "Sign in as" session that ended (the hour is up, or the admin's own session ended): never the sign-in
            // dialog, which would ask for the user's password. Everything cached for them goes; plain /login.
            clearQueryCache();
            setSignedOutByUser(true);
            clearSession();
            return;
        }
        if (hasUnsavedWork()) setExpired(true);
        else clearSession();
    }, [clearSession, setExpired]);

    const clearError = useCallback(() => {
        setError(null);
    }, []);

    const refreshUser = useCallback(async () => {
        try {
            const res = await authService.getMe();
            claimQueryCache(queryClient, res.user.id);
            setUser(res.user);
            setError(null);
            markSignedIn();
        } catch (err) {
            // A 5xx, timeout or network blip says nothing about the session: keep the user signed in.
            if (err instanceof ApiClientError && err.status === 401) handleSessionEnded();
        } finally {
            setLoading(false);
        }
    }, [handleSessionEnded, queryClient]);

    const refreshAccess = useCallback(async () => {
        if (!userRef.current || sessionExpiredRef.current) return;
        try {
            const { user: fresh } = await authService.getMe();
            setUser((current) => {
                // Another identity answering (a switch in another tab) is handled by subscribeIdentitySwitch.
                if (!current || current.id !== fresh.id) return current;
                if (current.role === fresh.role && JSON.stringify(current.access) === JSON.stringify(fresh.access)) return current;
                return { ...current, role: fresh.role, access: fresh.access };
            });
        } catch {
            // A 401 is handled app-wide (subscribeApiErrors); anything else says nothing about the role.
        }
    }, []);

    const updateUser = useCallback((patch: Partial<User>) => {
        setUser((current) => (current ? { ...current, ...patch } : current));
    }, []);

    // Any request answered 401 means the session ended on its own: see handleSessionEnded. A wrong password at sign-in
    // (401 INVALID_CREDENTIALS) is not a session ending. After an explicit Sign out the user is already gone, so a late
    // 401 neither shows the note nor adds `?next=`.
    useEffect(
        () =>
            subscribeApiErrors((err) => {
                if (err.status === 401 && err.details?.code !== INVALID_CREDENTIALS) handleSessionEnded();
            }),
        [handleSessionEnded],
    );

    // Signed in again from another tab while the dialog is up (the session is a shared cookie): when this tab is
    // looked at again, check the session and carry on with the draft. Only for the same user; anyone else must sign
    // in here (or discard), so one person's draft is never saved under another person's account.
    useEffect(() => {
        if (!sessionExpired) return;
        let cancelled = false;
        const check = () => {
            if (document.visibilityState !== 'visible') return;
            authService
                .getMe()
                .then((res) => {
                    if (cancelled || !sessionExpiredRef.current || res.user.id !== userRef.current?.id) return;
                    resumeSession(res.user);
                })
                .catch(() => {
                    // Still signed out: the dialog stays.
                });
        };
        window.addEventListener('focus', check);
        document.addEventListener('visibilitychange', check);
        return () => {
            cancelled = true;
            window.removeEventListener('focus', check);
            document.removeEventListener('visibilitychange', check);
        };
    }, [sessionExpired, resumeSession]);

    // The unsaved work went away while the dialog was up (the browser's Back button left the page, or the page's own
    // "Discard & Leave"): nothing is left to keep, so fall back to the normal path (/login?next=<this page>). Re-checked
    // after a tick, because a guard re-running its effect releases and holds again in the same commit.
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const unsubscribe = subscribeUnsavedWork(() => {
            if (!sessionExpiredRef.current || hasUnsavedWork()) return;
            clearTimeout(timer);
            timer = setTimeout(() => {
                if (sessionExpiredRef.current && !hasUnsavedWork()) endHeldSession();
            }, 0);
        });
        return () => {
            unsubscribe();
            clearTimeout(timer);
        };
    }, [endHeldSession]);

    useEffect(() => {
        let active = true;
        authService
            .getMe()
            .then((res) => {
                if (active) {
                    // The cached configuration (restored from this browser, CRM-158) must be this user's before
                    // anything renders for them.
                    claimQueryCache(queryClient, res.user.id);
                    setUser(res.user);
                    setError(null);
                    markSignedIn();
                }
            })
            .catch(() => {
                if (active) {
                    setUser(null);
                    markExpiredIfHadSession();
                }
            })
            .finally(() => {
                // A cancelled check (StrictMode runs this effect twice in dev) must not end loading: until the
                // live check answers, the user is still unknown and pages would redirect to /login.
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [queryClient]);

    // "Sign in as" or back (or a sign-in from the session dialog) in another tab: the shared cookie is someone else's
    // now. With unsaved edits on screen (only this tab's count: utils/unsavedWork is per tab) the page is held as for an
    // ended session, so a Save never goes out as the other identity; SessionExpiredDialog then resumes only for this
    // tab's own user, and Discard reloads as the new one. Otherwise drop everything cached and reload, so nothing held in
    // memory for the previous identity (open drawers, forms, module stores) survives. A tab already showing the dialog
    // keeps it. A message for this tab's own user changes nothing.
    useEffect(
        () =>
            subscribeIdentitySwitch((userId) => {
                const current = userRef.current;
                if (!current || userId === current.id) return;
                if (sessionExpiredRef.current || hasUnsavedWork()) {
                    switchedToRef.current = userId;
                    if (!sessionExpiredRef.current) setExpired(true);
                    return;
                }
                switchQueryCacheOwner(queryClient, userId);
                window.location.reload();
            }),
        [queryClient, setExpired],
    );

    // The login response's user has the /me shape (name and photo included), so the navbar is complete at once.
    const signedIn = (signedInUser: User) => {
        claimQueryCache(queryClient, signedInUser.id);
        setUser(signedInUser);
        setError(null);
        setSignedOutByUser(false);
        setExpired(false);
        markSignedIn();
        // Asked for their location once per sign-in, unless this browser allows it already (LocationTracker).
        setLocationAsked(signedInUser.id, false);
        return signedInUser;
    };

    const login = async (credentials: LoginPayload) => {
        const res = await authService.login(credentials);
        if ('passwordExpired' in res) throw new PasswordExpiredError(res.setPasswordToken, res.message);
        return signedIn(res.user);
    };

    // A new session for whoever the link was for: whatever was cached for an earlier user in this tab goes.
    const setPasswordFromLink = async (payload: AcceptSetPasswordLinkPayload) => {
        const res = await authService.acceptSetPasswordLink(payload);
        if (userRef.current && userRef.current.id !== res.user.id) queryClient.clear();
        return signedIn(res.user);
    };

    const reauthenticate = async (password: string): Promise<void> => {
        const expected = userRef.current;
        if (!expected || !sessionExpiredRef.current) throw new Error('There is no ended session to sign in to.');
        // Never with the other person's password: an admin signed in as someone resumes by signing in as them again.
        if (expected.impersonator) throw new Error('Sign in as them again from Admin › Users in another tab, or discard the changes.');
        const res = await authService.login({ username: expected.username, password });
        if ('passwordExpired' in res) {
            throw new Error('Your password has expired. Discard the changes and sign in again to choose a new one.');
        }
        if (res.user.id !== expected.id) {
            // Never carry one person's draft on under another person's account.
            clearSession();
            throw new Error('A different account answered, so the unsaved changes were discarded. Sign in again.');
        }
        resumeSession(res.user);
        // The sign-in replaced the shared cookie, which another tab may hold as someone else ("Sign in as"): tell them.
        notifyIdentitySwitch(res.user.id);
    };

    /**
     * The session cookie now signs in as `next` ("Sign in as" or back): drop every cached query, module store and the
     * stored copy, tell the other tabs, then load `to` afresh, so nothing held in memory for the previous user (open
     * drawers, drafts, lists) is shown to, or saved as, the other one. The user is not set here: rendering the old
     * page as the new user first would let its page guard redirect on top of the page load.
     */
    const switchIdentity = (next: User, to: string) => {
        switchQueryCacheOwner(queryClient, next.id);
        userRef.current = next;
        markSignedIn();
        notifyIdentitySwitch(next.id);
        window.location.assign(to);
    };

    /**
     * Unsaved edits on screen: refuse the switch before the cookie changes. Otherwise the page's leave prompt could keep
     * the old page open after the cookie already belongs to the other identity, and its Save would land as them.
     */
    const assertNoUnsavedWork = () => {
        if (hasUnsavedWork()) throw new Error('Save or discard the unsaved changes on this page first.');
    };

    const startImpersonation = async (userId: number) => {
        assertNoUnsavedWork();
        // Loaded on use: the users admin service is not needed by every page.
        const { userAdminService } = await import('../services/userAdmin.service');
        switchIdentity(await userAdminService.impersonate(userId), ROUTES.DASHBOARD);
    };

    const stopImpersonation = async () => {
        assertNoUnsavedWork();
        let admin: User;
        try {
            admin = await authService.returnToAccount();
        } catch (err) {
            // 400: this session is not a "Sign in as" one (any more): re-read who it is. A 401 (the admin's session
            // ended too) has already signed this browser out (handleSessionEnded).
            if (err instanceof ApiClientError && err.status === 400) {
                await refreshUser();
                return;
            }
            throw err;
        }
        switchIdentity(admin, ROUTES.ADMIN_USERS);
    };

    // An explicit sign-out never comes back to the page: `signedOutByUser` is set before the user is cleared (both land
    // in the same render), so page guards go to plain /login, the same place the caller navigates to; there is no
    // /login?next=/profile race between them.
    const logout = async () => {
        // Sign out while signed in as someone else goes back to the admin's account (the server does the same).
        if (userRef.current?.impersonator) return stopImpersonation();
        markSignedOut();
        clearQueryCache();
        setSignedOutByUser(true);
        try {
            await authService.logout();
        } finally {
            userRef.current = null;
            setUser(null);
            setError(null);
            setExpired(false);
        }
    };

    return (
        <AuthContext.Provider
            value={{
                user,
                loading,
                error,
                isAuthenticated: !!user,
                signedOutByUser,
                sessionExpired,
                endExpiredSession: endHeldSession,
                reauthenticate,
                login,
                setPasswordFromLink,
                logout,
                startImpersonation,
                stopImpersonation,
                refreshUser,
                refreshAccess,
                updateUser,
                clearError,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth(): AuthContextType {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
}
