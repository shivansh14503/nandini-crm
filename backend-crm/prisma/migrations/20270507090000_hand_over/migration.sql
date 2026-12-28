-- Work handed over while somebody is away (Jira CRM-747, Employee 360):
--   HandOver   one row for each record that somebody else does meanwhile: whose it is, who does it, over which days, and
--              how it ended (given back, undone, handed on, or kept by who did it)
-- A record is with one deputy at a time: one open row (endedAt null) for each record.
--
-- Safe to run again: guarded by the existence of the table.
-- Must sort after every earlier migration (latest on main: 20270506090000_approval_discounts).
BEGIN TRY

BEGIN TRAN;

-- CreateTable
IF OBJECT_ID(N'dbo.HandOver', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[HandOver] (
        [id] INT NOT NULL IDENTITY(1,1),
        [module] NVARCHAR(30) NOT NULL,
        [recordId] NVARCHAR(50) NOT NULL,
        [owner] NVARCHAR(50) NOT NULL,
        [deputy] NVARCHAR(50) NOT NULL,
        [fromDay] DATE NOT NULL,
        [toDay] DATE NOT NULL,
        [ownDays] BIT NOT NULL,
        [partOf] INT NULL,
        [createdBy] NVARCHAR(50) NOT NULL,
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [HandOver_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [endedAt] DATETIME2 NULL,
        [ending] NVARCHAR(10) NULL,
        [endedBy] NVARCHAR(50) NULL,
        CONSTRAINT [HandOver_pkey] PRIMARY KEY CLUSTERED ([id])
    );
    CREATE NONCLUSTERED INDEX [HandOver_endedAt_owner_idx] ON [dbo].[HandOver]([endedAt], [owner]);
    EXEC(N'CREATE UNIQUE NONCLUSTERED INDEX [UX_HandOver_open] ON [dbo].[HandOver]([module], [recordId]) WHERE [endedAt] IS NULL;');
END;

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
