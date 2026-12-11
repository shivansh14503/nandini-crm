import { cloneBlock, cloneSection } from './defaults.js';
import { BANDS, type Block, type Column, type PdfDocument, type SavedItemContent, type Section } from './schema.js';

/**
 * Synced library items (CRM-431). A section or block placed from a synced saved item keeps `synced: { itemId,
 * revision }`. It can be edited in its template like any part; "Update everywhere" sends it to the library, and the
 * server puts the new content into every other template that uses the item (`applySyncedItem`). "Get latest" brings
 * an older copy up to date in the builder (`syncedCopy`). Printing ignores the link.
 */

export interface SyncLink {
    itemId: string;
    /** The item's revision this copy was last brought up to date with (or sent as). */
    revision: number;
}

/**
 * Keys that don't change what prints (ids, the link, the lock, layer names): left out when comparing with the library,
 * so a copy named after the item, or locked in one template, still counts as the same.
 */
const PLACEMENT_KEYS = new Set(['id', 'synced', 'locked', 'name']);

function shapeOf(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(shapeOf);
    if (value && typeof value === 'object') {
        return Object.fromEntries(
            Object.entries(value)
                .filter(([key, v]) => !PLACEMENT_KEYS.has(key) && v !== undefined)
                .map(([key, v]) => [key, shapeOf(v)]),
        );
    }
    return value;
}

/** A deep copy without any library links (a library item never holds links of its own). */
export function withoutSyncLinks<T>(value: T): T {
    const strip = (v: unknown): unknown => {
        if (Array.isArray(v)) return v.map(strip);
        if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([key]) => key !== 'synced').map(([key, inner]) => [key, strip(inner)]));
        return v;
    };
    return strip(value) as T;
}

/** The part prints what the library item holds (ids, names, lock and link aside). */
export function sameAsItem(part: Section | Block, content: SavedItemContent): boolean {
    const item = content.kind === 'section' ? content.section : content.block;
    return JSON.stringify(shapeOf(part)) === JSON.stringify(shapeOf(item));
}

/** What "Update everywhere" sends to the library from this part: it without its link and lock. */
export function itemContentOf(part: Section | Block, kind: SavedItemContent['kind']): SavedItemContent {
    const rest = withoutSyncLinks(part);
    delete rest.locked;
    return kind === 'section' ? { kind, section: rest as Section } : { kind, block: rest as Block };
}

/**
 * The library item's content put where `part` is: new ids inside, the part's own id, lock and name (when the item has
 * none), linked at `revision`.
 */
export function syncedCopy(content: SavedItemContent, part: Pick<Section, 'id' | 'locked' | 'name'>, link: SyncLink): Section | Block {
    const fresh = content.kind === 'section' ? cloneSection(content.section) : cloneBlock(content.block);
    const name = fresh.name ?? part.name;
    return { ...fresh, id: part.id, ...(name ? { name } : {}), ...(part.locked ? { locked: true } : {}), synced: { ...link } } as Section | Block;
}

/** Whether the document has a copy of the item (to find the templates an update reaches). */
export function usesSyncedItem(doc: PdfDocument, itemId: string): boolean {
    return applySyncedItem(doc, itemId, null).count > 0;
}

/**
 * Every copy of the item in the document replaced by `content` at `revision` (`content` null: only counted). The
 * document is not changed; a copy is returned when something was replaced.
 */
export function applySyncedItem(doc: PdfDocument, itemId: string, update: { content: SavedItemContent; revision: number } | null): { doc: PdfDocument; count: number } {
    let count = 0;
    const link = update ? { itemId, revision: update.revision } : null;
    const blocks = (columns: Column[]): Column[] =>
        columns.map((column) => ({
            ...column,
            blocks: column.blocks.map((block) => {
                if (block.synced?.itemId === itemId) {
                    count++;
                    if (update && link && update.content.kind === 'block') return syncedCopy(update.content, block, link) as Block;
                    return block;
                }
                return block.type === 'columns' ? { ...block, props: { ...block.props, columns: blocks(block.props.columns) } } : block;
            }),
        }));
    const next = { ...doc } as PdfDocument;
    for (const band of BANDS) {
        next[band] = doc[band].map((section) => {
            if (section.synced?.itemId === itemId) {
                count++;
                if (update && link && update.content.kind === 'section') return syncedCopy(update.content, section, link) as Section;
                return section;
            }
            return { ...section, columns: blocks(section.columns) };
        });
    }
    return { doc: count && update ? next : doc, count };
}
