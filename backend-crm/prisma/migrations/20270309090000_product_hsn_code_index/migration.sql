-- Duplicate rules on a product's HSN Code (Jira CRM-456): a rule's check runs inside the save under its app locks, so
-- the column it matches on is indexed, as every other rule column is (Product.manufacturer already is).
--
-- Safe to run again: guarded by the index's existence.
--
-- Must sort after every earlier migration (latest on main: 20270308090000_pdf_no_default_template).
BEGIN TRY

BEGIN TRAN;

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'Product_hsnCode_idx' AND object_id = OBJECT_ID(N'dbo.Product'))
    CREATE NONCLUSTERED INDEX [Product_hsnCode_idx] ON [dbo].[Product]([hsnCode]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
