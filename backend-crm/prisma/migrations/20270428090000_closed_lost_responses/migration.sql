-- Jira CRM-708: Response Rules get a Closed Lost column. Until now every Customer Response could be picked at Closed
-- Lost, whatever stages it listed; from now on only the ones ticked for it. Every response that lists its stages
-- (`opportunityStages` in the option's metaJson) gets Closed Lost added, so nothing changes until an admin unticks it.
-- Responses without a list fit every stage already.
--
-- The list is the one the opportunities Customer Response field uses, and the built-in one when the field was linked to
-- another. A second run finds nothing to do.
--
-- Must sort after every earlier migration (latest on main: 20270427090000_lost_customer_response).
UPDATE [o]
SET [o].[metaJson] = JSON_MODIFY([o].[metaJson], 'append $.opportunityStages', N'Closed Lost'),
    [o].[updatedAt] = SYSUTCDATETIME()
FROM [dbo].[DropdownOption] AS [o]
CROSS APPLY (SELECT JSON_QUERY(CASE WHEN ISJSON([o].[metaJson]) = 1 THEN [o].[metaJson] END, '$.opportunityStages') AS [json]) AS [stages]
WHERE LEFT([stages].[json], 1) = N'['
  AND [o].[categoryId] IN (
      SELECT [dropdownCategoryId] FROM [dbo].[FormFieldDefinition]
      WHERE [module] = N'opportunities' AND [fieldKey] = N'customerResponse' AND [dropdownCategoryId] IS NOT NULL
      UNION
      SELECT [id] FROM [dbo].[DropdownCategory] WHERE [key] = N'opportunity_customer_response'
  )
  AND NOT EXISTS (SELECT 1 FROM OPENJSON([stages].[json]) AS [s] WHERE LOWER([s].[value]) = N'closed lost');
