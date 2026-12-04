'use client';

import React from 'react';
import { previewConversion, type ConversionPreview, type ConversionPreviewRequest } from '@/services/leadConversion.service';

/**
 * Convert Lead (DAT-01): which existing organization and contact the conversion will link is decided by the server
 * (POST /api/leads/:id/convert/preview, the same function the save uses), never by matching in the browser. The form
 * asks once and shares the answer with its sections.
 */

const PREVIEW_DEBOUNCE_MS = 300;

/** A settled preview and the values it answers. */
export interface ConversionPreviewAnswer {
    request: ConversionPreviewRequest;
    preview: ConversionPreview;
}

export interface UseConversionPreviewOptions {
    leadId: string;
    organizationName?: string;
    /** Left out while an existing contact is selected (it is linked as picked). */
    contactMobile?: string;
    enabled?: boolean;
}

export interface ConversionPreviewState {
    /** The last settled answer (it may be for older values: compare `request` with the current ones). */
    answer: ConversionPreviewAnswer | null;
    /** An answer for the current values is pending. */
    pending: boolean;
}

/** Debounced preview of what Convert would link for these values (an `AbortController` per call). */
export function useConversionPreview({ leadId, organizationName, contactMobile, enabled = true }: UseConversionPreviewOptions): ConversionPreviewState {
    const request = React.useMemo<ConversionPreviewRequest>(
        () => ({ organizationName: organizationName?.trim() || undefined, contactMobile: contactMobile?.trim() || undefined }),
        [organizationName, contactMobile]
    );
    const key = JSON.stringify(request);
    const active = enabled && Boolean(leadId) && Boolean(request.organizationName || request.contactMobile);
    const [state, setState] = React.useState<{ key: string; answer: ConversionPreviewAnswer | null }>({ key: '', answer: null });

    React.useEffect(() => {
        if (!active) return;
        const controller = new AbortController();
        const body = JSON.parse(key) as ConversionPreviewRequest;
        const timer = setTimeout(async () => {
            try {
                const preview = await previewConversion(leadId, body, controller.signal);
                if (!controller.signal.aborted) setState({ key, answer: { request: body, preview } });
            } catch {
                // Offline / timeout: no preview; the save still decides.
                if (!controller.signal.aborted) setState((prev) => ({ key, answer: prev.answer }));
            }
        }, PREVIEW_DEBOUNCE_MS);
        return () => {
            controller.abort();
            clearTimeout(timer);
        };
    }, [active, key, leadId]);

    if (!active) return { answer: null, pending: false };
    return { answer: state.answer, pending: state.key !== key };
}

/** "Use this contact": selects a contact by id in the contact section (its full record fills the form). */
export type ContactPicker = (id: string, label: string) => void;

export interface ConversionPreviewContextValue extends ConversionPreviewState {
    leadId: string;
    /** The contact section registers its picker here, so the duplicate warning's "Use this one" can select a contact. */
    registerContactPicker: (picker: ContactPicker | null) => void;
}

const ConversionPreviewContext = React.createContext<ConversionPreviewContextValue | null>(null);

export const ConversionPreviewProvider = ConversionPreviewContext.Provider;

export function useConversionPreviewContext(): ConversionPreviewContextValue | null {
    return React.useContext(ConversionPreviewContext);
}

/** Same text, ignoring case and outer spaces. */
export const sameText = (a?: string, b?: string) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
