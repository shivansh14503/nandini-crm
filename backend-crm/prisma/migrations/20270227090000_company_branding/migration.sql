-- CRM-417: a company's own branding for its PDFs: logo and seal (PdfAsset keys) and brand colour (hex).
ALTER TABLE [dbo].[Company] ADD
    [logoAssetKey] NVARCHAR(80) NULL,
    [sealAssetKey] NVARCHAR(80) NULL,
    [brandColor] NVARCHAR(7) NULL;
