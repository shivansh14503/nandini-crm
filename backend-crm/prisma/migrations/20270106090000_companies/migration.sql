-- Admin › Company Details manages our companies (Jira CRM-195): one principal company and any number of branch
-- companies, each an option of the quotation's Issuing Company dropdown. The rows are created at start-up from the
-- existing Issuing Company options (companySettings.seed.ts), after the dropdowns are seeded.
BEGIN TRY

BEGIN TRAN;

CREATE TABLE [dbo].[Company] (
    [id] NVARCHAR(50) NOT NULL,
    [kind] NVARCHAR(20) NOT NULL,
    [companyName] NVARCHAR(200) NOT NULL,
    [gstin] NVARCHAR(15),
    [pan] NVARCHAR(10),
    [phone] NVARCHAR(16),
    [email] NVARCHAR(120),
    [website] NVARCHAR(255),
    [address] NVARCHAR(250),
    [city] NVARCHAR(80),
    [state] NVARCHAR(80),
    [postalCode] NVARCHAR(6),
    [isActive] BIT NOT NULL CONSTRAINT [Company_isActive_df] DEFAULT 1,
    [sortOrder] INT NOT NULL CONSTRAINT [Company_sortOrder_df] DEFAULT 0,
    [createdBy] NVARCHAR(50),
    [updatedBy] NVARCHAR(50),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Company_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [Company_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [Company_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [Company_companyName_key] UNIQUE NONCLUSTERED ([companyName])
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
