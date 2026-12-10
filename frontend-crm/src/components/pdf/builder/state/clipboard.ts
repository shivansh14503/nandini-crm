import { z } from 'zod';
import { blockSchema, sectionSchema, themeSchema, type Block, type PaletteColor, type Section } from '@/lib/pdf-document';
import type { PdfModule } from '@/types/pdfTemplate.types';

/**
 * The builder's clipboard (CRM-411): the sections or blocks last copied, kept in the browser's local storage so they
 * can be pasted into another template, in this tab or another. What is read back is checked against the document
 * schema, like anything else that goes into a template.
 */

const KEY = 'crm.pdfBuilder.clipboard';

/** The brand colours of the template copied from: a paste into another template writes them out as plain colours. */
const from = { module: z.string(), palette: themeSchema.shape.palette };

const clipSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('blocks'), ...from, items: z.array(blockSchema).min(1).max(60) }),
    z.object({ kind: z.literal('sections'), ...from, items: z.array(sectionSchema).min(1).max(60) }),
]);

export type BuilderClip = { module: PdfModule; palette?: PaletteColor[] } & ({ kind: 'blocks'; items: Block[] } | { kind: 'sections'; items: Section[] });

/** False when the browser refuses (storage full or switched off). */
export function writeClip(clip: BuilderClip): boolean {
    try {
        window.localStorage.setItem(KEY, JSON.stringify(clip));
        return true;
    } catch {
        return false;
    }
}

export function readClip(): BuilderClip | null {
    try {
        const raw = window.localStorage.getItem(KEY);
        const parsed = raw ? clipSchema.safeParse(JSON.parse(raw)) : null;
        return parsed?.success ? (parsed.data as BuilderClip) : null;
    } catch {
        return null;
    }
}
