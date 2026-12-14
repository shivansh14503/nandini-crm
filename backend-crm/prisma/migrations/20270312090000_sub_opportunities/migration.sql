-- Sub-opportunities (Jira CRM-472, plan CRM-389): invoices raised against part of an opportunity's line items.
--  • SubOpportunity: number <parent>-S<n>, status Draft / Invoiced / Cancelled, Invoice No / Date, line totals.
--  • SubOpportunityLineItem: a copy of one parent line (parentLineItemId) with the quantity this invoice bills.
--
-- Must sort after every earlier migration (latest on main: 20270311090000_mass_action_undo).
BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[SubOpportunity] (
    [id] NVARCHAR(50) NOT NULL,
    [subOpportunityCode] NVARCHAR(60) NOT NULL,
    [opportunityId] NVARCHAR(50) NOT NULL,
    [sequence] INT NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [SubOpportunity_status_df] DEFAULT 'Draft',
    [invoiceNo] NVARCHAR(30),
    [invoiceDate] DATE,
    [invoicedAt] DATETIME2,
    [invoicedBy] NVARCHAR(50),
    [cancellationReason] NVARCHAR(max),
    [cancelledAt] DATETIME2,
    [cancelledBy] NVARCHAR(50),
    [productCategoryJson] NVARCHAR(max),
    [frozenDetailsJson] NVARCHAR(max),
    [lumpSumDiscount] DECIMAL(18,2) NOT NULL CONSTRAINT [SubOpportunity_lumpSumDiscount_df] DEFAULT 0,
    [totalAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [SubOpportunity_totalAmount_df] DEFAULT 0,
    [totalDiscount] DECIMAL(18,2) NOT NULL CONSTRAINT [SubOpportunity_totalDiscount_df] DEFAULT 0,
    [subtotal] DECIMAL(18,2) NOT NULL CONSTRAINT [SubOpportunity_subtotal_df] DEFAULT 0,
    [actualBeforeTax] DECIMAL(18,2) NOT NULL CONSTRAINT [SubOpportunity_actualBeforeTax_df] DEFAULT 0,
    [gstType] NVARCHAR(10),
    [totalTax] DECIMAL(18,2) NOT NULL CONSTRAINT [SubOpportunity_totalTax_df] DEFAULT 0,
    [roundOff] BIT NOT NULL CONSTRAINT [SubOpportunity_roundOff_df] DEFAULT 1,
    [roundOffAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [SubOpportunity_roundOffAmount_df] DEFAULT 0,
    [grandTotal] DECIMAL(18,2) NOT NULL CONSTRAINT [SubOpportunity_grandTotal_df] DEFAULT 0,
    [createdBy] NVARCHAR(50) NOT NULL,
    [updatedBy] NVARCHAR(50),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SubOpportunity_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [isDeleted] BIT NOT NULL CONSTRAINT [SubOpportunity_isDeleted_df] DEFAULT 0,
    [deletedAt] DATETIME2,
    CONSTRAINT [SubOpportunity_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [SubOpportunity_subOpportunityCode_key] UNIQUE NONCLUSTERED ([subOpportunityCode]),
    CONSTRAINT [SubOpportunity_opportunityId_sequence_key] UNIQUE NONCLUSTERED ([opportunityId],[sequence])
);

-- CreateTable
CREATE TABLE [dbo].[SubOpportunityLineItem] (
    [id] NVARCHAR(50) NOT NULL,
    [subOpportunityId] NVARCHAR(50) NOT NULL,
    [parentLineItemId] NVARCHAR(50) NOT NULL,
    [productId] NVARCHAR(50),
    [productName] NVARCHAR(200) NOT NULL,
    [quantity] DECIMAL(18,2) NOT NULL,
    [rate] DECIMAL(18,2) NOT NULL,
    [grossAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [SubOpportunityLineItem_grossAmount_df] DEFAULT 0,
    [discount] DECIMAL(18,2) NOT NULL CONSTRAINT [SubOpportunityLineItem_discount_df] DEFAULT 0,
    [discountType] NVARCHAR(20) NOT NULL CONSTRAINT [SubOpportunityLineItem_discountType_df] DEFAULT 'percentage',
    [discountAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [SubOpportunityLineItem_discountAmount_df] DEFAULT 0,
    [taxRate] NVARCHAR(20) NOT NULL,
    [taxableAmount] DECIMAL(18,2) NOT NULL CONSTRAINT [SubOpportunityLineItem_taxableAmount_df] DEFAULT 0,
    [description] NVARCHAR(max),
    [note] NVARCHAR(max),
    [tallySerialNo] NVARCHAR(1000),
    [sortOrder] INT NOT NULL CONSTRAINT [SubOpportunityLineItem_sortOrder_df] DEFAULT 0,
    CONSTRAINT [SubOpportunityLineItem_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [SubOpportunity_isDeleted_status_createdAt_idx] ON [dbo].[SubOpportunity]([isDeleted], [status], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [SubOpportunity_invoiceNo_idx] ON [dbo].[SubOpportunity]([invoiceNo]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [SubOpportunityLineItem_subOpportunityId_idx] ON [dbo].[SubOpportunityLineItem]([subOpportunityId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [SubOpportunityLineItem_parentLineItemId_idx] ON [dbo].[SubOpportunityLineItem]([parentLineItemId]);

-- AddForeignKey
ALTER TABLE [dbo].[SubOpportunity] ADD CONSTRAINT [SubOpportunity_opportunityId_fkey] FOREIGN KEY ([opportunityId]) REFERENCES [dbo].[Opportunity]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[SubOpportunityLineItem] ADD CONSTRAINT [SubOpportunityLineItem_subOpportunityId_fkey] FOREIGN KEY ([subOpportunityId]) REFERENCES [dbo].[SubOpportunity]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

