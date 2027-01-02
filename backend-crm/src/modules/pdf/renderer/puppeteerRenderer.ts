import type { Browser, HTTPRequest, Page } from 'puppeteer';
import { StatusCodes } from 'http-status-codes';
import { ENV } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';
import { HttpError } from '../../../utils/httpError.js';
import type { PdfMargins } from '../pdf.types.js';
import type { PdfRenderer, PdfRenderInput } from './PdfRenderer.js';
import { fitMarginsToBands } from '../document/bandFit.js';
import { bandMeasureHtml, pageWidthPx, pxToMm } from './bandFit.js';
import { footerSwaps, pdfPageCount, swapPages } from './pageFooters.js';
import { explainLaunchFailure, resolveChromium, startWithoutSandbox, type LaunchFailure } from './chromiumLaunch.js';
import { IdleClose } from './idleClose.js';
import { Semaphore } from './semaphore.js';

/**
 * Puppeteer renderer: one lazily launched Chromium shared by every request (relaunched if it dies), a
 * semaphore bounding concurrent pages to PDF_MAX_CONCURRENCY, and per job a fresh incognito context + page
 * with JavaScript disabled and every request except data: / about:blank aborted. Pages and contexts are
 * always closed in `finally`. The header / footer are measured first and the top / bottom margins grown to fit
 * them (document/bandFit.ts), so a tall header never covers the body.
 *
 * Chromium is several processes (about 280 MB next to the API's 300): it is closed once no PDF was made for
 * PDF_BROWSER_IDLE_SECONDS and launched again by the next one (CRM-769). Puppeteer itself is loaded with the first
 * launch, not with the API.
 */

const ALLOWED_URL = /^(data:|about:blank)/i;

function unavailable(failure: LaunchFailure): HttpError {
    return new HttpError(
        `PDF rendering is unavailable: Chromium could not be started (${failure.summary}). The API server log has the details; see the README "PDF generation" section.`,
        StatusCodes.SERVICE_UNAVAILABLE,
        { code: 'PDF_RENDERER_UNAVAILABLE' },
    );
}

class PuppeteerPdfRenderer implements PdfRenderer {
    private browserPromise: Promise<Browser> | null = null;
    private readonly semaphore = new Semaphore(ENV.PDF.MAX_CONCURRENCY);
    private readonly idle = new IdleClose(ENV.PDF.BROWSER_IDLE_MS, () => {
        this.idleClosing = this.closeIdleBrowser();
    });
    /** The idle close under way, if any (it never rejects): a shutdown waits for it. */
    private idleClosing: Promise<void> = Promise.resolve();
    /** Browsers closed here for sitting unused: their `disconnected` is not a crash. */
    private readonly closedIdle = new WeakSet<Browser>();
    private closing = false;

    private launch(): Promise<Browser> {
        const promise: Promise<Browser> = this.startBrowser().then(
            (browser) => {
                browser.on('disconnected', () => {
                    if (this.browserPromise === promise) this.browserPromise = null;
                    if (!this.closing && !this.closedIdle.has(browser)) logger.warn('PDF renderer browser disconnected; it will be relaunched on the next render');
                });
                return browser;
            },
            (err: unknown) => {
                if (this.browserPromise === promise) this.browserPromise = null;
                throw err;
            },
        );
        return promise;
    }

    /**
     * Finds the browser (chromiumLaunch.ts) and starts it. In `auto` sandbox mode a start that fails because Chrome's
     * sandbox can't run (e.g. Ubuntu 23.10+ restricting user namespaces) is retried once without it. A failure logs
     * the real error, the path, how it was found, every path tried and the likely fix, and throws a 503 naming the cause.
     */
    private async startBrowser(): Promise<Browser> {
        const { default: puppeteer } = await import('puppeteer');
        const platform = process.platform;
        const { candidate, tried } = resolveChromium({
            configuredPath: ENV.PDF.PUPPETEER_EXECUTABLE_PATH,
            puppeteerPath: await puppeteer.executablePath(),
            platform,
            env: process.env,
        });
        if (!candidate) {
            const failure = explainLaunchFailure('Browser was not found', platform);
            logger.error({ tried, fix: failure.fix }, 'PDF renderer found no Chrome / Chromium to launch');
            throw unavailable(failure);
        }

        const setting = ENV.PDF.CHROMIUM_NO_SANDBOX;
        let noSandbox = startWithoutSandbox(setting, platform, process.getuid?.());
        for (;;) {
            const args = ['--disable-dev-shm-usage', '--font-render-hinting=none', '--disable-gpu', '--no-first-run', '--disable-extensions'];
            if (noSandbox) args.push('--no-sandbox', '--disable-setuid-sandbox');
            const started = Date.now();
            try {
                const browser = await puppeteer.launch({ headless: true, executablePath: candidate.path, args });
                logger.info({ ms: Date.now() - started, executablePath: candidate.path, source: candidate.source, noSandbox }, 'PDF renderer browser launched');
                return browser;
            } catch (err) {
                const message = err instanceof Error ? err.message : String(err);
                const failure = explainLaunchFailure(message, platform, candidate.source === 'PUPPETEER_EXECUTABLE_PATH');
                if (failure.kind === 'sandbox' && !noSandbox && setting === 'auto') {
                    logger.warn({ executablePath: candidate.path }, "Chrome's sandbox can't start on this server; retrying without it (PDF_CHROMIUM_NO_SANDBOX=auto)");
                    noSandbox = true;
                    continue;
                }
                logger.error(
                    { err: message, executablePath: candidate.path, source: candidate.source, tried, noSandbox, cause: failure.kind, fix: failure.fix },
                    'PDF renderer failed to launch Chromium',
                );
                throw unavailable(failure);
            }
        }
    }

    private async getBrowser(): Promise<Browser> {
        if (this.closing) throw new HttpError('Server is shutting down', StatusCodes.SERVICE_UNAVAILABLE, { code: 'SHUTTING_DOWN' });
        if (!this.browserPromise) this.browserPromise = this.launch();
        const browser = await this.browserPromise;
        if (browser.connected) return browser;
        this.browserPromise = this.launch();
        return this.browserPromise;
    }

    /** No PDF for PDF_BROWSER_IDLE_SECONDS: Chromium's memory goes back to the server. The next render launches it again. */
    private async closeIdleBrowser(): Promise<void> {
        const pending = this.browserPromise;
        if (!pending || this.closing) return;
        this.browserPromise = null;
        try {
            const browser = await pending;
            this.closedIdle.add(browser);
            await browser.close();
            logger.info({ idleSeconds: ENV.PDF.BROWSER_IDLE_MS / 1000 }, 'PDF renderer browser closed after sitting unused; the next PDF starts it again');
        } catch {
            // Launch failed or the browser is already gone.
        }
    }

    check(): Promise<{ browser: string }> {
        return this.idle.use(async () => {
            const browser = await this.getBrowser();
            return { browser: await browser.version() };
        });
    }

    renderPdf(input: PdfRenderInput): Promise<Buffer> {
        return this.idle.use(() => this.render(input));
    }

    private async render(input: PdfRenderInput): Promise<Buffer> {
        const queuedAt = Date.now();
        return this.semaphore.run(async () => {
            const startedAt = Date.now();
            const timeout = ENV.PDF.RENDER_TIMEOUT_MS;
            const browser = await this.getBrowser();
            const context = await browser.createBrowserContext();
            try {
                const page = await context.newPage();
                try {
                    await page.setJavaScriptEnabled(false);
                    await page.setRequestInterception(true);
                    page.on('request', (request: HTTPRequest) => {
                        if (request.isInterceptResolutionHandled()) return;
                        if (ALLOWED_URL.test(request.url())) void request.continue();
                        else void request.abort('blockedbyclient');
                    });
                    page.setDefaultTimeout(timeout);
                    const margins = await this.fitMargins(page, input, timeout);
                    await page.setContent(input.html, { waitUntil: 'load', timeout });

                    const print = (footerHtml: string | undefined) =>
                        page.pdf({
                            format: input.pageSize,
                            landscape: input.orientation === 'landscape',
                            printBackground: true,
                            displayHeaderFooter: Boolean(input.headerHtml || input.footerHtml || input.footerPages),
                            headerTemplate: input.headerHtml ?? '<span></span>',
                            footerTemplate: footerHtml ?? '<span></span>',
                            margin: {
                                top: `${margins.top}mm`,
                                right: `${margins.right}mm`,
                                bottom: `${margins.bottom}mm`,
                                left: `${margins.left}mm`,
                            },
                            preferCSSPageSize: false,
                            outline: input.outline ?? false,
                            timeout,
                        });
                    let buffer: Buffer = Buffer.from(await print(input.footerHtml));
                    // First / last page footers (CRM-426): those pages come from prints with their own footer.
                    const swaps = input.footerPages ? footerSwaps(await pdfPageCount(buffer), input) : [];
                    if (swaps.length > 0) {
                        const prints: { index: number; pdf: Uint8Array }[] = [];
                        for (const swap of swaps) prints.push({ index: swap.index, pdf: await print(swap.footerHtml) });
                        const swapped = await swapPages(buffer, prints);
                        if (swapped) buffer = swapped;
                        else logger.warn({ ...input.meta }, 'PDF first / last page footer left out: the prints broke pages differently');
                    }
                    logger.info({ ...input.meta, ms: Date.now() - startedAt, waitMs: startedAt - queuedAt, bytes: buffer.length }, 'PDF rendered');
                    return buffer;
                } finally {
                    await page.close().catch(() => undefined);
                }
            } catch (err) {
                if (err instanceof HttpError) throw err;
                const message = err instanceof Error ? err.message : String(err);
                const timedOut = /timeout|timed out/i.test(message);
                logger.error({ ...input.meta, ms: Date.now() - startedAt, err: message }, 'PDF render failed');
                throw timedOut
                    ? new HttpError('PDF rendering timed out. Try a simpler template or fewer line items.', StatusCodes.GATEWAY_TIMEOUT, { code: 'PDF_RENDER_TIMEOUT' })
                    : new HttpError('PDF rendering failed. Please try again.', StatusCodes.INTERNAL_SERVER_ERROR, { code: 'PDF_RENDER_FAILED' });
            } finally {
                await context.close().catch(() => undefined);
            }
        });
    }

    /** The input's margins, with top / bottom grown to hold the header / footer as Chromium will print them. */
    private async fitMargins(page: Page, input: PdfRenderInput, timeout: number): Promise<PdfMargins> {
        if (!input.headerHtml && !input.footerHtml && !input.footerPages) return input.margins;
        await page.setViewport({ width: pageWidthPx(input.pageSize, input.orientation), height: 800 });
        await page.setContent(bandMeasureHtml(input.headerHtml, input.footerHtml), { waitUntil: 'load', timeout });
        const heightMm = async (selector: string) => {
            const box = await (await page.$(selector))?.boundingBox();
            return box ? pxToMm(box.height) : 0;
        };
        const headerMm = input.headerHtml ? await heightMm('#pdf-band-header') : 0;
        let footerMm = input.footerHtml ? await heightMm('#pdf-band-footer') : 0;
        // Every page keeps the bottom margin of the tallest footer, so the prints with other footers break alike.
        for (const footer of new Set(Object.values(input.footerPages ?? {}))) {
            await page.setContent(bandMeasureHtml(undefined, footer), { waitUntil: 'load', timeout });
            footerMm = Math.max(footerMm, await heightMm('#pdf-band-footer'));
        }
        const margins = fitMarginsToBands(input.margins, { headerMm, footerMm });
        if (margins.top !== input.margins.top || margins.bottom !== input.margins.bottom) {
            logger.info({ ...input.meta, top: margins.top, bottom: margins.bottom }, 'PDF margins grown to fit the header / footer');
        }
        return margins;
    }

    async shutdown(): Promise<void> {
        this.closing = true;
        this.idle.stop();
        await this.idleClosing;
        const pending = this.browserPromise;
        this.browserPromise = null;
        if (!pending) return;
        try {
            const browser = await pending;
            await browser.close();
            logger.info('PDF renderer browser closed');
        } catch {
            // Launch failed or the browser is already gone.
        }
    }
}

let renderer: PdfRenderer | null = null;

/** The process-wide renderer (created lazily; Chromium itself launches on the first render). */
export function getPdfRenderer(): PdfRenderer {
    if (!renderer) renderer = new PuppeteerPdfRenderer();
    return renderer;
}

/** Closes Chromium; called from the graceful shutdown in app.ts. */
export async function shutdownPdfRenderer(): Promise<void> {
    if (renderer) await renderer.shutdown();
}
