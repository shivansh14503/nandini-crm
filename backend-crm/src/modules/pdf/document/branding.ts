import type { PdfDocument } from './schema.js';

/** The branding of the company a record is issued from (Admin › Company Details, CRM-417); blank parts are absent. */
export interface IssuerBranding {
    logoAssetKey?: string;
    sealAssetKey?: string;
    /** Hex. */
    brandColor?: string;
}

/**
 * The document as it prints for a company: the company's logo, seal and brand colour (as the accent) take the place of
 * the template's, each only when the company has one. A template set to keep its own branding is left alone.
 */
export function withIssuerBranding(doc: PdfDocument, branding: IssuerBranding | null | undefined): PdfDocument {
    if (!branding || doc.theme.ownBranding) return doc;
    const { logoAssetKey, sealAssetKey, brandColor } = branding;
    if (!logoAssetKey && !sealAssetKey && !brandColor) return doc;
    return {
        ...doc,
        theme: {
            ...doc.theme,
            ...(logoAssetKey ? { logoAssetKey } : {}),
            ...(sealAssetKey ? { sealAssetKey } : {}),
            ...(brandColor ? { accentColor: brandColor } : {}),
        },
    };
}
