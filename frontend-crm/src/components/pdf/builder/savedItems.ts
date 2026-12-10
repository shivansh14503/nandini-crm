import { cloneBlock, cloneSection, type Block, type Section } from '@/lib/pdf-document';
import type { PdfSavedItem } from '@/types/pdfTemplate.types';
import { LAYER_NAME_MAX } from './state/docOps';

/**
 * A copy of a saved library item to place on the page (new ids). In the Layers panel it is called by its library
 * name, unless the section / block was saved with a name of its own.
 */
export function savedItemCopy(item: PdfSavedItem): { kind: 'section'; section: Section } | { kind: 'block'; block: Block } {
    const name = item.name.trim().slice(0, LAYER_NAME_MAX);
    if (item.content.kind === 'section') {
        const section = cloneSection(item.content.section);
        return { kind: 'section', section: section.name || !name ? section : { ...section, name } };
    }
    const block = cloneBlock(item.content.block);
    return { kind: 'block', block: block.name || !name ? block : { ...block, name } };
}
