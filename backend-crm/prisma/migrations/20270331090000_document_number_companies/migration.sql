-- Customizable document numbering, phase 2 (Jira CRM-602): company Number codes, counting per issuing company and
-- scheduled changes.
--
--   Company                  numberCode added: the code `{company}` writes. The principal company takes the company
--                            code of Admin › Document Series (DocumentSeriesSettings.companyPrefix), which then goes.
--   DocumentSeries           perCompany added (quotations can count per issuing company).
--   DocumentSeriesSchedule   new: a series' change that takes over on its applies-from day.
BEGIN TRY

BEGIN TRAN;

ALTER TABLE [dbo].[Company] ADD [numberCode] NVARCHAR(10) NULL;

EXEC(N'
UPDATE [dbo].[Company]
SET [numberCode] = LEFT(s.[companyPrefix], 10)
FROM [dbo].[DocumentSeriesSettings] s
WHERE s.[id] = 1 AND s.[companyPrefix] <> N'''' AND [dbo].[Company].[kind] = N''principal'';
');

ALTER TABLE [dbo].[DocumentSeriesSettings] DROP CONSTRAINT [DocumentSeriesSettings_companyPrefix_df];
ALTER TABLE [dbo].[DocumentSeriesSettings] DROP COLUMN [companyPrefix];

ALTER TABLE [dbo].[DocumentSeries] ADD [perCompany] BIT NOT NULL CONSTRAINT [DocumentSeries_perCompany_df] DEFAULT 0;

CREATE TABLE [dbo].[DocumentSeriesSchedule] (
    [module] NVARCHAR(30) NOT NULL,
    [pattern] NVARCHAR(100) NOT NULL,
    [resetPeriod] NVARCHAR(15) NOT NULL,
    [allCaps] BIT NOT NULL,
    [startingNumber] INT NOT NULL,
    [perCompany] BIT NOT NULL,
    [appliesFrom] DATE NOT NULL,
    [updatedBy] NVARCHAR(50),
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DocumentSeriesSchedule_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [DocumentSeriesSchedule_pkey] PRIMARY KEY CLUSTERED ([module]),
    CONSTRAINT [DocumentSeriesSchedule_module_fkey] FOREIGN KEY ([module]) REFERENCES [dbo].[DocumentSeries]([module]) ON DELETE CASCADE ON UPDATE NO ACTION
);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
