-- CRM-736: an approval request keeps the discounts it was made for as figures, for the table of the approval popup.
--  • ApprovalRequest.discountsJson: what was asked for, what is permissible and by how much it is over, one entry a check.
-- Requests made before this keep NULL: they show their reasons as sentences.
--
-- Safe to run again: guarded by the existence of the column.
-- Must sort after every earlier migration (latest on main: 20270505090000_employee_location).
IF COL_LENGTH(N'dbo.ApprovalRequest', N'discountsJson') IS NULL
    ALTER TABLE [dbo].[ApprovalRequest] ADD [discountsJson] NVARCHAR(MAX) NULL;
