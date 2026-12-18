BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[WorkflowCursor] (
    [ruleId] NVARCHAR(50) NOT NULL,
    [slot] NVARCHAR(30) NOT NULL,
    [lastUsername] NVARCHAR(50) NOT NULL,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [WorkflowCursor_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [WorkflowCursor_pkey] PRIMARY KEY CLUSTERED ([ruleId],[slot])
);

-- AddForeignKey
ALTER TABLE [dbo].[WorkflowCursor] ADD CONSTRAINT [WorkflowCursor_ruleId_fkey] FOREIGN KEY ([ruleId]) REFERENCES [dbo].[WorkflowRule]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
