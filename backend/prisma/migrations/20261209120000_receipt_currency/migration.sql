-- Recebimento em moeda diferente da do contrato (09/12): cobra em US$, recebe em €.
ALTER TABLE "ProjectReceipt" ADD COLUMN "currency" TEXT;
ALTER TABLE "ProjectReceipt" ADD COLUMN "settledForeign" REAL;
