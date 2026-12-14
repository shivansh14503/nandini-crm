-- Recently viewed records (Jira CRM-496): a form's record picker opens on the records the user opened last, and the
-- Organizations list's Recently Viewed pill reads them too (it used Redis before, so it had none without Redis). One
-- row per user per record; the API keeps the newest 50 per user per module. A deleted user's rows go with them.
--
-- Safe to run again: guarded by the table's existence.
--
-- Must sort after every earlier migration (latest on main: 20270316090000_converted_lead_submodules).
BEGIN TRY

BEGIN TRAN;

-- CreateTable
IF OBJECT_ID(N'dbo.RecentView', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[RecentView] (
        [id] INT NOT NULL IDENTITY(1,1),
        [userId] INT NOT NULL,
        [module] NVARCHAR(40) NOT NULL,
        [recordId] NVARCHAR(64) NOT NULL,
        [viewedAt] DATETIME2 NOT NULL CONSTRAINT [RecentView_viewedAt_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [RecentView_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [RecentView_userId_module_recordId_key] UNIQUE NONCLUSTERED ([userId], [module], [recordId])
    );
    CREATE NONCLUSTERED INDEX [RecentView_userId_module_viewedAt_idx] ON [dbo].[RecentView]([userId], [module], [viewedAt]);
    CREATE NONCLUSTERED INDEX [RecentView_module_recordId_idx] ON [dbo].[RecentView]([module], [recordId]);
    ALTER TABLE [dbo].[RecentView] ADD CONSTRAINT [RecentView_userId_fkey] FOREIGN KEY ([userId])
        REFERENCES [dbo].[Users]([Id]) ON DELETE CASCADE ON UPDATE NO ACTION;
END;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
