import type { Request, Response } from 'express';
import { sendCreated, sendSuccess } from '../../utils/apiResponse.js';
import { requireUser } from '../../utils/requestContext.js';
import { companyService } from '../company-settings/company.service.js';
import { getFieldRegistry } from './fieldRegistry.js';
import type { PdfModuleAdapter } from './contexts/contextTypes.js';
import type { PdfModule } from './pdf.types.js';
import { pdfAssetService } from './pdfAsset.service.js';
import { contentDisposition, pdfRenderService } from './pdfRender.service.js';
import { pdfSavedItemService } from './pdfSavedItem.service.js';
import type { PdfTemplateStarterDto } from './pdfTemplate.mapper.js';
import { pdfTemplateService } from './pdfTemplate.service.js';
import { loadPrintButtons } from './printButtons.setting.js';
import { fieldsQuerySchema, recordPdfQuerySchema, startersQuerySchema } from './pdfTemplate.validator.js';
import { startersFor } from './systemTemplates/index.js';

const param = (req: Request, name: string) => String(req.params[name]);

/** Binary responses never go through the JSON envelope; errors still do (thrown → errorHandler). */
function sendBinary(res: Response, data: Buffer, headers: Record<string, string>): void {
    res.status(200)
        .set({ ...headers, 'Content-Length': String(data.length), 'X-Content-Type-Options': 'nosniff' })
        .end(data);
}

export const pdfTemplateController = {
    async list(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await pdfTemplateService.list(req.query, requireUser(req)));
    },
    async fields(req: Request, res: Response): Promise<void> {
        const { module } = fieldsQuerySchema.parse(req.query);
        sendSuccess(res, await getFieldRegistry(module));
    },
    async printButtons(_req: Request, res: Response): Promise<void> {
        sendSuccess(res, await loadPrintButtons());
    },
    /** The starter gallery's designs for a module (CRM-432), built fresh (new ids) on every call. */
    starters(req: Request, res: Response): void {
        const { module } = startersQuerySchema.parse(req.query);
        sendSuccess(res, startersFor(module).map((t): PdfTemplateStarterDto => ({ key: t.key, module: t.module, name: t.name, description: t.description, document: t.build() })));
    },
    async get(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await pdfTemplateService.get(param(req, 'id')));
    },
    async create(req: Request, res: Response): Promise<void> {
        sendCreated(res, await pdfTemplateService.create(req.body, requireUser(req)), 'PDF template created');
    },
    async update(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await pdfTemplateService.update(param(req, 'id'), req.body, requireUser(req)), 'PDF template saved');
    },
    async publish(req: Request, res: Response): Promise<void> {
        const row = await pdfTemplateService.publish(param(req, 'id'), req.body, requireUser(req));
        sendSuccess(res, row, `Version ${row.publishedVersionNo} published`);
    },
    async discardDraft(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await pdfTemplateService.discardDraft(param(req, 'id'), req.body, requireUser(req)), 'Unpublished changes discarded');
    },
    async listVersions(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await pdfTemplateService.listVersions(param(req, 'id')));
    },
    async getVersion(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await pdfTemplateService.getVersion(req.params));
    },
    async restoreVersion(req: Request, res: Response): Promise<void> {
        const row = await pdfTemplateService.restoreVersion(req.params, req.body, requireUser(req));
        const published = (req.body as { publish?: boolean }).publish === true;
        sendSuccess(res, row, published ? `Version ${row.publishedVersionNo} published` : 'Version restored into the draft');
    },
    async duplicate(req: Request, res: Response): Promise<void> {
        sendCreated(res, await pdfTemplateService.duplicate(param(req, 'id'), req.body, requireUser(req)), 'PDF template duplicated');
    },
    async exportFile(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await pdfTemplateService.exportFile(param(req, 'id'), req.query, requireUser(req)));
    },
    async importFile(req: Request, res: Response): Promise<void> {
        const result = await pdfTemplateService.importFile(req.body, requireUser(req));
        sendCreated(res, result, `Imported "${result.template.name}"`);
    },
    async setCompanies(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await companyService.setQuotationPdfTemplateCompanies(param(req, 'id'), req.body, requireUser(req)), 'Companies updated');
    },
    async setActive(req: Request, res: Response): Promise<void> {
        const row = await pdfTemplateService.setActive(param(req, 'id'), req.body, requireUser(req));
        sendSuccess(res, row, row.isActive ? 'PDF template activated' : 'PDF template deactivated');
    },
    async remove(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await pdfTemplateService.remove(param(req, 'id'), requireUser(req)), 'PDF template deleted');
    },
    async preview(req: Request, res: Response): Promise<void> {
        const buffer = await pdfRenderService.renderPreview(req.body, requireUser(req));
        sendBinary(res, buffer, {
            'Content-Type': 'application/pdf',
            'Content-Disposition': contentDisposition('inline', 'preview.pdf'),
            'Cache-Control': 'private, no-store',
        });
    },
    async context(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await pdfRenderService.editorContext(req.query, requireUser(req)));
    },
};

export const pdfSavedItemController = {
    async list(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await pdfSavedItemService.list(req.query));
    },
    async create(req: Request, res: Response): Promise<void> {
        sendCreated(res, await pdfSavedItemService.create(req.body, requireUser(req)), 'Saved to library');
    },
    async remove(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await pdfSavedItemService.remove(param(req, 'id'), requireUser(req)), 'Removed from library');
    },
    async sync(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await pdfSavedItemService.sync(param(req, 'id'), req.body, requireUser(req)), 'Updated everywhere');
    },
};

/** GET /api/<module>/:id/pdf handler factory (mounted by each module's router). */
export function recordPdfHandler(module: PdfModule, adapter?: PdfModuleAdapter) {
    return async (req: Request, res: Response): Promise<void> => {
        const { templateId, disposition } = recordPdfQuerySchema.parse(req.query);
        const { buffer, fileName } = await pdfRenderService.renderRecordPdf({ module, recordId: param(req, 'id'), templateId, user: requireUser(req), adapter });
        sendBinary(res, buffer, {
            'Content-Type': 'application/pdf',
            'Content-Disposition': contentDisposition(disposition, fileName),
            'Cache-Control': 'private, no-store',
        });
    };
}

export const pdfAssetController = {
    async upload(req: Request, res: Response): Promise<void> {
        sendCreated(res, await pdfAssetService.upload(req.body, requireUser(req)), 'Image uploaded');
    },
    async get(req: Request, res: Response): Promise<void> {
        const asset = await pdfAssetService.get(param(req, 'key'));
        sendBinary(res, asset.data, {
            'Content-Type': asset.mimeType,
            // Keys are immutable (a new upload gets a new key).
            'Cache-Control': 'private, max-age=31536000, immutable',
            'Content-Disposition': contentDisposition('inline', asset.fileName),
            'Cross-Origin-Resource-Policy': 'cross-origin',
        });
    },
    async remove(req: Request, res: Response): Promise<void> {
        sendSuccess(res, await pdfAssetService.remove(param(req, 'key'), requireUser(req)), 'Image deleted');
    },
};
