BEGIN TRY

BEGIN TRAN;

-- Pulse, daily goals (Jira CRM-713): how many calls, meetings and follow-ups a person is to get done on a working day. One row
-- per person, figure (calls | meetings | followUps) and the day the goal applies from; a day's goal is the newest row at or
-- before it. Rows go with their user.

-- CreateTable
CREATE TABLE [dbo].[DailyGoal] (
    [userId] INT NOT NULL,
    [metric] NVARCHAR(20) NOT NULL,
    [day] DATE NOT NULL,
    [target] INT,
    [setBy] NVARCHAR(50) NOT NULL,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DailyGoal_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [DailyGoal_pkey] PRIMARY KEY CLUSTERED ([userId],[metric],[day])
);

-- AddForeignKey
ALTER TABLE [dbo].[DailyGoal] ADD CONSTRAINT [DailyGoal_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[Users]([Id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
