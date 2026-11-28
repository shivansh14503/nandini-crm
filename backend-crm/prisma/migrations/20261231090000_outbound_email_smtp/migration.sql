-- Admin › Email › Outbound Email (CRM-149): the SMTP server can be entered on the page. All new columns are nullable
-- or defaulted, so the existing settings row keeps sending through the SMTP_* environment settings.
BEGIN TRY

BEGIN TRAN;

ALTER TABLE [dbo].[OutboundEmailSetting] ADD
    [smtpHost] NVARCHAR(255) NULL,
    [smtpPort] INT NOT NULL CONSTRAINT [OutboundEmailSetting_smtpPort_df] DEFAULT 587,
    [smtpSecure] BIT NOT NULL CONSTRAINT [OutboundEmailSetting_smtpSecure_df] DEFAULT 0,
    [smtpUser] NVARCHAR(255) NULL,
    [smtpPassEnc] NVARCHAR(MAX) NULL;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
