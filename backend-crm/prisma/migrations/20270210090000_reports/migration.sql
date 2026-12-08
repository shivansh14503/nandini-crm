BEGIN TRY

BEGIN TRAN;

-- Report builder (admin plan RPT-02, Jira CRM-314): saved reports.

-- CreateTable
CREATE TABLE [dbo].[Report] (
    [id] NVARCHAR(50) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [description] NVARCHAR(MAX),
    [module] NVARCHAR(30) NOT NULL,
    [definitionJson] NVARCHAR(MAX) NOT NULL,
    [sharedRoleIdsJson] NVARCHAR(MAX),
    [owner] NVARCHAR(50) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Report_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [Report_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [Report_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [Report_owner_name_key] UNIQUE NONCLUSTERED ([owner],[name])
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
