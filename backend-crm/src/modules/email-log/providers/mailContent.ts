/** Helpers both mail adapters use to read a message's content (SVC-02 email to ticket). Pure. */

/** Attachments can be large: their reads may take longer than the default 15 s. */
export const ATTACHMENT_TIMEOUT_MS = 60_000;

/** Header names lower-cased → the first value. Pure. */
export function headerMapOf(headers: readonly { name: string; value: string }[] | null | undefined): Record<string, string> {
    const map: Record<string, string> = {};
    for (const h of headers ?? []) {
        const key = h.name.toLowerCase();
        if (map[key] === undefined) map[key] = h.value;
    }
    return map;
}

/** `text/plain; charset=…` → `text/plain`. Pure. */
export const bareMimeType = (value: string | null | undefined): string => (value ?? '').split(';')[0].trim().toLowerCase();

/** Bytes of a text part in its declared charset (UTF-8 when none, or when the charset is unknown). Pure. */
export function decodeTextBytes(bytes: Buffer, contentType: string | null | undefined): string {
    const charset = /charset\s*=\s*"?([^";\s]+)"?/i.exec(contentType ?? '')?.[1] ?? 'utf-8';
    try {
        return new TextDecoder(charset).decode(bytes);
    } catch {
        return bytes.toString('utf8');
    }
}
