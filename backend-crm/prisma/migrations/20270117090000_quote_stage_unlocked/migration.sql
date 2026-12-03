-- Quote Stage options are no longer locked (Jira CRM-239, follows CRM-102 / CRM-246): an admin may rename, delete,
-- reorder and add them in Admin › Dropdown Manager.
--  • The six built-in options (Draft, Negotiation, Confirmed, On Hold, Closed Lost, Revised) stop being system options.
--  • Each one keeps its automatic rule in its meta (`quoteStageRule`: draft / negotiation / confirmed / on_hold /
--    closed_lost / revised). The stage rules find the option by that key, so a renamed option keeps working; a deleted
--    one turns its rule off. Other meta keys are kept (an unreadable meta is replaced).
--  • The dropdown's description says so (fits DropdownCategory.description NVARCHAR(300)).
-- Quotations are not touched. One transaction that rolls back on error; every statement is guarded, so it is safe to
-- run again.
--
-- Must sort after every earlier migration (latest on main: 20270116090000_audit_impersonator).
BEGIN TRY

BEGIN TRAN;

DECLARE @stage NVARCHAR(50) = (SELECT [id] FROM [dbo].[DropdownCategory] WHERE [key] = N'quote_stage');
IF @stage IS NOT NULL
BEGIN
    UPDATE [o]
    SET [metaJson] = JSON_MODIFY(CASE WHEN ISJSON([o].[metaJson]) = 1 THEN [o].[metaJson] ELSE N'{}' END, N'$.quoteStageRule', v.[rule]),
        [updatedAt] = SYSUTCDATETIME()
    FROM [dbo].[DropdownOption] [o]
    INNER JOIN (VALUES (N'Draft', N'draft'), (N'Negotiation', N'negotiation'), (N'Confirmed', N'confirmed'),
        (N'On Hold', N'on_hold'), (N'Closed Lost', N'closed_lost'), (N'Revised', N'revised')) v([value], [rule])
        ON v.[value] = [o].[value]
    WHERE [o].[categoryId] = @stage
      AND ISNULL(CASE WHEN ISJSON([o].[metaJson]) = 1 THEN JSON_VALUE([o].[metaJson], N'$.quoteStageRule') END, N'') <> v.[rule];

    UPDATE [dbo].[DropdownOption]
    SET [isSystem] = 0, [updatedAt] = SYSUTCDATETIME()
    WHERE [categoryId] = @stage AND [isSystem] = 1;

    UPDATE [dbo].[DropdownCategory]
    SET [description] = N'Set automatically: new quotations start at Draft, a newer quotation moves earlier ones to Revised, and Sales Stage Negotiation / On Hold / Closed Won / Closed Lost sets Negotiation / On Hold / Confirmed / Closed Lost. Renamed options keep their rule.',
        [updatedAt] = SYSUTCDATETIME()
    WHERE [id] = @stage;
END;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
