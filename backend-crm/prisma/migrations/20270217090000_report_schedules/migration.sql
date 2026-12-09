BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[ReportSchedule] (
    [id] NVARCHAR(50) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [targetKind] NVARCHAR(20) NOT NULL,
    [reportSource] NVARCHAR(20),
    [targetId] NVARCHAR(50) NOT NULL,
    [format] NVARCHAR(10) NOT NULL,
    [frequency] NVARCHAR(20) NOT NULL,
    [dayOfPeriod] INT,
    [hour] INT NOT NULL,
    [recipientsJson] NVARCHAR(max) NOT NULL,
    [skipEmpty] BIT NOT NULL CONSTRAINT [ReportSchedule_skipEmpty_df] DEFAULT 0,
    [isActive] BIT NOT NULL CONSTRAINT [ReportSchedule_isActive_df] DEFAULT 1,
    [nextRunAt] DATETIME2,
    [lastRunAt] DATETIME2,
    [lastOutcome] NVARCHAR(20),
    [lastResult] NVARCHAR(500),
    [createdBy] NVARCHAR(50) NOT NULL,
    [updatedBy] NVARCHAR(50),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ReportSchedule_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [ReportSchedule_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ReportSchedule_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ReportSchedule_isActive_nextRunAt_idx] ON [dbo].[ReportSchedule]([isActive], [nextRunAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ReportSchedule_createdBy_idx] ON [dbo].[ReportSchedule]([createdBy]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ReportSchedule_targetKind_targetId_idx] ON [dbo].[ReportSchedule]([targetKind], [targetId]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

