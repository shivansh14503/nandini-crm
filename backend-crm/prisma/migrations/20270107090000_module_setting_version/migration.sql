-- Settings registry (admin plan F-01, Jira CRM-211): a version per module setting, bumped by every save, so a save
-- from a screen that was opened before someone else saved is refused (409) instead of overwriting their change.
BEGIN TRY

BEGIN TRAN;

ALTER TABLE [dbo].[ModuleSetting] ADD [version] INT NOT NULL CONSTRAINT [ModuleSetting_version_df] DEFAULT 1;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
