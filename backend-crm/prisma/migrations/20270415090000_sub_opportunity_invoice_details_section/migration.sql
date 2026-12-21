-- Sub-opportunities (CRM-658): the built-in drawer layout's INVOICE section (number, Status, Invoice No, Invoice Date)
-- is now INVOICE DETAILS, as on the sub-opportunity form and record page. A Sub-opportunities drawer layout an admin
-- saved keeps its own arrangement; only that section's title and piece name change (also where it was inserted again
-- from the builder's built-in pieces), and only while they still read the built-in "INVOICE" / "Invoice" (a title
-- the admin typed is left as it is). Pieces saved to the builder's library are the admin's own copies and are not
-- changed.
BEGIN TRY

BEGIN TRAN;

UPDATE [dbo].[DrawerLayout]
SET [layoutJson] = REPLACE(REPLACE([layoutJson],
        N'"title":"INVOICE",', N'"title":"INVOICE DETAILS",'),
        N'"piece":"Invoice"', N'"piece":"Invoice Details"'),
    [updatedAt] = CURRENT_TIMESTAMP
WHERE [module] = N'sub-opportunities'
    AND ([layoutJson] LIKE N'%"title":"INVOICE",%' OR [layoutJson] LIKE N'%"piece":"Invoice"%');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
