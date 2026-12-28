-- Employee location (Jira CRM-728, Pulse › Location):
--   LocationPoint        where a person's device was, as their browser said it; kept 30 days by default
--   LocationState        one row a person: whether they went on from the message about it, what their browser says, the last ping
--   Roles.pulseLocation  the role sees the location of the people it sees in Pulse; the roles that see everyone start with it
-- Nothing is recorded for somebody before they went on from the message and said yes in the browser. A deleted user's rows
-- go with them.
--
-- Safe to run again: guarded by the existence of each table and the column.
-- Must sort after every earlier migration (latest on main: 20270504090000_pulse_no_notice).
BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'dbo.Roles', N'pulseLocation') IS NULL
BEGIN
    ALTER TABLE [dbo].[Roles] ADD [pulseLocation] BIT NOT NULL CONSTRAINT [Roles_pulseLocation_df] DEFAULT 0;

    EXEC(N'UPDATE [dbo].[Roles] SET [pulseLocation] = 1 WHERE [name] = N''Super Admin'' OR [pulseView] = N''all'';');
END;

-- CreateTable
IF OBJECT_ID(N'dbo.LocationPoint', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[LocationPoint] (
        [id] INT NOT NULL IDENTITY(1,1),
        [userId] INT NOT NULL,
        [at] DATETIME2 NOT NULL,
        [latitude] FLOAT(53) NOT NULL,
        [longitude] FLOAT(53) NOT NULL,
        [accuracy] INT NOT NULL,
        [asked] BIT NOT NULL,
        CONSTRAINT [LocationPoint_pkey] PRIMARY KEY CLUSTERED ([id])
    );
    CREATE NONCLUSTERED INDEX [LocationPoint_userId_at_idx] ON [dbo].[LocationPoint]([userId], [at]);
    CREATE NONCLUSTERED INDEX [LocationPoint_at_idx] ON [dbo].[LocationPoint]([at]);
    ALTER TABLE [dbo].[LocationPoint] ADD CONSTRAINT [LocationPoint_userId_fkey] FOREIGN KEY ([userId])
        REFERENCES [dbo].[Users]([Id]) ON DELETE CASCADE ON UPDATE NO ACTION;
END;

-- CreateTable
IF OBJECT_ID(N'dbo.LocationState', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[LocationState] (
        [userId] INT NOT NULL,
        [noticeAt] DATETIME2 NULL,
        [signal] NVARCHAR(12) NULL,
        [seenAt] DATETIME2 NULL,
        [inFront] BIT NOT NULL CONSTRAINT [LocationState_inFront_df] DEFAULT 0,
        [pingedAt] DATETIME2 NULL,
        CONSTRAINT [LocationState_pkey] PRIMARY KEY CLUSTERED ([userId])
    );
    ALTER TABLE [dbo].[LocationState] ADD CONSTRAINT [LocationState_userId_fkey] FOREIGN KEY ([userId])
        REFERENCES [dbo].[Users]([Id]) ON DELETE CASCADE ON UPDATE NO ACTION;
END;

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
