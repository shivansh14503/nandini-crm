-- Import runs (admin plan DAT-04 PR A, Jira CRM-261): one row per bulk import, the history of Admin › Data › Import
-- history, the import job status once the BullMQ job is gone (inline imports, jobs older than a day, Redis down), and
-- the state of "Undo this import" (the undo* columns, used from DAT-04 PR D).
--
--   ImportRun  id = the import id = the audit requestId of every entry the import wrote (created / updated record ids
--              are read back from AuditLog, which is kept forever). DataImportWizard imports, plus Admin › Users ›
--              Bulk add (SEC-11b, entity 'users', listed only). No foreign key: users are referenced by id / username,
--              as in the audit log and MassAction.
--
-- No backfill: the history starts at deploy. Jobs queued before it get their row when a worker picks them up.
-- Statements touching the table created in this batch run through EXEC, so the batch compiles before it exists.
-- Safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270124090000_record_merge).
BEGIN TRY

BEGIN TRAN;

-- CreateTable
IF OBJECT_ID(N'dbo.ImportRun', N'U') IS NULL
CREATE TABLE [dbo].[ImportRun] (
    [id] NVARCHAR(50) NOT NULL,
    [entity] NVARCHAR(30) NOT NULL,
    [fileName] NVARCHAR(255),
    [mode] NVARCHAR(10) NOT NULL CONSTRAINT [ImportRun_mode_df] DEFAULT 'add',
    [onWarn] NVARCHAR(10) NOT NULL CONSTRAINT [ImportRun_onWarn_df] DEFAULT 'skip',
    [matchBy] NVARCHAR(10),
    [addUnmatched] BIT NOT NULL CONSTRAINT [ImportRun_addUnmatched_df] DEFAULT 0,
    [mappingId] NVARCHAR(50),
    [mappingName] NVARCHAR(120),
    [mappingJson] NVARCHAR(MAX),
    [headersKey] NVARCHAR(64),
    [status] NVARCHAR(20) NOT NULL,
    [total] INT NOT NULL CONSTRAINT [ImportRun_total_df] DEFAULT 0,
    [processed] INT NOT NULL CONSTRAINT [ImportRun_processed_df] DEFAULT 0,
    [created] INT NOT NULL CONSTRAINT [ImportRun_created_df] DEFAULT 0,
    [updated] INT NOT NULL CONSTRAINT [ImportRun_updated_df] DEFAULT 0,
    [unchanged] INT NOT NULL CONSTRAINT [ImportRun_unchanged_df] DEFAULT 0,
    [skipped] INT NOT NULL CONSTRAINT [ImportRun_skipped_df] DEFAULT 0,
    [failed] INT NOT NULL CONSTRAINT [ImportRun_failed_df] DEFAULT 0,
    [warnedCreated] INT NOT NULL CONSTRAINT [ImportRun_warnedCreated_df] DEFAULT 0,
    [detailsJson] NVARCHAR(MAX),
    [message] NVARCHAR(500),
    [originJson] NVARCHAR(MAX),
    [requestedById] INT NOT NULL,
    [requestedBy] NVARCHAR(50) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ImportRun_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [startedAt] DATETIME2,
    [finishedAt] DATETIME2,
    [heartbeatAt] DATETIME2,
    [undoStatus] NVARCHAR(20),
    [undoRequestId] NVARCHAR(50),
    [undoOriginJson] NVARCHAR(MAX),
    [undoOptionsJson] NVARCHAR(500),
    [undoItemsJson] NVARCHAR(MAX),
    [undoProcessed] INT NOT NULL CONSTRAINT [ImportRun_undoProcessed_df] DEFAULT 0,
    [undoTotal] INT NOT NULL CONSTRAINT [ImportRun_undoTotal_df] DEFAULT 0,
    [undoCountsJson] NVARCHAR(1000),
    [undoDetailsJson] NVARCHAR(MAX),
    [undoRequestedBy] NVARCHAR(50),
    [undoRequestedAt] DATETIME2,
    [undoFinishedAt] DATETIME2,
    [undoClaimToken] NVARCHAR(50),
    [undoHeartbeatAt] DATETIME2,
    CONSTRAINT [ImportRun_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'ImportRun_createdAt_idx' AND [object_id] = OBJECT_ID(N'dbo.ImportRun'))
    EXEC(N'CREATE NONCLUSTERED INDEX [ImportRun_createdAt_idx] ON [dbo].[ImportRun]([createdAt]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'ImportRun_entity_createdAt_idx' AND [object_id] = OBJECT_ID(N'dbo.ImportRun'))
    EXEC(N'CREATE NONCLUSTERED INDEX [ImportRun_entity_createdAt_idx] ON [dbo].[ImportRun]([entity], [createdAt]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'ImportRun_requestedBy_entity_createdAt_idx' AND [object_id] = OBJECT_ID(N'dbo.ImportRun'))
    EXEC(N'CREATE NONCLUSTERED INDEX [ImportRun_requestedBy_entity_createdAt_idx] ON [dbo].[ImportRun]([requestedBy], [entity], [createdAt]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'ImportRun_status_idx' AND [object_id] = OBJECT_ID(N'dbo.ImportRun'))
    EXEC(N'CREATE NONCLUSTERED INDEX [ImportRun_status_idx] ON [dbo].[ImportRun]([status]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'ImportRun_undoStatus_idx' AND [object_id] = OBJECT_ID(N'dbo.ImportRun'))
    EXEC(N'CREATE NONCLUSTERED INDEX [ImportRun_undoStatus_idx] ON [dbo].[ImportRun]([undoStatus]);');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
