-- Tally Serial No moves from the opportunity to its line items (Jira CRM-390 to CRM-394).
--  • OpportunityLineItem.tallySerialNo: the line's serial. An opportunity's serial moves to its first line item (and
--    is cleared on the opportunity); an opportunity without a line item keeps it in [Opportunity].[tallySerialNo]
--    (legacy, read only).
--  • Product.tallySerialRequired (Yes / No, default No): the line needs a serial at Closed Won (CRM-391).
--  • OrganizationTallySerial: an organization's serials, stored from its Closed Won opportunities (CRM-392), filled
--    here from the Closed Won opportunities already on file (their line serials, else the legacy one).
--  • Form Builder: the built-in opportunity Tally Serial No row goes (start-up seeding no longer creates it).
--
-- Must sort after every earlier migration (latest on main: 20270222090000_field_opens_record_in_new_tab).
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[OpportunityLineItem] ADD [tallySerialNo] NVARCHAR(30);

-- AlterTable
ALTER TABLE [dbo].[Product] ADD [tallySerialRequired] NVARCHAR(3) NOT NULL CONSTRAINT [Product_tallySerialRequired_df] DEFAULT 'No';

-- CreateTable
CREATE TABLE [dbo].[OrganizationTallySerial] (
    [id] NVARCHAR(50) NOT NULL,
    [organizationId] NVARCHAR(50) NOT NULL,
    [serialNo] NVARCHAR(30) NOT NULL,
    [productId] NVARCHAR(50),
    [productName] NVARCHAR(200),
    [opportunityId] NVARCHAR(50),
    [createdBy] NVARCHAR(50) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [OrganizationTallySerial_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [OrganizationTallySerial_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OrganizationTallySerial_organizationId_serialNo_idx] ON [dbo].[OrganizationTallySerial]([organizationId], [serialNo]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OrganizationTallySerial_opportunityId_idx] ON [dbo].[OrganizationTallySerial]([opportunityId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [OrganizationTallySerial_serialNo_idx] ON [dbo].[OrganizationTallySerial]([serialNo]);

-- AddForeignKey
ALTER TABLE [dbo].[OrganizationTallySerial] ADD CONSTRAINT [OrganizationTallySerial_organizationId_fkey] FOREIGN KEY ([organizationId]) REFERENCES [dbo].[Organization]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- EXEC: the new columns only exist for statements compiled after the ALTERs above.

-- The opportunity's serial goes to its first line item.
EXEC(N'
UPDATE [li] SET [li].[tallySerialNo] = LTRIM(RTRIM([o].[tallySerialNo]))
FROM [dbo].[OpportunityLineItem] AS [li]
JOIN [dbo].[Opportunity] AS [o] ON [o].[id] = [li].[opportunityId]
WHERE LTRIM(RTRIM(ISNULL([o].[tallySerialNo], N''''))) <> N''''
  AND [li].[id] = (SELECT TOP (1) [x].[id] FROM [dbo].[OpportunityLineItem] AS [x] WHERE [x].[opportunityId] = [o].[id] ORDER BY [x].[sortOrder] ASC, [x].[id] ASC);

UPDATE [o] SET [o].[tallySerialNo] = NULL
FROM [dbo].[Opportunity] AS [o]
WHERE [o].[tallySerialNo] IS NOT NULL
  AND EXISTS (SELECT 1 FROM [dbo].[OpportunityLineItem] AS [li] WHERE [li].[opportunityId] = [o].[id]);
');

-- The serials of the Closed Won opportunities on file, once per organization (the oldest opportunity first).
EXEC(N'
WITH [won] AS (
    SELECT [o].[organizationId], LTRIM(RTRIM([li].[tallySerialNo])) AS [serialNo], [li].[productId], [li].[productName],
           [o].[id] AS [opportunityId], [o].[createdBy], [o].[createdAt], [li].[sortOrder]
    FROM [dbo].[Opportunity] AS [o]
    JOIN [dbo].[OpportunityLineItem] AS [li] ON [li].[opportunityId] = [o].[id]
    WHERE [o].[isDeleted] = 0 AND [o].[organizationId] IS NOT NULL AND LTRIM(RTRIM([o].[salesStage])) = N''Closed Won''
      AND LTRIM(RTRIM(ISNULL([li].[tallySerialNo], N''''))) <> N''''
    UNION ALL
    SELECT [o].[organizationId], LTRIM(RTRIM([o].[tallySerialNo])), NULL, NULL, [o].[id], [o].[createdBy], [o].[createdAt], 0
    FROM [dbo].[Opportunity] AS [o]
    WHERE [o].[isDeleted] = 0 AND [o].[organizationId] IS NOT NULL AND LTRIM(RTRIM([o].[salesStage])) = N''Closed Won''
      AND LTRIM(RTRIM(ISNULL([o].[tallySerialNo], N''''))) <> N''''
), [ranked] AS (
    SELECT *, ROW_NUMBER() OVER (PARTITION BY [organizationId], [serialNo] ORDER BY [createdAt] ASC, [opportunityId] ASC, [sortOrder] ASC) AS [rn]
    FROM [won]
)
INSERT INTO [dbo].[OrganizationTallySerial] ([id], [organizationId], [serialNo], [productId], [productName], [opportunityId], [createdBy], [createdAt], [updatedAt])
SELECT CONVERT(NVARCHAR(50), NEWID()), [organizationId], [serialNo], [productId], [productName], [opportunityId], [createdBy], SYSUTCDATETIME(), SYSUTCDATETIME()
FROM [ranked] WHERE [rn] = 1;
');

DELETE FROM [dbo].[FormFieldDefinition]
WHERE [module] = N'opportunities' AND [isSystem] = 1 AND [fieldKey] = N'tallySerialNo';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
