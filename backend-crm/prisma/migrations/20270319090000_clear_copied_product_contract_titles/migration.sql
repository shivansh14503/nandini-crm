-- Clear Contract Titles that are only a copy of the product name (Jira CRM-530).
-- 20270314090000_product_contract_title filled every Contract Create product's empty Contract Title with its product
-- name, so the contract form's Contract Title list showed product names. That list must hold only the titles typed on
-- the product form, so a title equal to its product's name (trimmed, case-insensitive) goes back to empty; the product
-- form asks for a real title the next time the product is edited. Titles that differ from the name stay.
--
-- Safe to run again: it only empties titles that still equal the product name.
--
-- Must sort after every earlier migration (latest on main: 20270318090000_custom_field_values).
BEGIN TRY

BEGIN TRAN;

UPDATE [dbo].[Product]
SET [contractTitle] = NULL
WHERE [contractTitle] IS NOT NULL
  AND LOWER(LTRIM(RTRIM([contractTitle]))) = LOWER(LEFT(LTRIM(RTRIM([productName])), 100));

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
