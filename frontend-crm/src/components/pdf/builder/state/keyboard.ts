/** True while a key press goes to a text box, a select or text being edited on the page (shortcuts must leave it alone). */
export const isTyping = (target: EventTarget | null): boolean => {
    const el = target as HTMLElement | null;
    return Boolean(el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)));
};
