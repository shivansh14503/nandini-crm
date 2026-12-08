-- Currencies and exchange rates on quotations (admin plan ORG-04, Jira CRM-291).
--
--   Quotation.currency      now an ISO 4217 code: the five labels the Currency dropdown stored before
--                           ('Indian Rupee: ₹', 'US Dollar: $', 'Euro: €', 'GBP: £', 'AED: د.إ') become INR, USD,
--                           EUR, GBP and AED; anything else (typed by an import) becomes INR, as it always read.
--   Quotation.exchangeRate  rupees for one unit of the currency, as the quotation was saved with: 1 for INR, NULL for
--                           older quotations in another currency (their rate wasn't recorded).
--
-- The latest fetched rates live in ModuleSetting (module 'system', key 'exchangeRates'), written by the API.
--
-- Safe to run again: every statement is guarded.
--
-- Must sort after every earlier migration (latest on main: 20270203090000_web_forms).
BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'dbo.Quotation', N'exchangeRate') IS NULL
ALTER TABLE [dbo].[Quotation] ADD [exchangeRate] DECIMAL(18,6) NULL;

EXEC(N'
UPDATE [dbo].[Quotation]
SET [currency] = CASE
    WHEN [currency] LIKE N''%Rupee%'' OR [currency] LIKE N''%₹%'' THEN N''INR''
    WHEN [currency] LIKE N''%Dollar%'' OR [currency] LIKE N''%$%'' THEN N''USD''
    WHEN [currency] LIKE N''%Euro%'' OR [currency] LIKE N''%€%'' THEN N''EUR''
    WHEN [currency] LIKE N''%Pound%'' OR [currency] LIKE N''%£%'' OR [currency] LIKE N''%GBP%'' THEN N''GBP''
    WHEN [currency] LIKE N''%Dirham%'' OR [currency] LIKE N''%د.إ%'' OR [currency] LIKE N''%AED%'' THEN N''AED''
    ELSE N''INR''
END
WHERE LEN([currency]) <> 3 OR [currency] NOT LIKE N''[A-Z][A-Z][A-Z]'';
');

EXEC(N'UPDATE [dbo].[Quotation] SET [exchangeRate] = 1 WHERE [currency] = N''INR'' AND [exchangeRate] IS NULL;');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
