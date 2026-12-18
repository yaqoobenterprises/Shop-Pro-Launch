-- PostgreSQL requires the new enum label to commit before posting can use it.
ALTER TYPE public.transaction_type ADD VALUE IF NOT EXISTS 'asset_purchase';
