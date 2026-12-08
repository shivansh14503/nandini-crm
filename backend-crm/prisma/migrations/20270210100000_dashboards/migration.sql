BEGIN TRY

BEGIN TRAN;

-- Dashboards (admin plan RPT-01, Jira CRM-322): role and personal dashboards, and the one each user opens on.

-- AlterTable
ALTER TABLE [dbo].[UserPreference] ADD [homeDashboardId] NVARCHAR(50);

-- CreateTable
CREATE TABLE [dbo].[Dashboard] (
    [id] NVARCHAR(50) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [description] NVARCHAR(MAX),
    [scope] NVARCHAR(10) NOT NULL,
    [owner] NVARCHAR(50) NOT NULL,
    [roleIdsJson] NVARCHAR(MAX),
    [widgetsJson] NVARCHAR(MAX) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Dashboard_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [Dashboard_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [Dashboard_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Dashboard_owner_idx] ON [dbo].[Dashboard]([owner]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Dashboard_scope_idx] ON [dbo].[Dashboard]([scope]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
