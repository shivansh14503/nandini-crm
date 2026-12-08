-- Company profile extras (admin plan ORG-01, Jira CRM-295).
--
--   CompanySettings.fyStartMonth   month the financial year starts (1-12, 4 = April), now a company setting that
--                                  Document Series, forecasts and reports read. Moved from
--                                  DocumentSeriesSettings.fyStartMonth: a value saved there is kept.
--   CompanySettings.logo*          the company logo (PNG / JPEG / WebP, at most 1 MB) the app header, the sign-in page,
--                                  emails and PDFs show; NULL = the built-in logo.
--
-- Safe to run again: every statement is guarded.
--
-- Must sort after every earlier migration (latest on main: 20270204090000_quotation_exchange_rate).
BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'dbo.CompanySettings', N'fyStartMonth') IS NULL
ALTER TABLE [dbo].[CompanySettings] ADD [fyStartMonth] INT NOT NULL CONSTRAINT [CompanySettings_fyStartMonth_df] DEFAULT 4;

IF COL_LENGTH(N'dbo.CompanySettings', N'logoData') IS NULL
ALTER TABLE [dbo].[CompanySettings] ADD
    [logoData] VARBINARY(MAX) NULL,
    [logoMimeType] NVARCHAR(20) NULL,
    [logoFileName] NVARCHAR(200) NULL,
    [logoUpdatedAt] DATETIME2 NULL;

IF COL_LENGTH(N'dbo.DocumentSeriesSettings', N'fyStartMonth') IS NOT NULL
BEGIN
    EXEC(N'
    MERGE [dbo].[CompanySettings] AS target
    USING (SELECT [fyStartMonth] FROM [dbo].[DocumentSeriesSettings] WHERE [id] = 1) AS source
    ON target.[id] = 1
    WHEN MATCHED THEN UPDATE SET [fyStartMonth] = source.[fyStartMonth]
    WHEN NOT MATCHED THEN INSERT ([id], [companyState], [fyStartMonth], [updatedAt]) VALUES (1, N'''', source.[fyStartMonth], CURRENT_TIMESTAMP);
    ');
    ALTER TABLE [dbo].[DocumentSeriesSettings] DROP CONSTRAINT [DocumentSeriesSettings_fyStartMonth_df];
    ALTER TABLE [dbo].[DocumentSeriesSettings] DROP COLUMN [fyStartMonth];
END;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
