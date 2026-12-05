-- Export field sets (admin plan DAT-05 PR B, Jira CRM-262).
--
--   ExportFieldSet  named, ordered column lists per module for the server-built CSV / Excel list exports, kept by Data
--                   admins (Admin › Data › Export fields). Unique per module and name; at most one default per module
--                   (kept by the service).
--
-- No backfill. Statements touching the table created in this batch run through EXEC, so the batch compiles before it
-- exists. Safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270127090000_role_export_limit).
BEGIN TRY

BEGIN TRAN;

-- CreateTable
IF OBJECT_ID(N'dbo.ExportFieldSet', N'U') IS NULL
CREATE TABLE [dbo].[ExportFieldSet] (
    [id] NVARCHAR(50) NOT NULL,
    [module] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [fieldKeysJson] NVARCHAR(max) NOT NULL,
    [isDefault] BIT NOT NULL CONSTRAINT [ExportFieldSet_isDefault_df] DEFAULT 0,
    [createdBy] NVARCHAR(50) NOT NULL,
    [updatedBy] NVARCHAR(50),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ExportFieldSet_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [ExportFieldSet_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ExportFieldSet_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'ExportFieldSet_module_name_key' AND [object_id] = OBJECT_ID(N'dbo.ExportFieldSet'))
    EXEC(N'ALTER TABLE [dbo].[ExportFieldSet] ADD CONSTRAINT [ExportFieldSet_module_name_key] UNIQUE NONCLUSTERED ([module], [name]);');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
