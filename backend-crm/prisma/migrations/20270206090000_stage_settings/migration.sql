-- Stage settings (CUS-01, Jira CRM-296): the built-in options of the stage dropdowns (lead Status, opportunity Sales
-- Stage, Quote Stage) get a default win probability and forecast category in their meta, under `stage`
-- (stage-settings/core/stageSettings.ts; the same values as DEFAULT_STAGE_SETTINGS in formConfig.defaults.ts).
--  • Only options that still have their built-in name and have no `stage` setting yet; other meta keys are kept
--    (an unreadable meta is replaced).
--  • Closed stages (Converted, a Status that closes the lead, Closed Won / Lost, Confirmed, Closed Lost, Revised)
--    take theirs from their outcome and get nothing.
-- No record is touched. One transaction that rolls back on error; every statement is guarded, so it is safe to run
-- again.
--
-- Must sort after every earlier migration (latest on main: 20270205090000_company_profile).
BEGIN TRY

BEGIN TRAN;

UPDATE [o]
SET [metaJson] = JSON_MODIFY(CASE WHEN ISJSON([o].[metaJson]) = 1 THEN [o].[metaJson] ELSE N'{}' END, N'$.stage', JSON_QUERY(v.[stage])),
    [updatedAt] = SYSUTCDATETIME()
FROM [dbo].[DropdownOption] [o]
INNER JOIN [dbo].[DropdownCategory] [c] ON [c].[id] = [o].[categoryId]
INNER JOIN (VALUES
    (N'lead_status', N'New', N'{"probability":5}'),
    (N'lead_status', N'In Process', N'{"probability":10}'),
    (N'lead_status', N'Contacted', N'{"probability":15}'),
    (N'lead_status', N'In Discussion', N'{"probability":25}'),
    (N'lead_status', N'Demo Scheduled', N'{"probability":30}'),
    (N'lead_status', N'Proposal Sent', N'{"probability":40}'),
    (N'lead_status', N'Qualified', N'{"probability":50}'),
    (N'lead_status', N'Negotiation', N'{"probability":60,"forecast":"best_case"}'),
    (N'opportunity_sales_stage', N'Qualification', N'{"probability":10}'),
    (N'opportunity_sales_stage', N'Demo', N'{"probability":25}'),
    (N'opportunity_sales_stage', N'Proposal/Price Quote', N'{"probability":50,"forecast":"best_case"}'),
    (N'opportunity_sales_stage', N'Negotiation', N'{"probability":70,"forecast":"best_case"}'),
    (N'opportunity_sales_stage', N'On Hold', N'{"probability":10,"forecast":"omitted"}'),
    (N'opportunity_sales_stage', N'PO', N'{"probability":90,"forecast":"commit"}'),
    (N'opportunity_sales_stage', N'Advance Received', N'{"probability":95,"forecast":"commit"}'),
    (N'quote_stage', N'Draft', N'{"probability":30}'),
    (N'quote_stage', N'Negotiation', N'{"probability":60,"forecast":"best_case"}'),
    (N'quote_stage', N'On Hold', N'{"probability":10,"forecast":"omitted"}')
) v([categoryKey], [value], [stage]) ON v.[categoryKey] = [c].[key] AND v.[value] = [o].[value]
WHERE (CASE WHEN ISJSON([o].[metaJson]) = 1 THEN JSON_QUERY([o].[metaJson], N'$.stage') END) IS NULL;

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
