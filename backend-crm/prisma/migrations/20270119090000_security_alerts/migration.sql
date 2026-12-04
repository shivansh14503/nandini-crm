-- Security alerts (admin plan SEC-12, Jira CRM-223): Admin › Audit Log › Alerts.
--
--   SecurityAlert   one alert a rule of the `security.alertRules` setting raised (failed sign-ins from one IP, many
--                   deletes by one person, a large export, admin access granted): its rule, subject, counts, window,
--                   details (JSON) and status (open → acknowledged → resolved, with who / when and a resolution note).
--                   A raise is skipped while the rule and subject have an alert younger than the cooldown
--                   (index on rule, subjectKey, createdAt); the unique `dedupeKey` (rule, subject, cooldown bucket)
--                   absorbs two processes raising the same alert at the same moment.
--
-- Nothing else changes. Safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270118090000_quotation_revisions).
BEGIN TRY

BEGIN TRAN;

-- CreateTable
IF OBJECT_ID(N'dbo.SecurityAlert', N'U') IS NULL
CREATE TABLE [dbo].[SecurityAlert] (
    [id] INT NOT NULL IDENTITY(1,1),
    [rule] NVARCHAR(40) NOT NULL,
    [subjectKey] NVARCHAR(200) NOT NULL,
    [dedupeKey] NVARCHAR(300) NOT NULL,
    [severity] NVARCHAR(10) NOT NULL,
    [title] NVARCHAR(300) NOT NULL,
    [detailsJson] NVARCHAR(max) NOT NULL,
    [eventCount] INT NOT NULL,
    [windowStart] DATETIME2 NOT NULL,
    [windowEnd] DATETIME2 NOT NULL,
    [status] NVARCHAR(15) NOT NULL CONSTRAINT [SecurityAlert_status_df] DEFAULT 'open',
    [acknowledgedBy] NVARCHAR(50),
    [acknowledgedAt] DATETIME2,
    [resolvedBy] NVARCHAR(50),
    [resolvedAt] DATETIME2,
    [note] NVARCHAR(max),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SecurityAlert_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [SecurityAlert_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [SecurityAlert_dedupeKey_key] UNIQUE NONCLUSTERED ([dedupeKey])
);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'SecurityAlert_status_createdAt_idx' AND [object_id] = OBJECT_ID(N'dbo.SecurityAlert'))
    CREATE NONCLUSTERED INDEX [SecurityAlert_status_createdAt_idx] ON [dbo].[SecurityAlert]([status], [createdAt]);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'SecurityAlert_createdAt_idx' AND [object_id] = OBJECT_ID(N'dbo.SecurityAlert'))
    CREATE NONCLUSTERED INDEX [SecurityAlert_createdAt_idx] ON [dbo].[SecurityAlert]([createdAt]);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'SecurityAlert_rule_subjectKey_createdAt_idx' AND [object_id] = OBJECT_ID(N'dbo.SecurityAlert'))
    CREATE NONCLUSTERED INDEX [SecurityAlert_rule_subjectKey_createdAt_idx] ON [dbo].[SecurityAlert]([rule], [subjectKey], [createdAt]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
