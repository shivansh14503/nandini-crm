-- Admin › Quotation Settings is removed (Jira CRM-355). The one setting kept, which PDF template a quotation issued
-- from each company prints with, moves onto the company (Admin › Company Details › Edit company). Saved choices that
-- still name a Quotation template are carried over; the rest of the setting (Round Off, per-company Validation Period /
-- Terms / Payment Terms defaults) is dropped.
BEGIN TRY

BEGIN TRAN;

-- AlterTable
-- Guarded so a retry after a failed run does not trip over a column that is already there.
IF COL_LENGTH(N'dbo.Company', N'quotationPdfTemplateId') IS NULL
    ALTER TABLE [dbo].[Company] ADD [quotationPdfTemplateId] NVARCHAR(50);

-- OPENJSON returns [key] / [value] in Latin1_General_BIN2; COLLATE DATABASE_DEFAULT lets them be compared with
-- the table columns whatever the database collation is (SQL Server error 468 otherwise).
EXEC('
UPDATE c
SET [quotationPdfTemplateId] = m.[templateId]
FROM [dbo].[Company] c
INNER JOIN (
    SELECT o.[key] COLLATE DATABASE_DEFAULT AS [companyId],
           JSON_VALUE(o.[value], N''$.pdfTemplateId'') COLLATE DATABASE_DEFAULT AS [templateId]
    FROM [dbo].[ModuleSetting] s
    CROSS APPLY OPENJSON(s.[valueJson], N''$.companies'') o
    WHERE s.[module] = N''company'' AND s.[key] = N''sales.quotationSettings'' AND ISJSON(s.[valueJson]) = 1
) m ON m.[companyId] = c.[id] COLLATE DATABASE_DEFAULT
INNER JOIN [dbo].[PdfTemplate] t ON t.[id] COLLATE DATABASE_DEFAULT = m.[templateId] AND t.[module] = N''QUOTATION'' AND t.[isDeleted] = 0;
');

DELETE FROM [dbo].[ModuleSetting] WHERE [module] = N'company' AND [key] = N'sales.quotationSettings';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
