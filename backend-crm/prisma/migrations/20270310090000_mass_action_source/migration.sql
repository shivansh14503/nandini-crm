-- Bulk update from a list's Bulk action menu (Jira CRM-467): a mass update run is started either from Admin › Data ›
-- Mass Update / Admin › Users (source 'admin', every run so far) or by any user with Edit rights from a list's
-- selection (source 'list'). Admin runs stay one at a time across the app; list runs are one at a time per user.
--
-- Safe to run again: guarded by the column's existence.
--
-- Must sort after every earlier migration (latest on main: 20270309090000_product_hsn_code_index).
BEGIN TRY

BEGIN TRAN;

-- AlterTable
IF COL_LENGTH(N'dbo.MassAction', N'source') IS NULL
    ALTER TABLE [dbo].[MassAction] ADD [source] NVARCHAR(20) NOT NULL CONSTRAINT [MassAction_source_df] DEFAULT 'admin';

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'MassAction_requestedById_status_idx' AND object_id = OBJECT_ID(N'dbo.MassAction'))
    CREATE NONCLUSTERED INDEX [MassAction_requestedById_status_idx] ON [dbo].[MassAction]([requestedById], [status]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
