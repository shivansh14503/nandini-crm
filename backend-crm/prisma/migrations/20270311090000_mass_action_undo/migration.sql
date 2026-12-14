-- "Undo this bulk update" (Jira CRM-469): a mass update run (action `undo`) that puts back what another run changed
-- names that run in `undoOfId`, so a run is undone once and its history shows the undo.
--
-- Safe to run again: guarded by the column's and the index's existence.
--
-- Must sort after every earlier migration (latest on main: 20270310090000_mass_action_source).
BEGIN TRY

BEGIN TRAN;

-- AlterTable
IF COL_LENGTH(N'dbo.MassAction', N'undoOfId') IS NULL
    ALTER TABLE [dbo].[MassAction] ADD [undoOfId] NVARCHAR(50) NULL;

COMMIT TRAN;

BEGIN TRAN;

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'MassAction_undoOfId_idx' AND object_id = OBJECT_ID(N'dbo.MassAction'))
    CREATE NONCLUSTERED INDEX [MassAction_undoOfId_idx] ON [dbo].[MassAction]([undoOfId]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
