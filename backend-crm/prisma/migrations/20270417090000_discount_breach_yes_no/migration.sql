-- Approvals (CRM-668): the condition field "Over the Discount Policy" (`discountPolicyBreach`) is a Yes / No field
-- instead of free text. Saved approval processes that test it the only ways the old text field was meant to be used
-- are rewritten: "is not empty" → "is Yes", "is empty" → "is No" (the process the discount policy made itself, and the
-- same choice made in the condition builder, which also stored an empty value). A process testing it with a text
-- operator ("contains" …) is left as it is and asks the admin to pick Yes or No when opened.
--
-- Safe to run again: only rows still holding the old operators change.
BEGIN TRY

BEGIN TRAN;

UPDATE [dbo].[ApprovalProcess]
SET [conditionsJson] = REPLACE(REPLACE(REPLACE(REPLACE([conditionsJson],
        N'"field":"discountPolicyBreach","op":"not_empty","value":""', N'"field":"discountPolicyBreach","op":"is","value":"yes"'),
        N'"field":"discountPolicyBreach","op":"not_empty"', N'"field":"discountPolicyBreach","op":"is","value":"yes"'),
        N'"field":"discountPolicyBreach","op":"empty","value":""', N'"field":"discountPolicyBreach","op":"is","value":"no"'),
        N'"field":"discountPolicyBreach","op":"empty"', N'"field":"discountPolicyBreach","op":"is","value":"no"'),
    [updatedAt] = CURRENT_TIMESTAMP
WHERE [conditionsJson] LIKE N'%"field":"discountPolicyBreach","op":"not[_]empty"%'
    OR [conditionsJson] LIKE N'%"field":"discountPolicyBreach","op":"empty"%';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
