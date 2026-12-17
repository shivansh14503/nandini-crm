-- Customizable document numbering, phase 1 (Jira CRM-601): each series becomes a pattern of fixed text and blocks
-- (`{company}/L/{fy}/{seq:4}`) with a reset period, replacing the fixed prefix / company prefix / financial year /
-- digits / suffix shape and the page-wide separator.
--
--   SequenceCounter.prefix   10 → 60 characters: counters are named per period (`QT@2026-12`, `DP@2026-12-17`).
--   DocumentSeries           pattern, resetPeriod, allCaps added; every saved series gets the pattern that gives exactly
--                            the numbers it gave before (resetting every financial year, as every series did), then the
--                            old columns go.
--   DocumentSeriesSettings   separator goes (separators are part of each pattern now).
BEGIN TRY

BEGIN TRAN;

ALTER TABLE [dbo].[SequenceCounter] DROP CONSTRAINT [SequenceCounter_pkey];
ALTER TABLE [dbo].[SequenceCounter] ALTER COLUMN [prefix] NVARCHAR(60) NOT NULL;
ALTER TABLE [dbo].[SequenceCounter] ADD CONSTRAINT [SequenceCounter_pkey] PRIMARY KEY CLUSTERED ([prefix]);

ALTER TABLE [dbo].[DocumentSeries] ADD
    [pattern] NVARCHAR(100) NOT NULL CONSTRAINT [DocumentSeries_pattern_df] DEFAULT N'',
    [resetPeriod] NVARCHAR(15) NOT NULL CONSTRAINT [DocumentSeries_resetPeriod_df] DEFAULT N'financialYear',
    [allCaps] BIT NOT NULL CONSTRAINT [DocumentSeries_allCaps_df] DEFAULT 1;

-- [company prefix] SEP [module prefix] SEP [financial year] SEP [running number] SEP [suffix], blank parts left out
-- with their separator (the old documentSeries.format.ts). No settings row = the old defaults: no company prefix, "/".
EXEC(N'
DECLARE @sep NVARCHAR(1) = COALESCE((SELECT [separator] FROM [dbo].[DocumentSeriesSettings] WHERE [id] = 1), N''/'');
DECLARE @company NVARCHAR(15) = COALESCE((SELECT [companyPrefix] FROM [dbo].[DocumentSeriesSettings] WHERE [id] = 1), N'''');
UPDATE [dbo].[DocumentSeries] SET
    [pattern] = CASE WHEN [includeCompanyPrefix] = 1 AND @company <> N'''' THEN N''{company}'' + @sep ELSE N'''' END
        + [modulePrefix] + @sep + N''{fy}'' + @sep + N''{seq:'' + CAST([padLength] AS NVARCHAR(2)) + N''}''
        + CASE WHEN [suffix] <> N'''' THEN @sep + [suffix] ELSE N'''' END,
    [resetPeriod] = N''financialYear'',
    [allCaps] = 1;
');

ALTER TABLE [dbo].[DocumentSeries] DROP CONSTRAINT [DocumentSeries_pattern_df];
ALTER TABLE [dbo].[DocumentSeries] DROP CONSTRAINT [DocumentSeries_includeCompanyPrefix_df];
ALTER TABLE [dbo].[DocumentSeries] DROP CONSTRAINT [DocumentSeries_includeFinancialYear_df];
ALTER TABLE [dbo].[DocumentSeries] DROP CONSTRAINT [DocumentSeries_suffix_df];
ALTER TABLE [dbo].[DocumentSeries] DROP CONSTRAINT [DocumentSeries_padLength_df];
ALTER TABLE [dbo].[DocumentSeries] DROP CONSTRAINT [DocumentSeries_resetEachFinancialYear_df];
ALTER TABLE [dbo].[DocumentSeries] DROP COLUMN [modulePrefix], [includeCompanyPrefix], [includeFinancialYear], [suffix], [padLength], [resetEachFinancialYear];

ALTER TABLE [dbo].[DocumentSeriesSettings] DROP CONSTRAINT [DocumentSeriesSettings_separator_df];
ALTER TABLE [dbo].[DocumentSeriesSettings] DROP COLUMN [separator];

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
