-- A company's quotations can print with several PDF templates, and a template can serve several companies (Jira
-- CRM-359): the links move from Company.quotationPdfTemplateId into the CompanyPdfTemplate table, then the column goes.
BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[CompanyPdfTemplate] (
    [companyId] NVARCHAR(50) NOT NULL,
    [templateId] NVARCHAR(50) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CompanyPdfTemplate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [CompanyPdfTemplate_pkey] PRIMARY KEY CLUSTERED ([companyId],[templateId])
);

CREATE NONCLUSTERED INDEX [CompanyPdfTemplate_templateId_idx] ON [dbo].[CompanyPdfTemplate]([templateId]);

ALTER TABLE [dbo].[CompanyPdfTemplate] ADD CONSTRAINT [CompanyPdfTemplate_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE [dbo].[CompanyPdfTemplate] ADD CONSTRAINT [CompanyPdfTemplate_templateId_fkey] FOREIGN KEY ([templateId]) REFERENCES [dbo].[PdfTemplate]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- Each company's one template becomes its first link (only templates that still exist).
EXEC('
INSERT INTO [dbo].[CompanyPdfTemplate] ([companyId], [templateId])
SELECT c.[id], c.[quotationPdfTemplateId]
FROM [dbo].[Company] c
INNER JOIN [dbo].[PdfTemplate] t ON t.[id] = c.[quotationPdfTemplateId] AND t.[module] = N''QUOTATION'' AND t.[isDeleted] = 0
WHERE c.[quotationPdfTemplateId] IS NOT NULL;
');

-- AlterTable
ALTER TABLE [dbo].[Company] DROP COLUMN [quotationPdfTemplateId];

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
