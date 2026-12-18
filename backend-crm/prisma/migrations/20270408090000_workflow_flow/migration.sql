BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[WorkflowRule] ADD [elseActionsJson] NVARCHAR(max),
[stopLater] BIT NOT NULL CONSTRAINT [WorkflowRule_stopLater_df] DEFAULT 0;

-- CreateTable
CREATE TABLE [dbo].[WorkflowWait] (
    [id] NVARCHAR(50) NOT NULL,
    [ruleId] NVARCHAR(50) NOT NULL,
    [entityId] NVARCHAR(50) NOT NULL,
    [branch] NVARCHAR(4) NOT NULL,
    [nextAction] INT NOT NULL,
    [resumeAt] DATETIME2 NOT NULL,
    [recheck] BIT NOT NULL CONSTRAINT [WorkflowWait_recheck_df] DEFAULT 1,
    [runKey] NVARCHAR(100) NOT NULL,
    [trigger] NVARCHAR(60) NOT NULL,
    [depth] INT NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [WorkflowWait_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [WorkflowWait_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowWait_resumeAt_idx] ON [dbo].[WorkflowWait]([resumeAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowWait_ruleId_idx] ON [dbo].[WorkflowWait]([ruleId]);

-- AddForeignKey
ALTER TABLE [dbo].[WorkflowWait] ADD CONSTRAINT [WorkflowWait_ruleId_fkey] FOREIGN KEY ([ruleId]) REFERENCES [dbo].[WorkflowRule]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
