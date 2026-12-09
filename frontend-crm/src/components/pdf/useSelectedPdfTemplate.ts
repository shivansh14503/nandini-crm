'use client';

import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import type { PdfModule, PdfTemplateListItem } from '@/types/pdfTemplate.types';
import { readRememberedTemplate, rememberTemplate, subscribeRememberedTemplate } from './usePdfActions';

/**
 * The templates a record may print with and the one it starts on (a quotation's issuing company's, Admin › PDF
 * Templates, CRM-359): its linked active templates, starting on the module default when it is one of them, else the
 * first by name (the server's rule). No links, or none active: every active template, no preference.
 */
export function linkedTemplateChoices(templates: PdfTemplateListItem[] | undefined, linkedIds: readonly string[] | null | undefined) {
    const all = templates ?? [];
    const linked = linkedIds?.length ? all.filter((t) => linkedIds.includes(t.id)) : [];
    if (linked.length === 0) return { templates, preferredId: null };
    const preferred = linked.find((t) => t.isDefault) ?? [...linked].sort((a, b) => a.name.localeCompare(b.name))[0];
    return { templates: linked, preferredId: preferred.id };
}

/**
 * The template to use for a module: the one picked here, else `explicitId` (e.g. `?templateId=`), else the
 * one remembered in this browser (if still active), else the module default, else the first active one.
 */
export function useSelectedPdfTemplate(module: PdfModule, templates: PdfTemplateListItem[] | undefined, explicitId?: string | null) {
    const [chosenId, setChosenId] = useState<string | null>(null);
    const rememberedId = useSyncExternalStore(
        subscribeRememberedTemplate,
        () => readRememberedTemplate(module),
        () => null,
    );

    const selected = useMemo(() => {
        const list = templates ?? [];
        const find = (id: string | null | undefined) => (id ? list.find((t) => t.id === id) : undefined);
        return find(chosenId) ?? find(explicitId) ?? find(rememberedId) ?? list.find((t) => t.isDefault) ?? list[0];
    }, [chosenId, explicitId, rememberedId, templates]);

    const select = useCallback(
        (id: string) => {
            setChosenId(id);
            rememberTemplate(module, id);
        },
        [module],
    );

    return { selected, select };
}
