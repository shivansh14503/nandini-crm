-- Exchange rates keep 2 decimals (Jira CRM-382).
--
--   Quotation.exchangeRate  rounded to 2 decimals where it is ₹1 or more. A currency worth less than ₹1 (JPY, KRW,
--                           IDR…) keeps up to 6, so its rate isn't rounded away. The column stays DECIMAL(18,6).
--
-- Fixed and fetched rates in settings are rounded the same way when the API reads them (no data change needed).
--
-- Safe to run again: rounding a rounded rate changes nothing.
--
-- Must sort after every earlier migration (latest on main: 20270222090000_field_opens_record_in_new_tab).
BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'dbo.Quotation', N'exchangeRate') IS NOT NULL
EXEC(N'UPDATE [dbo].[Quotation] SET [exchangeRate] = ROUND([exchangeRate], 2) WHERE [exchangeRate] >= 1 AND [exchangeRate] <> ROUND([exchangeRate], 2);');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
