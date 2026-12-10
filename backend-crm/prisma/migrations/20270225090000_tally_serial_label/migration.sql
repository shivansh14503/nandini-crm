-- CRM-408: the Tally serial field reads "Tally Serial No" everywhere (opportunity line items, contracts,
-- development projects). Rename the built-in fields that still carry the old default label; an admin's own
-- custom label is kept.
UPDATE [dbo].[FormFieldDefinition] SET [label] = N'Tally Serial No', [updatedAt] = SYSUTCDATETIME()
WHERE [module] IN (N'contracts', N'development-projects') AND [fieldKey] = N'tallySerialNo'
  AND [isSystem] = 1 AND [label] = N'Tally Serial Number';
