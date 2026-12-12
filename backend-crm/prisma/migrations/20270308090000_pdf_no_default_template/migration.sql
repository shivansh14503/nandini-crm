-- No default PDF template any more (Jira CRM-451). Users pick the template in the Print / PDF menu, and a module
-- whose templates are all inactive (or that has none) shows no Print / PDF button. The per-module default flag is
-- dropped with its default constraint; nothing else stored it. Which templates exist and which are active is unchanged.
--
-- Safe to run again: guarded by the column's existence.
--
-- Must sort after every earlier migration (latest on main: 20270307090000_multiple_tally_serials).
BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'dbo.PdfTemplate', N'isDefault') IS NOT NULL
BEGIN
    IF OBJECT_ID(N'dbo.PdfTemplate_isDefault_df', N'D') IS NOT NULL
        ALTER TABLE [dbo].[PdfTemplate] DROP CONSTRAINT [PdfTemplate_isDefault_df];
    ALTER TABLE [dbo].[PdfTemplate] DROP COLUMN [isDefault];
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
