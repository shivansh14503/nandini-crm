import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import {
  createBlock,
  createSection,
  renameDocumentAssetKeys,
  type PdfDocument,
} from "./document/index.js";
import { pdfAssetService, type PdfAssetDto } from "./pdfAsset.service.js";
import { pdfTemplateService } from "./pdfTemplate.service.js";
import {
  TEMPLATE_FILE_FORMAT,
  TEMPLATE_FILE_VERSION,
} from "./pdfTemplate.validator.js";
import { QUOTATION_FACTORY } from "./systemTemplates/types.js";
import {
  admin,
  baseDoc,
  httpError,
  restoreDelegates,
  setup,
} from "./testing/templateDb.js";

/** Template files (CRM-429): export with images inline, import as a new inactive template. */

const PNG = (tag: number) =>
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, tag]);

/** A design with a logo and an image block (two uploaded images). */
const docWithImages = (
  logo = "logo-acme-aaaaaa",
  picture = "logo-stamp-bbbbbb",
): PdfDocument => {
  const doc = baseDoc();
  doc.theme.logoAssetKey = logo;
  const image = createBlock("image", QUOTATION_FACTORY);
  image.props.source = "asset";
  image.props.assetKey = picture;
  doc.body.push(createSection([100], [[image]]));
  return doc;
};

const imageKeys = (doc: PdfDocument) => [
  doc.theme.logoAssetKey,
  doc.body[1].columns[0].blocks[0].type === "image"
    ? doc.body[1].columns[0].blocks[0].props.assetKey
    : undefined,
];

/** An in-memory image store behind pdfAssetService.find / upload. */
function stubAssets(initial: Record<string, Buffer> = {}) {
  const store = new Map(
    Object.entries(initial).map(([key, data]) => [
      key,
      { data, mimeType: "image/png", fileName: `${key}.png` },
    ]),
  );
  const uploads: { key?: string; fileName: string }[] = [];
  mock.method(
    pdfAssetService,
    "find",
    async (key: string) => store.get(key) ?? null,
  );
  mock.method(
    pdfAssetService,
    "upload",
    async (body: {
      fileName: string;
      mimeType: string;
      data: string;
      key?: string;
    }): Promise<PdfAssetDto> => {
      uploads.push({ key: body.key, fileName: body.fileName });
      const key = body.key ?? `logo-new-${uploads.length}`;
      store.set(key, {
        data: Buffer.from(body.data, "base64"),
        mimeType: body.mimeType,
        fileName: body.fileName,
      });
      return {
        key,
        fileName: body.fileName,
        mimeType: body.mimeType,
        sizeBytes: 9,
        url: `/api/pdf-assets/${key}`,
        createdAt: "",
      };
    },
  );
  return { store, uploads };
}

describe("PDF template files (CRM-429)", () => {
  let db: ReturnType<typeof setup>;
  beforeEach(() => {
    db = setup();
  });
  afterEach(() => {
    restoreDelegates();
    mock.restoreAll();
  });

  const create = (document: PdfDocument, name = "Export quote") =>
    pdfTemplateService.create(
      { name, module: "QUOTATION", description: "For exports", document },
      admin,
    );

  it("exports the published design with the images it uses", async () => {
    stubAssets({
      "logo-acme-aaaaaa": PNG(1),
      "logo-stamp-bbbbbb": PNG(2),
      "logo-unused-cccccc": PNG(3),
    });
    const created = await create(docWithImages());
    const { fileName, file } = await pdfTemplateService.exportFile(
      created.id,
      {},
      admin,
    );
    assert.equal(fileName, "export-quote.pdf-template.json");
    assert.equal(file.format, TEMPLATE_FILE_FORMAT);
    assert.equal(file.formatVersion, TEMPLATE_FILE_VERSION);
    assert.deepEqual(file.template, {
      name: "Export quote",
      module: "QUOTATION",
      description: "For exports",
    });
    assert.deepEqual(file.document, created.document);
    assert.deepEqual(
      file.images.map((i) => [
        i.key,
        Buffer.from(i.data, "base64").equals(
          PNG(i.key === "logo-acme-aaaaaa" ? 1 : 2),
        ),
      ]),
      [
        ["logo-acme-aaaaaa", true],
        ["logo-stamp-bbbbbb", true],
      ],
    );
    assert.equal(db.audits.at(-1)?.action, "EXPORT");
  });

  it("exports the draft when asked, and leaves out images the store no longer has", async () => {
    stubAssets({ "logo-acme-aaaaaa": PNG(1) });
    const created = await create(baseDoc());
    const saved = await pdfTemplateService.update(
      created.id,
      { version: created.version, document: docWithImages() },
      admin,
    );
    const published = await pdfTemplateService.exportFile(
      created.id,
      { which: "published" },
      admin,
    );
    assert.deepEqual(published.file.document, saved.document);
    assert.deepEqual(published.file.images, []);
    const draft = await pdfTemplateService.exportFile(
      created.id,
      { which: "draft" },
      admin,
    );
    assert.deepEqual(draft.file.document, saved.draft);
    assert.deepEqual(
      draft.file.images.map((i) => i.key),
      ["logo-acme-aaaaaa"],
    );
  });

  it("imports a file as a new inactive template, keeping free image keys", async () => {
    const assets = stubAssets({
      "logo-acme-aaaaaa": PNG(1),
      "logo-stamp-bbbbbb": PNG(2),
    });
    const source = await create(docWithImages());
    const { file } = await pdfTemplateService.exportFile(source.id, {}, admin);
    assets.store.clear(); // another CRM: none of the images exist there yet
    const result = await pdfTemplateService.importFile(
      JSON.parse(JSON.stringify(file)),
      admin,
    );
    assert.equal(
      result.template.name,
      "Export quote (Imported)",
      "the name is taken, so it gets a suffix",
    );
    assert.equal(result.template.isActive, false);
    assert.equal(result.template.isDefault, false);
    assert.equal(result.template.publishedVersionNo, 1);
    assert.deepEqual(result.template.document, source.document);
    assert.deepEqual(
      [result.imagesAdded, result.imagesReused, result.imagesMissing],
      [2, 0, []],
    );
    assert.deepEqual(
      assets.uploads.map((u) => u.key),
      ["logo-acme-aaaaaa", "logo-stamp-bbbbbb"],
    );
    assert.equal(db.versions.at(-1)?.note, "Imported from a template file");
    assert.equal(db.audits.at(-1)?.action, "IMPORT");
  });

  it("reuses the same picture and renames a key another picture holds", async () => {
    const assets = stubAssets({
      "logo-acme-aaaaaa": PNG(1),
      "logo-stamp-bbbbbb": PNG(2),
    });
    const source = await create(docWithImages(), "Domestic quote");
    const { file } = await pdfTemplateService.exportFile(source.id, {}, admin);
    assets.store.set("logo-stamp-bbbbbb", {
      data: PNG(9),
      mimeType: "image/png",
      fileName: "other.png",
    });
    const second = await pdfTemplateService.importFile(file, admin);
    const third = await pdfTemplateService.importFile(file, admin);
    assert.deepEqual(
      [second.template.name, third.template.name],
      ["Domestic quote (Imported)", "Domestic quote (Imported 2)"],
    );
    assert.deepEqual([second.imagesAdded, second.imagesReused], [1, 1]);
    assert.deepEqual(imageKeys(second.template.document), [
      "logo-acme-aaaaaa",
      "logo-new-1",
    ]);
    assert.equal(
      assets.uploads[0].key,
      undefined,
      "a taken key is not sent again",
    );
  });

  it("reports images neither the file nor this CRM has", async () => {
    stubAssets({});
    const source = await create(docWithImages());
    const { file } = await pdfTemplateService.exportFile(source.id, {}, admin);
    const result = await pdfTemplateService.importFile(file, admin);
    assert.deepEqual(result.imagesMissing, [
      "logo-acme-aaaaaa",
      "logo-stamp-bbbbbb",
    ]);
  });

  it("refuses other files, newer formats and designs that do not fit this CRM, storing nothing", async () => {
    const assets = stubAssets({
      "logo-acme-aaaaaa": PNG(1),
      "logo-stamp-bbbbbb": PNG(2),
    });
    const source = await create(docWithImages());
    const { file } = await pdfTemplateService.exportFile(source.id, {}, admin);
    assets.store.clear();
    await assert.rejects(
      pdfTemplateService.importFile({ hello: "world" }, admin),
      (err: unknown) =>
        httpError(400)(err) &&
        (err as Error).message === "This is not a PDF template file.",
    );
    await assert.rejects(
      pdfTemplateService.importFile(
        { ...file, formatVersion: TEMPLATE_FILE_VERSION + 1 },
        admin,
      ),
      (err: unknown) =>
        httpError(400)(err) && /newer version/.test((err as Error).message),
    );
    const broken = structuredClone(file);
    const field = createBlock("field", QUOTATION_FACTORY);
    field.props.path = "custom.doesNotExist";
    broken.document.body[0].columns[0].blocks.push(field);
    await assert.rejects(
      pdfTemplateService.importFile(broken, admin),
      httpError(400),
    );
    assert.equal(assets.uploads.length, 0);
    assert.equal(db.templates.length, 1);
  });

  it("renames image keys everywhere the design uses them", () => {
    const doc = docWithImages("a", "b");
    doc.theme.sealAssetKey = "b";
    doc.theme.letterhead = { assetKey: "a", pages: "all" };
    const renamed = renameDocumentAssetKeys(doc, { a: "x" });
    assert.deepEqual(imageKeys(renamed), ["x", "b"]);
    assert.equal(renamed.theme.sealAssetKey, "b");
    assert.equal(renamed.theme.letterhead?.assetKey, "x");
    assert.equal(doc.theme.logoAssetKey, "a", "the original is untouched");
  });
});
