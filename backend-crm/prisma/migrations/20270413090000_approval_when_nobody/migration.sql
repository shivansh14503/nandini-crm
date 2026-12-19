BEGIN TRY

BEGIN TRAN;

-- What a step that finds nobody to ask does (CRM-651): ask the Automation admins (the default, also for every
-- existing process) or skip the step.
ALTER TABLE [dbo].[ApprovalProcess] ADD [whenNobody] NVARCHAR(10) NOT NULL CONSTRAINT [ApprovalProcess_whenNobody_df] DEFAULT 'admins';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
