-- Admin › Quotation Settings is removed (Jira CRM-355). The one setting kept, which PDF template a quotation issued
-- from each company prints with, moves onto the company (Admin › Company Details › Edit company). Saved choices that
-- still name a Quotation template are carried over; the rest of the setting (Round Off, per-company Validation Period /
-- Terms / Payment Terms defaults) is dropped.
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[Company] ADD [quotationPdfTemplateId] NVARCHAR(50);

EXEC('
UPDATE c
SET [quotationPdfTemplateId] = m.[templateId]
FROM [dbo].[Company] c
INNER JOIN (
    SELECT o.[key] AS [companyId], JSON_VALUE(o.[value], N''$.pdfTemplateId'') AS [templateId]
    FROM [dbo].[ModuleSetting] s
    CROSS APPLY OPENJSON(s.[valueJson], N''$.companies'') o
    WHERE s.[module] = N''company'' AND s.[key] = N''sales.quotationSettings'' AND ISJSON(s.[valueJson]) = 1
) m ON m.[companyId] = c.[id]
INNER JOIN [dbo].[PdfTemplate] t ON t.[id] = m.[templateId] AND t.[module] = N''QUOTATION'' AND t.[isDeleted] = 0;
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
