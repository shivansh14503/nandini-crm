-- Customer email templates and sending from records (admin plan COM-01, Jira CRM-339).
--   UserPreference.emailSignature: the user's signature, added under emails sent from a record.
--   CustomerEmailTemplate: personal or shared templates with merge fields, per module.
--   RecordEmail: each email sent from a record (the send itself is an EmailLog row).
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[UserPreference] ADD [emailSignature] NVARCHAR(MAX);

-- CreateTable
CREATE TABLE [dbo].[CustomerEmailTemplate] (
    [id] NVARCHAR(50) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [module] NVARCHAR(40) NOT NULL,
    [folder] NVARCHAR(80),
    [subject] NVARCHAR(200) NOT NULL,
    [body] NVARCHAR(MAX) NOT NULL,
    [shared] BIT NOT NULL CONSTRAINT [CustomerEmailTemplate_shared_df] DEFAULT 0,
    [owner] NVARCHAR(50) NOT NULL,
    [updatedBy] NVARCHAR(50),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [CustomerEmailTemplate_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [CustomerEmailTemplate_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[RecordEmail] (
    [id] NVARCHAR(50) NOT NULL,
    [module] NVARCHAR(40) NOT NULL,
    [recordId] NVARCHAR(50) NOT NULL,
    [emailLogId] NVARCHAR(50),
    [sentBy] NVARCHAR(50) NOT NULL,
    [fromEmail] NVARCHAR(254) NOT NULL,
    [fromName] NVARCHAR(200),
    [toJson] NVARCHAR(4000) NOT NULL,
    [ccJson] NVARCHAR(4000) NOT NULL,
    [subject] NVARCHAR(200) NOT NULL,
    [body] NVARCHAR(MAX) NOT NULL,
    [attachmentsJson] NVARCHAR(4000),
    [templateId] NVARCHAR(50),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RecordEmail_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [RecordEmail_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CustomerEmailTemplate_owner_idx] ON [dbo].[CustomerEmailTemplate]([owner]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [CustomerEmailTemplate_shared_idx] ON [dbo].[CustomerEmailTemplate]([shared]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [RecordEmail_module_recordId_createdAt_idx] ON [dbo].[RecordEmail]([module], [recordId], [createdAt]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
