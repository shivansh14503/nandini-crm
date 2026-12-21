-- Sub-opportunities (CRM-662): the built-in drawer layout's INVOICE DETAILS section (number, Status, Invoice No,
-- Invoice Date) is now BILLING DETAILS, as on the sub-opportunity form and record page. A Sub-opportunities drawer
-- layout an admin saved keeps its own arrangement; only that section's title and piece name change (also where it was
-- inserted again from the builder's built-in pieces), and only while they still read the built-in "INVOICE DETAILS" /
-- "Invoice Details" (a title the admin typed is left as it is). Pieces saved to the builder's library are the admin's
-- own copies and are not changed. Opportunity drawer layouts (whose BILLING & COMMISSION section is the parent's) are
-- not touched.
BEGIN TRY

BEGIN TRAN;

UPDATE [dbo].[DrawerLayout]
SET [layoutJson] = REPLACE(REPLACE([layoutJson],
        N'"title":"INVOICE DETAILS",', N'"title":"BILLING DETAILS",'),
        N'"piece":"Invoice Details"', N'"piece":"Billing Details"'),
    [updatedAt] = CURRENT_TIMESTAMP
WHERE [module] = N'sub-opportunities'
    AND ([layoutJson] LIKE N'%"title":"INVOICE DETAILS",%' OR [layoutJson] LIKE N'%"piece":"Invoice Details"%');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
