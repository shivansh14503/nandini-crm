-- Draft and Publish for PDF templates (Jira CRM-366): the builder saves to PdfTemplate.draftJson, Publish copies it to
-- documentJson as a new PdfTemplateVersion. Every existing template's current document becomes its version 1.
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[PdfTemplate] ADD [draftJson] NVARCHAR(max),
[draftSavedAt] DATETIME2,
[draftSavedBy] NVARCHAR(50),
[publishedVersionNo] INT NOT NULL CONSTRAINT [PdfTemplate_publishedVersionNo_df] DEFAULT 1;

-- CreateTable
CREATE TABLE [dbo].[PdfTemplateVersion] (
    [id] NVARCHAR(50) NOT NULL,
    [templateId] NVARCHAR(50) NOT NULL,
    [versionNo] INT NOT NULL,
    [documentJson] NVARCHAR(max) NOT NULL,
    [schemaVersion] INT NOT NULL,
    [note] NVARCHAR(max),
    [createdBy] NVARCHAR(50) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PdfTemplateVersion_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [PdfTemplateVersion_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [PdfTemplateVersion_templateId_versionNo_key] UNIQUE NONCLUSTERED ([templateId],[versionNo])
);

-- AddForeignKey
ALTER TABLE [dbo].[PdfTemplateVersion] ADD CONSTRAINT [PdfTemplateVersion_templateId_fkey] FOREIGN KEY ([templateId]) REFERENCES [dbo].[PdfTemplate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- Version 1 of every template (deleted ones too, so a restored row has its history): its document as it is now, by
-- whoever last saved it, at that time. No JSON is parsed here (schemaVersion is 1 for every stored document today).
EXEC('
INSERT INTO [dbo].[PdfTemplateVersion] ([id], [templateId], [versionNo], [documentJson], [schemaVersion], [note], [createdBy], [createdAt])
SELECT CONVERT(NVARCHAR(50), NEWID()), t.[id], 1, t.[documentJson], 1, NULL, COALESCE(t.[updatedBy], t.[createdBy]), t.[updatedAt]
FROM [dbo].[PdfTemplate] t;
');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
