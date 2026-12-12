import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';
import { PDF_MODULES, type PdfModule } from './pdf.types.js';

/**
 * The Print / PDF button of each module (Jira CRM-451; Admin › PDF Templates › Print buttons, Customization area): the
 * text it shows and its tooltip. A company setting of the settings registry (versioned saves, audited as
 * Configuration). The button itself shows only while the module has an active template. Frontend
 * `types/pdfTemplate.types.ts` mirrors the key and the limits.
 */

export const PRINT_BUTTON_LABEL_MAX = 40;
export const PRINT_BUTTON_TOOLTIP_MAX = 150;

export interface PrintButtonText {
    label: string;
    tooltip: string;
}

export type PrintButtonSettings = Record<PdfModule, PrintButtonText>;

const MODULE_WORDS: Record<PdfModule, string> = {
    QUOTATION: 'quotation',
    CONTRACT: 'contract',
    OPPORTUNITY: 'opportunity',
    LEAD: 'lead',
    ORGANIZATION: 'organization',
    CONTACT: 'contact',
    TICKET: 'ticket',
    DEVELOPMENT_PROJECT: 'development project',
};

/** Built-in text of one module's button. */
export const defaultPrintButton = (module: PdfModule): PrintButtonText => ({
    label: 'Print / PDF',
    tooltip: `Preview, download or print this ${MODULE_WORDS[module]} as a PDF`,
});

export const defaultPrintButtons = (): PrintButtonSettings =>
    Object.fromEntries(PDF_MODULES.map((m) => [m, defaultPrintButton(m)])) as PrintButtonSettings;

const buttonSchema = z.object({
    label: z
        .string({ error: 'Button text is required.' })
        .trim()
        .min(1, { message: 'Button text is required.' })
        .max(PRINT_BUTTON_LABEL_MAX, { message: `Button text can be at most ${PRINT_BUTTON_LABEL_MAX} characters.` }),
    tooltip: z
        .string({ error: 'Tooltip must be text.' })
        .trim()
        .max(PRINT_BUTTON_TOOLTIP_MAX, { message: `Tooltip can be at most ${PRINT_BUTTON_TOOLTIP_MAX} characters.` }),
});

/** A module missing from a stored value (one added later) reads as its built-in text. */
export const printButtonSettingsSchema = z.object(
    Object.fromEntries(PDF_MODULES.map((m) => [m, buttonSchema.default(defaultPrintButton(m))])) as Record<PdfModule, z.ZodDefault<typeof buttonSchema>>,
) satisfies z.ZodType<PrintButtonSettings, unknown>;

export const PRINT_BUTTONS_SETTING = defineSetting<PrintButtonSettings>({
    key: 'pdf.printButtons',
    area: 'customization',
    label: 'Print / PDF buttons',
    schema: printButtonSettingsSchema,
    defaultValue: defaultPrintButtons,
});

/** The text in force, for every signed-in user. Never throws: unreadable settings show the built-in text. */
export async function loadPrintButtons(): Promise<PrintButtonSettings> {
    try {
        return await settingsService.read(PRINT_BUTTONS_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Print button settings could not be read; showing the built-in text');
        return defaultPrintButtons();
    }
}
