BEGIN TRY

BEGIN TRAN;

-- Dashboard redesign, phase 5 (Jira CRM-606): monthly goals. One row per person, figure (won | leads | activities) and
-- the month the goal applies from; a month's goal is the newest row at or before it. Rows go with their user.

-- CreateTable
CREATE TABLE [dbo].[UserGoal] (
    [userId] INT NOT NULL,
    [metric] NVARCHAR(30) NOT NULL,
    [month] NVARCHAR(7) NOT NULL,
    [target] DECIMAL(18,2),
    [setBy] NVARCHAR(50) NOT NULL,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [UserGoal_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [UserGoal_pkey] PRIMARY KEY CLUSTERED ([userId],[metric],[month])
);

-- AddForeignKey
ALTER TABLE [dbo].[UserGoal] ADD CONSTRAINT [UserGoal_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[Users]([Id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
