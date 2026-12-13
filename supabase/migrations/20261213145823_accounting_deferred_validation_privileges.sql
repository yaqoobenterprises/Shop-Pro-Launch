-- PostgreSQL 17 fires deferred validators after the checked RPC restores the caller role.
-- Keep ledger tables private; elevate only this fixed, non-callable trigger validator.
ALTER FUNCTION private.accounting_deferred_validate() SECURITY DEFINER;
ALTER FUNCTION private.accounting_deferred_validate() SET search_path='';
REVOKE ALL ON FUNCTION private.accounting_deferred_validate() FROM PUBLIC,anon,authenticated;
