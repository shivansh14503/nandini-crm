-- Maximum Discount on products (Jira CRM-669): a per-product line discount limit for the Discount Policy (SAL-03).
--  • Product.maxDiscount (fixed options Follow the policy / No limit / Own limit, default Follow the policy): existing
--    products follow the policy, so nothing changes for them until an admin picks otherwise.
--  • Product.maxDiscountPercent: the product's own limit (% of the line's Gross Amount) while Own limit.
--  • The products form gets the field rule that shows (and empties while hidden) and requires Maximum Discount (%) only
--    while Maximum Discount is Own limit (appended unless a rule with its id is there). Kept equal to
--    PRODUCT_MAX_DISCOUNT_RULES (fieldRules.setting.ts) by a test.
--  • The dropdown and the two Form Builder fields are added by the start-up seed (formConfig.seed.ts).
--
-- Must sort after every earlier migration (latest on main: 20270417090000_discount_breach_yes_no).
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[Product] ADD [maxDiscount] NVARCHAR(20) NOT NULL CONSTRAINT [Product_maxDiscount_df] DEFAULT 'Follow the policy',
[maxDiscountPercent] DECIMAL(5,2);

-- products field rule
IF NOT EXISTS (SELECT 1 FROM [dbo].[ModuleSetting] WHERE [module] = N'products' AND [key] = N'fieldRules')
    INSERT INTO [dbo].[ModuleSetting] ([module], [key], [valueJson], [version], [updatedBy], [createdAt], [updatedAt])
    VALUES (N'products', N'fieldRules', N'[]', 1, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"max-discount-percent-for-own-limit","name":"Maximum Discount (%) when Maximum Discount is Own limit","enabled":true,"when":{"match":"all","conditions":[{"field":"maxDiscount","op":"in","values":["Own limit"]}]},"actions":[{"type":"show","fields":["maxDiscountPercent"],"clear":true},{"type":"require","fields":["maxDiscountPercent"]}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'products' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"max-discount-percent-for-own-limit"%';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
