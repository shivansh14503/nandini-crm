import { useRef } from 'react';

/** On a small screen a card stands under the list it narrows: `bringBack` scrolls that list into view again when it is above. */
export function useBackInView<Element extends HTMLElement>() {
    const list = useRef<Element>(null);
    const bringBack = () => {
        if ((list.current?.getBoundingClientRect().top ?? 0) < 0) list.current?.scrollIntoView();
    };
    return { list, bringBack };
}
