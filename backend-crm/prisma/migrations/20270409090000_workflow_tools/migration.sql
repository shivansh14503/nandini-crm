BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[WorkflowRule] ADD [logSkipped] BIT NOT NULL CONSTRAINT [WorkflowRule_logSkipped_df] DEFAULT 0;

-- AlterTable
ALTER TABLE [dbo].[WorkflowWait] ADD [startedBy] NVARCHAR(50);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
