-- An opportunity is asked about only when it is changed to Closed Won (CRM-684): before that it needs no approval.
DELETE FROM [dbo].[ApprovalStatus] WHERE [module] = N'opportunities' AND [status] = N'Needs Approval';
