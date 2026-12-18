/** My Profile (`/api/me/*`): the signed-in user's own profile, photo and sessions. */

export interface ProfileDto {
    id: number;
    username: string;
    firstName: string | null;
    lastName: string | null;
    fullName: string;
    email: string | null;
    role: string;
    department: string | null;
    /** Free-text job title set by an admin (read-only here). */
    jobTitle?: string | null;
    /** The user's manager, set by an admin (read-only here). */
    reportsTo?: { id: number; name: string } | null;
    /** Mobile number in E.164 (the user's `phone` column). */
    mobile: string | null;
    officePhone: string | null;
    /** Relative URL (`/api/user-photos/<id>`), or null. */
    photoUrl: string | null;
    /** The signature image PDFs sign with (`/api/pdf-assets/<key>`, CRM-428), or null. */
    signatureUrl: string | null;
    lastLoginAt: string | null;
    passwordChangedAt: string | null;
    createdAt: string | null;
}

/** PATCH /api/me/profile: only these four fields are editable by the user; '' clears the optional ones. */
export interface ProfileUpdate {
    firstName?: string;
    lastName?: string;
    mobile?: string;
    officePhone?: string;
}

export interface SessionDto {
    /** The session's JWT id. */
    id: string;
    /** The session this request came from. */
    current: boolean;
    ip: string | null;
    userAgent: string | null;
    /** e.g. "Chrome on Windows". */
    device: string;
    createdAt: string | null;
    expiresAt: string | null;
    /** Last request seen, to the minute; null for sessions opened before it was kept. */
    lastSeenAt: string | null;
    /** Username of the admin who opened this session with "Sign in as" (SEC-11c); null for the user's own. */
    impersonatedBy: string | null;
}

export interface SessionsResponse {
    /** False when the session list can't be read (Redis down, or this session was issued untracked). */
    tracked: boolean;
    sessions: SessionDto[];
}

export interface PhotoResponse {
    photoUrl: string | null;
}

export const PROFILE_PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type ProfilePhotoType = (typeof PROFILE_PHOTO_TYPES)[number];
/** Largest photo the API stores (decoded bytes). */
export const PROFILE_PHOTO_MAX_BYTES = 512 * 1024;
/** Largest picture the crop dialog accepts as input (it is resized before upload). */
export const PROFILE_PHOTO_INPUT_MAX_BYTES = 10 * 1024 * 1024;

/** My Profile › Gmail sending (CRM-615): the user's own Gmail for the emails they send from records. */
export interface UserMailboxDto {
    /** The saved Gmail address; null = not set up (or skipped during setup). */
    email: string | null;
    lastTestAt: string | null;
    lastTestOk: boolean | null;
    lastTestMessage: string | null;
    /** The saved app password can't be read any more on the server: it must be entered again. */
    needsPassword: boolean;
    /** The server can keep app passwords (false until an admin sets its encryption key). */
    available: boolean;
}

/** PUT /api/me/mailbox. Leave `appPassword` out to check the saved one again for the same address. */
export interface UserMailboxSave {
    email: string;
    appPassword?: string;
}

/** Where to create a Google app password (2-Step Verification must be on). */
export const GOOGLE_APP_PASSWORDS_URL = 'https://myaccount.google.com/apppasswords';
