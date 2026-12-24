-- Pulse (Jira CRM-686, epic CRM-685): who is using what in the CRM, and for how long. Three tables of its own, never the
-- audit log (which is kept for ever and only grows):
--   PulseSpan             one stretch of time a user spent on one page or record, active or idle; kept 90 days by default
--   PulseDay              a user's totals of one day, written each night; kept a year by default
--   PulseNoticeAcceptance who accepted the notice to staff, by the hash of its text
-- Nothing is recorded until an admin switches Pulse on. A deleted user's rows go with them.
--
-- Safe to run again: guarded by each table's existence.
--
-- Must sort after every earlier migration (latest on main: 20270422090000_opportunity_needs_approval).
BEGIN TRY

BEGIN TRAN;

-- CreateTable
IF OBJECT_ID(N'dbo.PulseSpan', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[PulseSpan] (
        [id] INT NOT NULL IDENTITY(1,1),
        [userId] INT NOT NULL,
        [day] DATE NOT NULL,
        [startedAt] DATETIME2 NOT NULL,
        [endedAt] DATETIME2 NOT NULL,
        [state] NVARCHAR(10) NOT NULL,
        [page] NVARCHAR(200) NOT NULL,
        [module] NVARCHAR(40) NOT NULL,
        [recordId] NVARCHAR(64) NULL,
        CONSTRAINT [PulseSpan_pkey] PRIMARY KEY CLUSTERED ([id])
    );
    CREATE NONCLUSTERED INDEX [PulseSpan_userId_day_startedAt_idx] ON [dbo].[PulseSpan]([userId], [day], [startedAt]);
    CREATE NONCLUSTERED INDEX [PulseSpan_day_userId_idx] ON [dbo].[PulseSpan]([day], [userId]);
    ALTER TABLE [dbo].[PulseSpan] ADD CONSTRAINT [PulseSpan_userId_fkey] FOREIGN KEY ([userId])
        REFERENCES [dbo].[Users]([Id]) ON DELETE CASCADE ON UPDATE NO ACTION;
END;

-- CreateTable
IF OBJECT_ID(N'dbo.PulseDay', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[PulseDay] (
        [userId] INT NOT NULL,
        [day] DATE NOT NULL,
        [activeSeconds] INT NOT NULL,
        [idleSeconds] INT NOT NULL,
        [recordsOpened] INT NOT NULL,
        [firstAt] DATETIME2 NOT NULL,
        [lastAt] DATETIME2 NOT NULL,
        [hoursJson] NVARCHAR(max) NOT NULL,
        [modulesJson] NVARCHAR(max) NOT NULL,
        CONSTRAINT [PulseDay_pkey] PRIMARY KEY CLUSTERED ([userId], [day])
    );
    CREATE NONCLUSTERED INDEX [PulseDay_day_idx] ON [dbo].[PulseDay]([day]);
    ALTER TABLE [dbo].[PulseDay] ADD CONSTRAINT [PulseDay_userId_fkey] FOREIGN KEY ([userId])
        REFERENCES [dbo].[Users]([Id]) ON DELETE CASCADE ON UPDATE NO ACTION;
END;

-- CreateTable
IF OBJECT_ID(N'dbo.PulseNoticeAcceptance', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[PulseNoticeAcceptance] (
        [userId] INT NOT NULL,
        [noticeHash] NVARCHAR(64) NOT NULL,
        [acceptedAt] DATETIME2 NOT NULL CONSTRAINT [PulseNoticeAcceptance_acceptedAt_df] DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT [PulseNoticeAcceptance_pkey] PRIMARY KEY CLUSTERED ([userId], [noticeHash])
    );
    ALTER TABLE [dbo].[PulseNoticeAcceptance] ADD CONSTRAINT [PulseNoticeAcceptance_userId_fkey] FOREIGN KEY ([userId])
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
