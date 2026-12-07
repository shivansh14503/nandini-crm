-- The opportunity drawer no longer offers "Revise Quote" (Jira CRM-289): once an opportunity has a quotation its
-- button is "View Quote", which opens the latest one. Quotation.opportunitySyncedAt (CRM-250) only told the drawer
-- whether the opportunity was edited after its latest quotation, so it goes.
--
-- Safe to run again: the statement is guarded.
--
-- Must sort after every earlier migration (latest on main: 20270201090000_indiamart_leads).
BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'dbo.Quotation', N'opportunitySyncedAt') IS NOT NULL
    ALTER TABLE [dbo].[Quotation] DROP COLUMN [opportunitySyncedAt];

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
