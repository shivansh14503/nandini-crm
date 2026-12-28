-- Security alerts for unusual use (Jira CRM-712). Two new tables:
--   RecordOpen  which records a user opened on which day, once each: what "far more than usual" is counted from; kept 30 days
--   UserDevice  the browsers a user signed in with, by the hash of the cookie each of them carries; kept until unused for
--               180 days
-- A deleted user's rows go with them. Nothing to fill in: both start empty.
--
-- Safe to run again: guarded by each table's existence.
--
-- Must sort after every earlier migration (latest on main: 20270430090000_pulse_rights).
BEGIN TRY

BEGIN TRAN;

-- CreateTable
IF OBJECT_ID(N'dbo.RecordOpen', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[RecordOpen] (
        [day] DATE NOT NULL,
        [userId] INT NOT NULL,
        [module] NVARCHAR(40) NOT NULL,
        [recordId] NVARCHAR(64) NOT NULL,
        [openedAt] DATETIME2 NOT NULL,
        CONSTRAINT [RecordOpen_pkey] PRIMARY KEY CLUSTERED ([day], [userId], [module], [recordId])
    );
    CREATE NONCLUSTERED INDEX [RecordOpen_userId_idx] ON [dbo].[RecordOpen]([userId]);
    ALTER TABLE [dbo].[RecordOpen] ADD CONSTRAINT [RecordOpen_userId_fkey] FOREIGN KEY ([userId])
        REFERENCES [dbo].[Users]([Id]) ON DELETE CASCADE ON UPDATE NO ACTION;
END;

-- CreateTable
IF OBJECT_ID(N'dbo.UserDevice', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[UserDevice] (
        [id] INT NOT NULL IDENTITY(1,1),
        [userId] INT NOT NULL,
        [tokenHash] NVARCHAR(64) NOT NULL,
        [label] NVARCHAR(60) NOT NULL,
        [ipAddress] NVARCHAR(45) NULL,
        [firstSeenAt] DATETIME2 NOT NULL,
        [lastSeenAt] DATETIME2 NOT NULL,
        CONSTRAINT [UserDevice_pkey] PRIMARY KEY CLUSTERED ([id])
    );
    CREATE UNIQUE NONCLUSTERED INDEX [UserDevice_userId_tokenHash_key] ON [dbo].[UserDevice]([userId], [tokenHash]);
    ALTER TABLE [dbo].[UserDevice] ADD CONSTRAINT [UserDevice_userId_fkey] FOREIGN KEY ([userId])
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
