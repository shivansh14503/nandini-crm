-- Show Tally Serial No on products (Jira CRM-537).
--  • Product.showTallySerial (Yes / No, default No): an opportunity line item with the product shows a Tally Serial No.
--    Tally Serial Required now only says whether that shown serial is needed.
--  • Existing products keep how they work: Tally Serial Required Yes used to show the serial AND need it, so those get
--    Show Tally Serial No = Yes (and keep Required Yes). No used to hide it (a line already holding one kept showing
--    it, which is unchanged), so those stay No / No.
--  • The products form gets the field rule that shows Tally Serial Required and Multiple Tally Serials only while Show
--    Tally Serial No is Yes (appended unless a rule with its id is there). Kept equal to PRODUCT_TALLY_SERIAL_RULES
--    (fieldRules.setting.ts) by a test.
--
-- Must sort after every earlier migration (latest on main: 20270320090000_shared_built_in_fields).
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[Product] ADD [showTallySerial] NVARCHAR(3) NOT NULL CONSTRAINT [Product_showTallySerial_df] DEFAULT 'No';

-- Existing products: Required Yes showed the serial (dynamic SQL: the column is new in this batch).
EXEC(N'UPDATE [dbo].[Product] SET [showTallySerial] = N''Yes'' WHERE [tallySerialRequired] = N''Yes'';');

-- products field rule
IF NOT EXISTS (SELECT 1 FROM [dbo].[ModuleSetting] WHERE [module] = N'products' AND [key] = N'fieldRules')
    INSERT INTO [dbo].[ModuleSetting] ([module], [key], [valueJson], [version], [updatedBy], [createdAt], [updatedAt])
    VALUES (N'products', N'fieldRules', N'[]', 1, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"tally-serial-options-when-shown","name":"Tally Serial options when Show Tally Serial No is Yes","enabled":true,"when":{"match":"all","conditions":[{"field":"showTallySerial","op":"in","values":["Yes"]}]},"actions":[{"type":"show","fields":["tallySerialRequired","multipleTallySerials"],"clear":true}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'products' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"tally-serial-options-when-shown"%';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
