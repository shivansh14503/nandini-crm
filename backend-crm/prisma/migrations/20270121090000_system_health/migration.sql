-- Storage watch and backup status (admin plan DAT-07 / DAT-08, Jira CRM-255 / CRM-256): Admin › Storage & Backups.
--
--   DbSizeSnapshot        one reading per day (UTC date) of the database size: data files allocated / used, log file
--                         allocated, AuditLog rows. The hourly check upserts today's row (last reading wins) and deletes
--                         rows older than 400 days. Feeds the 90-day history and the "months until full" projection.
--   SystemHealthWarning   a storage (70% warning / 85% critical of the SQL Server Express 10 GB cap) or backup (no full
--                         backup for longer than the setting's max age) warning the hourly check raised. A raise is
--                         skipped while the kind and level have a warning younger than the quiet period (index on
--                         kind, createdAt); the unique `dedupeKey` absorbs two processes raising at the same moment.
--   RestoreDrill          a restore drill an admin logged: date, passed / failed, which backup, minutes, the checklist
--                         steps done (JSON) and a note (long text, no limit).
--
-- Nothing else changes. Safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270120090000_security_alerts).
BEGIN TRY

BEGIN TRAN;

-- CreateTable
IF OBJECT_ID(N'dbo.DbSizeSnapshot', N'U') IS NULL
CREATE TABLE [dbo].[DbSizeSnapshot] (
    [id] INT NOT NULL IDENTITY(1,1),
    [day] DATE NOT NULL,
    [dataAllocatedBytes] BIGINT NOT NULL,
    [dataUsedBytes] BIGINT NOT NULL,
    [logAllocatedBytes] BIGINT NOT NULL,
    [auditRows] BIGINT NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DbSizeSnapshot_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [DbSizeSnapshot_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [DbSizeSnapshot_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [DbSizeSnapshot_day_key] UNIQUE NONCLUSTERED ([day])
);

-- CreateTable
IF OBJECT_ID(N'dbo.SystemHealthWarning', N'U') IS NULL
CREATE TABLE [dbo].[SystemHealthWarning] (
    [id] INT NOT NULL IDENTITY(1,1),
    [kind] NVARCHAR(20) NOT NULL,
    [level] NVARCHAR(20) NOT NULL,
    [dedupeKey] NVARCHAR(100) NOT NULL,
    [title] NVARCHAR(300) NOT NULL,
    [detailsJson] NVARCHAR(max) NOT NULL,
    [recipients] INT NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SystemHealthWarning_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [SystemHealthWarning_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [SystemHealthWarning_dedupeKey_key] UNIQUE NONCLUSTERED ([dedupeKey])
);

-- CreateTable
IF OBJECT_ID(N'dbo.RestoreDrill', N'U') IS NULL
CREATE TABLE [dbo].[RestoreDrill] (
    [id] INT NOT NULL IDENTITY(1,1),
    [performedOn] DATE NOT NULL,
    [result] NVARCHAR(10) NOT NULL,
    [backupFinishedAt] DATETIME2,
    [restoreMinutes] INT,
    [stepsJson] NVARCHAR(max) NOT NULL,
    [note] NVARCHAR(max),
    [recordedBy] NVARCHAR(50) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RestoreDrill_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [RestoreDrill_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'SystemHealthWarning_kind_createdAt_idx' AND [object_id] = OBJECT_ID(N'dbo.SystemHealthWarning'))
    CREATE NONCLUSTERED INDEX [SystemHealthWarning_kind_createdAt_idx] ON [dbo].[SystemHealthWarning]([kind], [createdAt]);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'RestoreDrill_performedOn_idx' AND [object_id] = OBJECT_ID(N'dbo.RestoreDrill'))
    CREATE NONCLUSTERED INDEX [RestoreDrill_performedOn_idx] ON [dbo].[RestoreDrill]([performedOn]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
