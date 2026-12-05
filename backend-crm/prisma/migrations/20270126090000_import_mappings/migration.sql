-- Saved column mappings of the import wizard (admin plan DAT-04 PR E, Jira CRM-261).
--
--   ImportMapping  personal named mappings (unique per owner, module and name) and shared ones published by Data
--                  admins. The user's last mapping for the same headers is not stored here: it is read from
--                  ImportRun.mappingJson / headersKey (PR A).
--
-- No backfill. Statements touching the table created in this batch run through EXEC, so the batch compiles before it
-- exists. Safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270125090000_import_runs).
BEGIN TRY

BEGIN TRAN;

-- CreateTable
IF OBJECT_ID(N'dbo.ImportMapping', N'U') IS NULL
CREATE TABLE [dbo].[ImportMapping] (
    [id] NVARCHAR(50) NOT NULL,
    [entity] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [shared] BIT NOT NULL CONSTRAINT [ImportMapping_shared_df] DEFAULT 0,
    [ownerUsername] NVARCHAR(50) NOT NULL,
    [headersKey] NVARCHAR(64) NOT NULL,
    [headersJson] NVARCHAR(max) NOT NULL,
    [mappingJson] NVARCHAR(max) NOT NULL,
    [optionsJson] NVARCHAR(500),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ImportMapping_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [ImportMapping_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [lastUsedAt] DATETIME2 NOT NULL CONSTRAINT [ImportMapping_lastUsedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ImportMapping_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'ImportMapping_ownerUsername_entity_name_key' AND [object_id] = OBJECT_ID(N'dbo.ImportMapping'))
    EXEC(N'ALTER TABLE [dbo].[ImportMapping] ADD CONSTRAINT [ImportMapping_ownerUsername_entity_name_key] UNIQUE NONCLUSTERED ([ownerUsername], [entity], [name]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'ImportMapping_entity_shared_idx' AND [object_id] = OBJECT_ID(N'dbo.ImportMapping'))
    EXEC(N'CREATE NONCLUSTERED INDEX [ImportMapping_entity_shared_idx] ON [dbo].[ImportMapping]([entity], [shared]);');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
