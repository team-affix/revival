// Small helpers for building the page from HTML strings.

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Text made safe to put in HTML, in an element or an attribute. */
export const esc = (s: unknown): string => String(s).replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);

/** The text of an HTML string, without its tags. */
export const plain = (html: string): string =>
    html
        .replace(/<[^>]*>/g, '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, '&');

/** An element of the page, by id. The page's elements are fixed (index.html) or built here, so it is there. */
export function $<T extends Element = HTMLElement>(id: string): T {
    const e = document.querySelector<T>(`#${CSS.escape(id)}`);
    if (!e) throw new Error(`No element #${id}`);
    return e;
}

/** A form field of the page, by id. */
export const field = (id: string): HTMLInputElement => $<HTMLInputElement>(id);
