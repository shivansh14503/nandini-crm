/** Marks on a map that would cover each other, as one (CRM-728): most people are in the same office. Pure. */

export interface Spot {
    x: number;
    y: number;
}

/** `items` in groups: each within `distance` pixels of the first one of its group. */
export function groupNear<Item>(items: readonly Item[], spotOf: (item: Item) => Spot, distance: number): Item[][] {
    const groups: { at: Spot; items: Item[] }[] = [];
    for (const item of items) {
        const spot = spotOf(item);
        const near = groups.find(({ at }) => Math.hypot(at.x - spot.x, at.y - spot.y) <= distance);
        if (near) near.items.push(item);
        else groups.push({ at: spot, items: [item] });
    }
    return groups.map((group) => group.items);
}
