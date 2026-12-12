-- Multiple Tally serials per opportunity line item (Jira CRM-443).
--  • Product.multipleTallySerials (Yes / No, default No): a line with the product may hold several Tally Serial Nos.
--  • OpportunityLineItem.tallySerialNo widens to NVARCHAR(1000): several serials are stored comma separated.
--
-- Must sort after every earlier migration (latest on main: 20270306090000_email_to_ticket).
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[Product] ADD [multipleTallySerials] NVARCHAR(3) NOT NULL CONSTRAINT [Product_multipleTallySerials_df] DEFAULT 'No';

-- AlterTable
ALTER TABLE [dbo].[OpportunityLineItem] ALTER COLUMN [tallySerialNo] NVARCHAR(1000) NULL;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
