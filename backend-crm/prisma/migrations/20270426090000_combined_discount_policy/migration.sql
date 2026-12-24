-- Combined discount policy (Jira CRM-696): one permissible discount for everyone and two checks on an opportunity, in
-- place of limits per role, a Lump Sum Discount limit, the MSP switch and refused saves.
--  • ApprovalProcess.exemptAdmins (CRM-699): a full admin who reports to nobody needs no approval by that process. On
--    for the opportunity processes that test the discount policy, off for every other one.
--  • The setting `sales.discountPolicy` takes its new shape. The default permissible discount is the line limit of
--    "Everyone else"; a policy without one is switched off until an admin enters it.
--  • A policy that is on gets its approval process for opportunities when none tests it yet.
--  • Quotations aren't checked any more: the approval processes for quotations that tested nothing but the policy go, and
--    what still waited for them is cancelled. A process that also tests something else stays.
--  • Maximum Discount on products (CRM-698): the option "No limit" is called "Exempted" and comes last, in the
--    dropdown, on the products and in the products form's field rules.
--
-- Must sort after every earlier migration (latest on main: 20270425090000_sub_opportunity_document_rights).
BEGIN TRY

BEGIN TRAN;

-- To the millisecond: the app compares updatedAt as it reads it (CRM-676).
DECLARE @now DATETIME2(3) = SYSUTCDATETIME();

ALTER TABLE [dbo].[ApprovalProcess] ADD [exemptAdmins] BIT NOT NULL CONSTRAINT [ApprovalProcess_exemptAdmins_df] DEFAULT 0;

-- The policy
UPDATE [dbo].[ModuleSetting]
SET [valueJson] = CONCAT(
        N'{"enabled":', CASE WHEN JSON_VALUE([valueJson], '$.enabled') = N'true' AND JSON_VALUE([valueJson], '$.everyone.lineDiscountPercent') IS NOT NULL THEN N'true' ELSE N'false' END,
        N',"defaultPercent":', COALESCE(JSON_VALUE([valueJson], '$.everyone.lineDiscountPercent'), N'null'),
        N',"checkProducts":true,"checkCombined":true,"countCommission":true,"countLumpSum":true}'),
    [version] = [version] + 1,
    [updatedAt] = @now
WHERE [module] = N'company' AND [key] = N'sales.discountPolicy' AND ISJSON([valueJson]) = 1 AND JSON_QUERY([valueJson], '$.everyone') IS NOT NULL;

-- Its approval processes. EXEC: the batch is compiled before the column exists.
EXEC sp_executesql N'
UPDATE [dbo].[ApprovalProcess]
SET [exemptAdmins] = 1,
    [description] = CASE WHEN [description] = N''Made by the discount policy: a record whose discounts are over the limits of the person who saved it waits for their manager.''
        THEN N''Made by the discount policy: an opportunity over its permissible discounts waits for the manager of the person who closes it as won.'' ELSE [description] END,
    [updatedAt] = @now
WHERE [module] = N''opportunities'' AND [conditionsJson] LIKE N''%"field":"discountPolicyBreach"%'';

INSERT INTO [dbo].[ApprovalProcess] ([id], [module], [name], [description], [isActive], [sortOrder], [conditionsJson], [stepsJson], [whenNobody], [exemptAdmins], [createdBy], [createdAt], [updatedAt])
SELECT LOWER(CONVERT(NVARCHAR(50), NEWID())), N''opportunities'', N''Over the discount policy'',
    N''Made by the discount policy: an opportunity over its permissible discounts waits for the manager of the person who closes it as won.'',
    1, ISNULL((SELECT MAX([sortOrder]) FROM [dbo].[ApprovalProcess] WHERE [module] = N''opportunities''), 0) + 1,
    N''{"match":"all","conditions":[{"field":"discountPolicyBreach","op":"is","value":"yes"}]}'',
    N''[{"manager":true,"users":[],"roleIds":[],"groupIds":[],"mode":"any"}]'', N''admins'', 1, N''approval'', @now, @now
FROM [dbo].[ModuleSetting]
WHERE [module] = N''company'' AND [key] = N''sales.discountPolicy'' AND ISJSON([valueJson]) = 1 AND JSON_VALUE([valueJson], ''$.enabled'') = N''true''
    AND NOT EXISTS (SELECT 1 FROM [dbo].[ApprovalProcess] WHERE [module] = N''opportunities'' AND [conditionsJson] LIKE N''%"field":"discountPolicyBreach"%'');
', N'@now DATETIME2(3)', @now = @now;

-- Quotations
DECLARE @gone TABLE ([id] NVARCHAR(50) PRIMARY KEY);
INSERT INTO @gone
SELECT [id] FROM [dbo].[ApprovalProcess]
WHERE [module] = N'quotations' AND ISJSON([conditionsJson]) = 1
    AND JSON_VALUE([conditionsJson], '$.conditions[0].field') = N'discountPolicyBreach' AND JSON_VALUE([conditionsJson], '$.conditions[0].value') = N'yes'
    AND JSON_QUERY([conditionsJson], '$.conditions[1]') IS NULL;

UPDATE [dbo].[ApprovalTask]
SET [status] = N'closed', [decidedAt] = @now
WHERE [status] = N'waiting' AND [requestId] IN (SELECT [id] FROM [dbo].[ApprovalRequest] WHERE [status] = N'pending' AND [processId] IN (SELECT [id] FROM @gone));
UPDATE [dbo].[ApprovalRequest]
SET [status] = N'cancelled', [openKey] = [id], [closedAt] = @now, [closedBy] = N'approval', [closeComment] = N'Quotations are no longer checked by the discount policy'
WHERE [status] = N'pending' AND [processId] IN (SELECT [id] FROM @gone);
DELETE FROM [dbo].[ApprovalStatus] WHERE [module] = N'quotations' AND [processId] IN (SELECT [id] FROM @gone);
DELETE FROM [dbo].[ApprovalProcess] WHERE [id] IN (SELECT [id] FROM @gone);

-- Products
DECLARE @maxDiscount NVARCHAR(50) = (SELECT [id] FROM [dbo].[DropdownCategory] WHERE [key] = N'product_max_discount');
DECLARE @noLimitOrder INT = (SELECT [sortOrder] FROM [dbo].[DropdownOption] WHERE [categoryId] = @maxDiscount AND [value] = N'No limit');
DECLARE @ownLimitOrder INT = (SELECT [sortOrder] FROM [dbo].[DropdownOption] WHERE [categoryId] = @maxDiscount AND [value] = N'Own limit');
UPDATE [dbo].[DropdownOption]
SET [value] = N'Exempted', [label] = CASE WHEN [label] = N'No limit' THEN N'Exempted' ELSE [label] END, [updatedAt] = @now
WHERE [categoryId] = @maxDiscount AND [value] = N'No limit';
IF @noLimitOrder < @ownLimitOrder
    UPDATE [dbo].[DropdownOption]
    SET [sortOrder] = CASE WHEN [value] = N'Exempted' THEN @ownLimitOrder ELSE @noLimitOrder END, [updatedAt] = @now
    WHERE [categoryId] = @maxDiscount AND [value] IN (N'Exempted', N'Own limit');

UPDATE [dbo].[Product] SET [maxDiscount] = N'Exempted' WHERE [maxDiscount] = N'No limit';

UPDATE [dbo].[ModuleSetting]
SET [valueJson] = REPLACE([valueJson], N'"No limit"', N'"Exempted"'), [version] = [version] + 1, [updatedAt] = @now
WHERE [module] = N'products' AND [key] = N'fieldRules' AND [valueJson] LIKE N'%"field":"maxDiscount"%' AND [valueJson] LIKE N'%"No limit"%';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
