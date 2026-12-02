import { apiClient } from './apiClient';
import type { AcceptSetPasswordLinkPayload, ChangePasswordPayload, ChangePasswordResult, LoginPayload, SetPasswordLinkInfo, User } from '../types/auth.types';
import type { ApiResponse, AuthResponse, LoginResponse, LogoutResponse } from '../types/api.types';
import type { PublicPasswordPolicy } from '../lib/auth-rules/passwordRules';

export const authService = {
    /** Signs in; or, when the password has expired, no session and a short set-password link token instead. */
    login: (payload: LoginPayload): Promise<LoginResponse> => {
        return apiClient.post<LoginResponse>('/api/auth/login', payload);
    },

    /** Public: the company's password rules (no lockout numbers), for the checklist under a password field. */
    getPasswordPolicy: async (): Promise<PublicPasswordPolicy> => {
        const res = await apiClient.get<{ status: string; policy: PublicPasswordPolicy }>('/api/auth/password-policy');
        return res.policy;
    },

    getMe: (): Promise<AuthResponse> => {
        return apiClient.get<AuthResponse>('/api/auth/me');
    },

    logout: (): Promise<LogoutResponse> => {
        return apiClient.post<LogoutResponse>('/api/auth/logout');
    },

    /**
     * Ends "Sign in as" (SEC-11c): POST /api/auth/impersonation/return → { status, message, user } (the admin, as /me).
     * The admin's own session comes back (same session, cookie re-issued). 400 VALIDATION_ERROR when this session is not
     * a "Sign in as" one; 401 (cookie cleared) when the admin's own session has ended.
     */
    returnToAccount: async (): Promise<User> => (await apiClient.post<AuthResponse>('/api/auth/impersonation/return')).user,

    /** Changes the signed-in user's password; the user's other sessions are signed out (this one stays). */
    changePassword: async (payload: ChangePasswordPayload): Promise<ChangePasswordResult> => {
        const res = await apiClient.post<ApiResponse<ChangePasswordResult>>('/api/auth/change-password', payload);
        return res.data;
    },

    /**
     * Public ("Forgot password?"): asks for a password reset link for a username. The answer ("If this account exists,
     * we’ve emailed a reset link to a***@company.com") reads the same whether or not an account matched; rejects only on
     * 429 RATE_LIMITED or a network failure.
     */
    requestPasswordReset: async (identifier: string): Promise<string> => {
        const res = await apiClient.post<ApiResponse<{ message: string }>>('/api/auth/forgot-password', { identifier });
        return res.data.message;
    },

    /** Public: who an emailed set-password link is for. Rejects with 400 INVALID_INVITE for any link that can't be used. */
    verifySetPasswordLink: async (token: string): Promise<SetPasswordLinkInfo> => {
        const res = await apiClient.post<ApiResponse<SetPasswordLinkInfo>>('/api/auth/invite/verify', { token });
        return res.data;
    },

    /** Public: sets the password from an emailed link, burns it and signs in (the same answer as `login`). */
    acceptSetPasswordLink: (payload: AcceptSetPasswordLinkPayload): Promise<AuthResponse> => {
        return apiClient.post<AuthResponse>('/api/auth/invite/accept', payload);
    },
};
