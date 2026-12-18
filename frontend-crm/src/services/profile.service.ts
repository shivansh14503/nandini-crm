import { ENV } from '../config/env';
import type { ApiResponse } from '../types/api.types';
import type { PreferencesDto, PreferencesPatch } from '../types/preferences.types';
import {
    PROFILE_PHOTO_MAX_BYTES,
    PROFILE_PHOTO_TYPES,
    type PhotoResponse,
    type ProfileDto,
    type ProfilePhotoType,
    type ProfileUpdate,
    type SessionsResponse,
    type UserMailboxDto,
    type UserMailboxSave,
} from '../types/profile.types';
import { ApiClientError, apiClient } from './apiClient';

const BASE = '/api/me';
const SIGNATURE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const SIGNATURE_MAX_BYTES = 1024 * 1024;

const clientError = (message: string) => new ApiClientError(message, undefined, { message });

const readAsDataUrl = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(clientError('Could not read the image.'));
        reader.readAsDataURL(blob);
    });

/** The signed-in user's own profile, photo, sessions and notification preferences (My Profile). */
export const profileService = {
    async getProfile(): Promise<ProfileDto> {
        const res = await apiClient.get<ApiResponse<ProfileDto>>(`${BASE}/profile`);
        return res.data;
    },
    async updateProfile(data: ProfileUpdate): Promise<ProfileDto> {
        const res = await apiClient.patch<ApiResponse<ProfileDto>>(`${BASE}/profile`, data);
        return res.data;
    },
    /** Uploads an already-cropped PNG / JPEG / WebP image (≤ 512 KB), replacing the current photo. */
    async uploadPhoto(blob: Blob, fileName?: string): Promise<PhotoResponse> {
        const mimeType = blob.type as ProfilePhotoType;
        if (!PROFILE_PHOTO_TYPES.includes(mimeType)) throw clientError('Upload a PNG, JPEG or WebP image.');
        if (blob.size === 0) throw clientError('The photo is empty.');
        if (blob.size > PROFILE_PHOTO_MAX_BYTES) throw clientError('The photo must be 512 KB or smaller.');
        const data = await readAsDataUrl(blob);
        const res = await apiClient.put<ApiResponse<PhotoResponse>>(`${BASE}/photo`, { mimeType, data, ...(fileName ? { fileName } : {}) });
        return res.data;
    },
    async removePhoto(): Promise<PhotoResponse> {
        const res = await apiClient.delete<ApiResponse<PhotoResponse>>(`${BASE}/photo`);
        return res.data;
    },
    /** Uploads the signature PDFs sign with (PNG / JPEG / WebP ≤ 1 MB), replacing the current one (CRM-428). */
    async uploadSignature(file: File): Promise<{ signatureUrl: string }> {
        if (!SIGNATURE_TYPES.includes(file.type)) throw clientError('Upload a PNG, JPEG or WebP image.');
        if (file.size === 0) throw clientError('The image is empty.');
        if (file.size > SIGNATURE_MAX_BYTES) throw clientError('The image must be 1 MB or smaller.');
        const data = await readAsDataUrl(file);
        const res = await apiClient.put<ApiResponse<{ signatureUrl: string }>>(`${BASE}/signature`, { fileName: file.name || 'signature', mimeType: file.type, data });
        return res.data;
    },
    async removeSignature(): Promise<{ signatureUrl: null }> {
        const res = await apiClient.delete<ApiResponse<{ signatureUrl: null }>>(`${BASE}/signature`);
        return res.data;
    },
    async listSessions(): Promise<SessionsResponse> {
        const res = await apiClient.get<ApiResponse<SessionsResponse>>(`${BASE}/sessions`);
        return res.data;
    },
    async revokeSession(id: string): Promise<void> {
        await apiClient.delete<ApiResponse<unknown>>(`${BASE}/sessions/${encodeURIComponent(id)}`);
    },
    async revokeOtherSessions(): Promise<{ signedOutSessions: number }> {
        const res = await apiClient.delete<ApiResponse<{ signedOutSessions: number }>>(`${BASE}/sessions`);
        return res.data;
    },
    async getPreferences(): Promise<PreferencesDto> {
        const res = await apiClient.get<ApiResponse<PreferencesDto>>(`${BASE}/preferences`);
        return res.data;
    },
    /** Saves only the keys present in `patch`; answers with every preference as saved. */
    async updatePreferences(patch: PreferencesPatch): Promise<PreferencesDto> {
        const res = await apiClient.patch<ApiResponse<PreferencesDto>>(`${BASE}/preferences`, patch);
        return res.data;
    },
    /** The user's own Gmail for sending (CRM-615); `email: null` when not set up. */
    async getMailbox(): Promise<UserMailboxDto> {
        const res = await apiClient.get<ApiResponse<UserMailboxDto>>(`${BASE}/mailbox`);
        return res.data;
    },
    /** Signs in to Gmail with it first; saved only when Gmail accepts (400 GMAIL_SIGN_IN_FAILED otherwise). */
    async saveMailbox(payload: UserMailboxSave): Promise<{ mailbox: UserMailboxDto; message: string }> {
        const res = await apiClient.put<ApiResponse<{ mailbox: UserMailboxDto; message: string }>>(`${BASE}/mailbox`, payload);
        return res.data;
    },
    async testMailbox(): Promise<{ ok: boolean; message: string; mailbox: UserMailboxDto }> {
        const res = await apiClient.post<ApiResponse<{ ok: boolean; message: string; mailbox: UserMailboxDto }>>(`${BASE}/mailbox/test`, {});
        return res.data;
    },
    async removeMailbox(): Promise<UserMailboxDto> {
        const res = await apiClient.delete<ApiResponse<UserMailboxDto>>(`${BASE}/mailbox`);
        return res.data;
    },
};

/** Smaller copies the API serves (`?size=`, backend PHOTO_THUMB_SIZES); stored photos are 256 × 256. */
const PHOTO_THUMB_SIZES = [64, 128] as const;

/**
 * Absolute URL of a profile photo (`/api/user-photos/<id>`), sent with the session cookie. Undefined when there
 * is no photo; absolute URLs pass through.
 *
 * `displaySize` (px) asks the API for the smallest copy that is still sharp at 2× (a 32 px avatar loads a 64 px
 * image instead of the full 256 px photo); larger avatars get the photo as stored.
 */
export function photoSrc(url: string | null | undefined, displaySize?: number): string | undefined {
    if (!url) return undefined;
    if (/^(https?:|data:|blob:)/i.test(url)) return url;
    const thumb = displaySize ? PHOTO_THUMB_SIZES.find((size) => size >= displaySize * 2) : undefined;
    const query = thumb && url.startsWith('/api/user-photos/') && !url.includes('?') ? `?size=${thumb}` : '';
    return `${ENV.API_URL}${url}${query}`;
}
