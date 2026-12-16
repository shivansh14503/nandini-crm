-- Remove the "Invalid Bounce" option from email addresses (Jira CRM-571).
--  • An address that was ticked Invalid Bounce keeps being kept out of sending: it gets the verification result
--    `invalid` (reason `marked_bounced`), which sending, workflow emails and calendar attendees now skip, the same as
--    an address the automatic check found undeliverable. Rows already `invalid` keep their own reason.
--  • Then EntityEmail.isInvalidBounce (and its default constraint) is dropped.
--
-- Must sort after every earlier migration (latest on main: 20270321090000_show_tally_serial).
BEGIN TRY

BEGIN TRAN;

UPDATE [dbo].[EntityEmail]
    SET [verificationStatus] = N'invalid', [verificationReason] = N'marked_bounced', [verifiedAt] = COALESCE([verifiedAt], CURRENT_TIMESTAMP)
    WHERE [isInvalidBounce] = 1 AND ([verificationStatus] IS NULL OR [verificationStatus] <> N'invalid');

-- AlterTable
ALTER TABLE [dbo].[EntityEmail] DROP CONSTRAINT [EntityEmail_isInvalidBounce_df];
ALTER TABLE [dbo].[EntityEmail] DROP COLUMN [isInvalidBounce];

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
