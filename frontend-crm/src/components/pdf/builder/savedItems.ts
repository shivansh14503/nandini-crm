import { cloneBlock, cloneSection, type Block, type Section } from '@/lib/pdf-document';
import type { PdfSavedItem } from '@/types/pdfTemplate.types';
import { LAYER_NAME_MAX } from './state/docOps';

/**
 * A copy of a saved library item to place on the page (new ids). In the Layers panel it is called by its library
 * name, unless the section / block was saved with a name of its own. A synced item's copy is linked to it (CRM-431).
 */
export function savedItemCopy(item: PdfSavedItem): { kind: 'section'; section: Section } | { kind: 'block'; block: Block } {
    const name = item.name.trim().slice(0, LAYER_NAME_MAX);
    const link = item.synced ? { synced: { itemId: item.id, revision: item.revision } } : {};
    if (item.content.kind === 'section') {
        const section = cloneSection(item.content.section);
        return { kind: 'section', section: { ...section, ...(section.name || !name ? {} : { name }), ...link } };
    }
    const block = cloneBlock(item.content.block);
    return { kind: 'block', block: { ...block, ...(block.name || !name ? {} : { name }), ...link } };
}
