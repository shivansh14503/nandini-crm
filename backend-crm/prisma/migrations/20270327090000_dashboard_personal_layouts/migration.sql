BEGIN TRY

BEGIN TRAN;

-- Dashboard redesign, phase 3 (Jira CRM-596): a dashboard's default period, and each user's own arrangement of a role
-- dashboard (their kept, added, moved and resized widgets; deleting the row is "Reset to my role's default").

-- AlterTable
ALTER TABLE [dbo].[Dashboard] ADD [defaultPeriod] NVARCHAR(20);

-- CreateTable
CREATE TABLE [dbo].[DashboardPersonalLayout] (
    [dashboardId] NVARCHAR(50) NOT NULL,
    [owner] NVARCHAR(50) NOT NULL,
    [widgetsJson] NVARCHAR(MAX) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DashboardPersonalLayout_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DashboardPersonalLayout_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [DashboardPersonalLayout_pkey] PRIMARY KEY CLUSTERED ([dashboardId],[owner])
);

-- AddForeignKey
ALTER TABLE [dbo].[DashboardPersonalLayout] ADD CONSTRAINT [DashboardPersonalLayout_dashboardId_fkey] FOREIGN KEY ([dashboardId]) REFERENCES [dbo].[Dashboard]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
