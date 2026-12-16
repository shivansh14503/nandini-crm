import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';
import {
    defaultFileNameFormat,
    defaultFileNameSettings,
    FILE_NAME_DOCUMENTS,
    FILE_NAME_PATTERN_MAX,
    FILE_NAME_STYLES,
    fileNamePatternIssues,
    type FileNameDocument,
    type FileNameFormat,
    type FileNameSettings,
} from './file-names/fileNames.js';

/**
 * Document file names (Jira CRM-572; Admin › Document Series › File names, Company area): the pattern each kind of
 * record file is saved under. A company setting of the settings registry (versioned saves, audited as Configuration);
 * the defaults are the names files had before, so nothing changes until an admin edits them. Read by
 * pdfRender.service for every download, print and email attachment.
 */

const formatSchema = (document: FileNameDocument) =>
    z
        .object({
            pattern: z
                .string({ error: 'Enter a file name pattern.' })
                .trim()
                .min(1, { message: 'Enter a file name pattern.' })
                .max(FILE_NAME_PATTERN_MAX, { message: `A pattern can be at most ${FILE_NAME_PATTERN_MAX} characters.` }),
            style: z.enum(FILE_NAME_STYLES, { error: 'Pick how names are written.' }),
        })
        .superRefine((value, ctx) => {
            for (const message of fileNamePatternIssues(document, value.pattern)) ctx.addIssue({ code: 'custom', message, path: ['pattern'] });
        });

/** A document missing from a stored value (one added later), or one no longer valid, reads as its default. */
export const fileNameSettingsSchema = z.object(
    Object.fromEntries(FILE_NAME_DOCUMENTS.map((d) => [d, formatSchema(d).catch(defaultFileNameFormat(d)).default(defaultFileNameFormat(d))])) as Record<
        FileNameDocument,
        z.ZodDefault<z.ZodCatch<ReturnType<typeof formatSchema>>>
    >,
) satisfies z.ZodType<FileNameSettings, unknown>;

/** A save is checked strictly: an invalid pattern is reported, not swapped for the default. */
export const fileNameSettingsSaveSchema = z.object(
    Object.fromEntries(FILE_NAME_DOCUMENTS.map((d) => [d, formatSchema(d).default(defaultFileNameFormat(d))])) as Record<FileNameDocument, z.ZodDefault<ReturnType<typeof formatSchema>>>,
) satisfies z.ZodType<FileNameSettings, unknown>;

export const DOCUMENT_FILE_NAMES_SETTING = defineSetting<FileNameSettings>({
    key: 'documents.fileNames',
    area: 'company',
    label: 'Document file names',
    schema: fileNameSettingsSchema,
    saveSchema: fileNameSettingsSaveSchema,
    defaultValue: defaultFileNameSettings,
});

/** The format in force for `document`. Never throws: unreadable settings give the original names. */
export async function loadFileNameFormat(document: FileNameDocument): Promise<FileNameFormat> {
    try {
        return (await settingsService.read(DOCUMENT_FILE_NAMES_SETTING))[document];
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Document file name settings could not be read; using the original names');
        return defaultFileNameFormat(document);
    }
}
