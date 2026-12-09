-- Each of our companies (Admin › Company Details) keeps any number of bank accounts (Jira CRM-350), in the admin's
-- order, one of them the default. A quotation PDF's Bank Details block prints the issuing company's default account or
-- all its active ones; the Company Bank fields print the default. Deleting a company deletes its accounts.
BEGIN TRY

BEGIN TRAN;

CREATE TABLE [dbo].[CompanyBankAccount] (
    [id] NVARCHAR(50) NOT NULL,
    [companyId] NVARCHAR(50) NOT NULL,
    [accountName] NVARCHAR(200) NOT NULL,
    [bankName] NVARCHAR(100) NOT NULL,
    [accountNo] NVARCHAR(18) NOT NULL,
    [ifscCode] NVARCHAR(11),
    [typeOfAccount] NVARCHAR(30),
    [bankAddress] NVARCHAR(250),
    [upiId] NVARCHAR(100),
    [swiftCode] NVARCHAR(11),
    [isDefault] BIT NOT NULL CONSTRAINT [CompanyBankAccount_isDefault_df] DEFAULT 0,
    [isActive] BIT NOT NULL CONSTRAINT [CompanyBankAccount_isActive_df] DEFAULT 1,
    [sortOrder] INT NOT NULL CONSTRAINT [CompanyBankAccount_sortOrder_df] DEFAULT 0,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CompanyBankAccount_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [CompanyBankAccount_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [CompanyBankAccount_pkey] PRIMARY KEY CLUSTERED ([id])
);

CREATE NONCLUSTERED INDEX [CompanyBankAccount_companyId_sortOrder_idx] ON [dbo].[CompanyBankAccount]([companyId], [sortOrder]);

ALTER TABLE [dbo].[CompanyBankAccount] ADD CONSTRAINT [CompanyBankAccount_companyId_fkey] FOREIGN KEY ([companyId]) REFERENCES [dbo].[Company]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
