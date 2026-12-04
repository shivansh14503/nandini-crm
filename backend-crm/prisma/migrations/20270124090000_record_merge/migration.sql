-- Record merge (admin plan DAT-02 PR 2, Jira CRM-260): merge a lead, contact or organization into another of its module
-- from Admin › Data › Duplicates (admin panel only), with undo.
--
--   RecordMerge      One row per merge: the validated picks, the survivor's field diff, both records as they were, the
--                    counts, the status of the inline run or the `crm-record-merge` job, and the undo. Mutable state and
--                    the source of truth for undo.
--   RecordMergeMove  The manifest: one row per row the merge changed, written by the same statement that changed it
--                    (`UPDATE … OUTPUT … INTO`), never updated. Its key is an IDENTITY (OUTPUT INTO needs a database-side
--                    default), and it has no foreign key in either direction, no CHECK constraint and no trigger: SQL
--                    Server refuses an OUTPUT INTO target that has any of them.
--
-- Hand-written because Prisma can't model it (keep it out of schema.prisma; expect it in `prisma migrate diff`):
--   UX_RecordMerge_active_loser  UNIQUE (loserId) WHERE status IN ('running','undoing'): two runs on one loser can't overlap
--
-- Statements touching a table created in this batch run through EXEC, so the batch compiles before it exists.
-- Safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270123090000_duplicate_finder).
BEGIN TRY

BEGIN TRAN;

-- CreateTable
IF OBJECT_ID(N'dbo.RecordMerge', N'U') IS NULL
CREATE TABLE [dbo].[RecordMerge] (
    [id] NVARCHAR(50) NOT NULL,
    [requestId] NVARCHAR(50) NOT NULL,
    [originJson] NVARCHAR(MAX),
    [sweptAt] DATETIME2,
    [undoRequestId] NVARCHAR(50),
    [undoOriginJson] NVARCHAR(MAX),
    [module] NVARCHAR(20) NOT NULL,
    [survivorId] NVARCHAR(50) NOT NULL,
    [loserId] NVARCHAR(50) NOT NULL,
    [status] NVARCHAR(12) NOT NULL,
    [mode] NVARCHAR(6) NOT NULL,
    [phase] NVARCHAR(12),
    [picksJson] NVARCHAR(MAX) NOT NULL,
    [fieldsJson] NVARCHAR(MAX) NOT NULL,
    [survivorBeforeJson] NVARCHAR(MAX) NOT NULL,
    [loserSnapshotJson] NVARCHAR(MAX) NOT NULL,
    [countsJson] NVARCHAR(MAX),
    [estimatedRows] INT NOT NULL CONSTRAINT [RecordMerge_estimatedRows_df] DEFAULT 0,
    [movedRows] INT NOT NULL CONSTRAINT [RecordMerge_movedRows_df] DEFAULT 0,
    [mergeAuditId] BIGINT,
    [loserAuditId] BIGINT,
    [undoAuditId] BIGINT,
    [requestedBy] NVARCHAR(50) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RecordMerge_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [finishedAt] DATETIME2,
    [undoneAt] DATETIME2,
    [undoneBy] NVARCHAR(50),
    [error] NVARCHAR(1000),
    [claimToken] NVARCHAR(50),
    [heartbeatAt] DATETIME2,
    CONSTRAINT [RecordMerge_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'RecordMerge_module_createdAt_idx' AND [object_id] = OBJECT_ID(N'dbo.RecordMerge'))
    EXEC(N'CREATE NONCLUSTERED INDEX [RecordMerge_module_createdAt_idx] ON [dbo].[RecordMerge]([module], [createdAt]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'RecordMerge_survivorId_idx' AND [object_id] = OBJECT_ID(N'dbo.RecordMerge'))
    EXEC(N'CREATE NONCLUSTERED INDEX [RecordMerge_survivorId_idx] ON [dbo].[RecordMerge]([survivorId]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'RecordMerge_loserId_idx' AND [object_id] = OBJECT_ID(N'dbo.RecordMerge'))
    EXEC(N'CREATE NONCLUSTERED INDEX [RecordMerge_loserId_idx] ON [dbo].[RecordMerge]([loserId]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'RecordMerge_status_heartbeatAt_idx' AND [object_id] = OBJECT_ID(N'dbo.RecordMerge'))
    EXEC(N'CREATE NONCLUSTERED INDEX [RecordMerge_status_heartbeatAt_idx] ON [dbo].[RecordMerge]([status], [heartbeatAt]);');

-- Hand-written: at most one running merge or undo per loser (Prisma can't model filtered indexes).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'UX_RecordMerge_active_loser' AND [object_id] = OBJECT_ID(N'dbo.RecordMerge'))
    EXEC(N'CREATE UNIQUE NONCLUSTERED INDEX [UX_RecordMerge_active_loser] ON [dbo].[RecordMerge]([loserId]) WHERE [status] IN (''running'', ''undoing'');');

-- CreateTable (no FK, no CHECK, no trigger: it is an OUTPUT INTO target)
IF OBJECT_ID(N'dbo.RecordMergeMove', N'U') IS NULL
CREATE TABLE [dbo].[RecordMergeMove] (
    [id] BIGINT NOT NULL IDENTITY(1,1),
    [mergeId] NVARCHAR(50) NOT NULL,
    [kind] NVARCHAR(10) NOT NULL,
    [tableName] NVARCHAR(40) NOT NULL,
    [rowId] NVARCHAR(50) NOT NULL,
    [columnName] NVARCHAR(40) NOT NULL,
    [oldValue] NVARCHAR(MAX),
    [newValue] NVARCHAR(MAX),
    [oldName] NVARCHAR(400),
    [oldCode] NVARCHAR(50),
    [rowJson] NVARCHAR(MAX),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RecordMergeMove_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [RecordMergeMove_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'RecordMergeMove_mergeId_tableName_idx' AND [object_id] = OBJECT_ID(N'dbo.RecordMergeMove'))
    EXEC(N'CREATE NONCLUSTERED INDEX [RecordMergeMove_mergeId_tableName_idx] ON [dbo].[RecordMergeMove]([mergeId], [tableName]);');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
