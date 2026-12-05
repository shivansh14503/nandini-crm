-- Export limit per role (admin plan DAT-05 PR A, Jira CRM-262): the most rows one list export may hold for the role's
-- users (Admin › Roles). NULL = only the system limit (every existing role). Ignored for Super Admin.
--
-- Safe to run again. Must sort after every earlier migration (latest on main: 20270126090000_import_mappings).
BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'dbo.Roles', N'exportRowLimit') IS NULL
    ALTER TABLE [dbo].[Roles] ADD [exportRowLimit] INT NULL;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
