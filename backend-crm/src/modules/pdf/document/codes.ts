import qrcode from 'qrcode-generator';

/**
 * QR codes and Code 128 barcodes for the PDF's QR code / barcode block (CRM-425), drawn as SVG so they stay sharp at
 * any size. The same drawing serves the server's PDF and the builder canvas.
 */

export const CODE_KINDS = ['qr', 'code128'] as const;
export type CodeKind = (typeof CODE_KINDS)[number];

export const CODE_KIND_LABELS: Record<CodeKind, string> = { qr: 'QR code', code128: 'Barcode (Code 128)' };

/** `{quotation.code}` in a code's value stands for that field of the record. */
const FIELD_PATTERN = /\{([\w.]+)\}/g;

/** The field paths a code's value takes its text from. */
export const codeFieldPaths = (value: string): string[] => [...new Set([...value.matchAll(FIELD_PATTERN)].map((match) => match[1]))];

/** The value with each `{path}` replaced by `read(path)`. */
export const fillCodeFields = (value: string, read: (path: string) => string): string => value.replace(FIELD_PATTERN, (_whole, path: string) => read(path));

/** Text that is a link: `https://…`, `upi://…` (any `scheme://`) or `mailto:…`. "Quote: 12" is not one. */
const LINK_PATTERN = /^(?:[a-z][a-z\d+.-]*:\/\/|mailto:)/i;
/** The start of a link up to its host, where a field gives the address itself (`https://{company.website}/pay`). */
const LINK_HOST_PATTERN = /^[a-z][a-z\d+.-]*:\/\/[^/?#]*$/i;

/** Percent-encoding as UTF-8; half a character (a cut emoji), which can't be encoded, becomes the replacement character. */
const percentEncode = (text: string, encode: (text: string) => string): string => encode(text.replace(/\p{Surrogate}/gu, '\uFFFD'));

/** A field's value inside a link: spaces, `&`, `#`, `/`… encoded. `@` stays, as UPI links write their UPI ID. */
const linkValue = (value: string): string => percentEncode(value.trim(), encodeURIComponent).replace(/%40/g, '@');

/** The typed part of a link: what it is made of (`?`, `&`, `=`, `%20`) stays; line breaks go, spaces and accents are encoded. */
const linkTyped = (text: string): string => text.replace(/[\r\n\t]+/g, '').replace(/[^\x21-\x7e]+/g, (part) => percentEncode(part, encodeURIComponent));

/**
 * What a code holds: its value with each `{path}` replaced by `read(path)`. When the value is a link, what the fields
 * fill in is percent-encoded (CRM-748), so a company name or a number can't break the link; other text stays as it is.
 */
export function fillCodeValue(value: string, read: (path: string) => string): string {
    const text = value.trim();
    if (!LINK_PATTERN.test(text)) return fillCodeFields(text, read).trim();
    let link = '';
    let from = 0;
    for (const match of text.matchAll(FIELD_PATTERN)) {
        link += linkTyped(text.slice(from, match.index));
        const filled = read(match[1]);
        link += LINK_HOST_PATTERN.test(link) ? linkTyped(filled.trim()) : linkValue(filled);
        from = match.index + match[0].length;
    }
    return link + linkTyped(text.slice(from));
}

const svgColor = (color: string) => color.replace(/[^#\w(),.%\s-]/g, '');

// ─── QR code ────────────────────────────────────────────────────────────────────

/** Modules of white around a QR code, as the standard asks. */
const QR_QUIET = 4;

/** A QR code (error correction M, UTF-8) `sizeMm` wide, quiet zone included; null when the text is too long for one. */
export function qrSvg(text: string, sizeMm: number, color: string): string | null {
    // The library writes each character's low byte: hand it the UTF-8 bytes as characters so ₹ and accents survive.
    const bytes = String.fromCharCode(...new TextEncoder().encode(text));
    const qr = qrcode(0, 'M');
    try {
        qr.addData(bytes, 'Byte');
        qr.make();
    } catch {
        return null;
    }
    const count = qr.getModuleCount();
    let path = '';
    for (let row = 0; row < count; row++) {
        for (let col = 0; col < count; col++) if (qr.isDark(row, col)) path += `M${col + QR_QUIET} ${row + QR_QUIET}h1v1h-1z`;
    }
    const side = count + QR_QUIET * 2;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" width="${sizeMm}mm" height="${sizeMm}mm" shape-rendering="crispEdges" style="display:inline-block;vertical-align:top"><rect width="${side}" height="${side}" fill="#fff"/><path d="${path}" fill="${svgColor(color)}"/></svg>`;
}

// ─── Code 128 ───────────────────────────────────────────────────────────────────

/** Bar and space widths of each Code 128 symbol (0-105), then the stop symbol. */
const CODE128_PATTERNS = [
    '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
    '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
    '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
    '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
    '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
    '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
    '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
    '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
    '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
    '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
    '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
const START_B = 104;
const START_C = 105;
const TO_B = 100;
const TO_C = 99;
const STOP = 106;
/** Modules of white on each side of a barcode, as the standard asks. */
const CODE128_QUIET = 10;

const digitsAt = (text: string, from: number): number => {
    let i = from;
    while (i < text.length && text.charCodeAt(i) >= 48 && text.charCodeAt(i) <= 57) i++;
    return i - from;
};

/**
 * The symbol values of `text` in Code 128 (start, data, check symbol, stop), using code set C for runs of digits and
 * B for the rest; null when the text holds a character Code 128 B can't carry (beyond printable ASCII).
 */
export function code128Symbols(text: string): number[] | null {
    if (!text || !/^[\x20-\x7e]*$/.test(text)) return null;
    const symbols: number[] = [];
    let set: 'B' | 'C' = digitsAt(text, 0) >= 4 ? 'C' : 'B';
    symbols.push(set === 'C' ? START_C : START_B);
    let i = 0;
    while (i < text.length) {
        const run = digitsAt(text, i);
        if (set === 'C') {
            if (run >= 2) {
                symbols.push(Number(text.slice(i, i + 2)));
                i += 2;
                continue;
            }
            symbols.push(TO_B);
            set = 'B';
        }
        // Worth switching to C for a run of 6 digits, or 4 that end the text; an odd run keeps its first digit in B.
        if (run >= 6 || (run >= 4 && i + run === text.length)) {
            if (run % 2 === 1) {
                symbols.push(text.charCodeAt(i) - 32);
                i++;
            }
            symbols.push(TO_C);
            set = 'C';
            continue;
        }
        symbols.push(text.charCodeAt(i) - 32);
        i++;
    }
    const check = symbols.reduce((sum, value, index) => sum + value * Math.max(index, 1), 0) % 103;
    return [...symbols, check, STOP];
}

/** A Code 128 barcode `widthMm` × `heightMm`, quiet zones included; null when the text can't be encoded. */
export function code128Svg(text: string, widthMm: number, heightMm: number, color: string): string | null {
    const symbols = code128Symbols(text);
    if (!symbols) return null;
    let x = CODE128_QUIET;
    let bars = '';
    for (const symbol of symbols) {
        [...CODE128_PATTERNS[symbol]].forEach((width, k) => {
            if (k % 2 === 0) bars += `M${x} 0h${width}v1h-${width}z`;
            x += Number(width);
        });
    }
    const total = x + CODE128_QUIET;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} 1" width="${widthMm}mm" height="${heightMm}mm" preserveAspectRatio="none" shape-rendering="crispEdges" style="display:inline-block;vertical-align:top"><rect width="${total}" height="1" fill="#fff"/><path d="${bars}" fill="${svgColor(color)}"/></svg>`;
}
