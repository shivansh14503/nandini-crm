-- Integrations hub (admin plan INT-07, Jira CRM-274).
--
--   Connector       a connector's sealed secrets, hints, settings and last run / error (QuickEmailVerification first).
--   ConnectorUsage  calls per connector per day, for the usage figure.
--
-- No backfill: a server QUICKEMAILVERIFICATION_API_KEY keeps working until an admin saves a key on the page. Safe to
-- run again.
--
-- Must sort after every earlier migration (latest on main: 20270129090000_auto_assignment).
BEGIN TRY

BEGIN TRAN;

IF OBJECT_ID(N'dbo.Connector', N'U') IS NULL
CREATE TABLE [dbo].[Connector] (
    [key] NVARCHAR(40) NOT NULL,
    [enabled] BIT NOT NULL CONSTRAINT [Connector_enabled_df] DEFAULT 1,
    [secretsEnc] NVARCHAR(max),
    [keyId] NVARCHAR(8),
    [secretHintsJson] NVARCHAR(max),
    [settingsJson] NVARCHAR(max),
    [lastRunAt] DATETIME2,
    [lastOkAt] DATETIME2,
    [lastErrorAt] DATETIME2,
    [lastError] NVARCHAR(300),
    [updatedBy] NVARCHAR(50),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Connector_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [Connector_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [Connector_pkey] PRIMARY KEY CLUSTERED ([key])
);

IF OBJECT_ID(N'dbo.ConnectorUsage', N'U') IS NULL
CREATE TABLE [dbo].[ConnectorUsage] (
    [connector] NVARCHAR(40) NOT NULL,
    [day] DATE NOT NULL,
    [calls] INT NOT NULL CONSTRAINT [ConnectorUsage_calls_df] DEFAULT 0,
    [errors] INT NOT NULL CONSTRAINT [ConnectorUsage_errors_df] DEFAULT 0,
    CONSTRAINT [ConnectorUsage_pkey] PRIMARY KEY CLUSTERED ([connector], [day])
);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
