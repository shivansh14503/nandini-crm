-- Quotations show the Product Category of the opportunity they were made from (Jira CRM-190): a read-only copy of
-- Opportunity.productCategoryJson, taken when the quotation is created from (or linked to) an opportunity.
-- Existing quotations take it from their linked opportunity.
BEGIN TRY

BEGIN TRAN;

ALTER TABLE [dbo].[Quotation] ADD [productCategoryJson] NVARCHAR(MAX) NULL;

-- Dynamic SQL: the new column doesn't exist yet when this batch is compiled.
EXEC(N'UPDATE [q] SET [q].[productCategoryJson] = [o].[productCategoryJson]
FROM [dbo].[Quotation] AS [q]
INNER JOIN [dbo].[Opportunity] AS [o] ON [o].[id] = [q].[opportunityId]
WHERE [o].[productCategoryJson] IS NOT NULL;');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
