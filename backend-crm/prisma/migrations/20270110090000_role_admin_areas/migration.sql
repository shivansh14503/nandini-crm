-- Admin areas per role (admin plan SEC-10, Jira CRM-220).
--
--   Roles.adminAreasJson   the admin areas a role holds, as a JSON array of area keys (users, company, customization,
--                          automation, sales, service, channels, data, monitoring). NULL while `adminPanel` is on means
--                          full admin: every area, including areas added later. No backfill: every role that opens the
--                          admin panel today reads as a full admin, so nobody's access changes on deploy.
--
-- Must sort after every earlier migration (latest on main: 20270109090000_password_history).
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[Roles] ADD [adminAreasJson] NVARCHAR(MAX) NULL;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
