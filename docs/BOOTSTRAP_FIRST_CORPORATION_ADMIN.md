# Controlled One-Time Bootstrap Procedure — First MSRTC Corporation Administrator

Public staff registration and public bootstrap endpoints are **strictly disabled** in *Where Is My Lal Pari*.  
All ongoing staff accounts must follow the hierarchical **Request → Mandatory Superior Approval → Provisioned Invitation → Password Activation** workflow.

To initialize the very first **Corporation Administrator** on a fresh Supabase database, execute the following controlled one-time server/SQL procedure.

---

## Prerequisites

1. Apply all Supabase migrations in `supabase/migrations/` in chronological order, including:
   - `20261203000100_core_hierarchy_and_roles.sql`
   - `20261203000200_fleet_routes_and_trips.sql`
   - `20261203000300_audit_logs.sql`
   - `20261203000400_row_level_security.sql`
   - `20261203000500_phase3_auth_rls_refinements.sql`
   - `20261204000100_hierarchical_staff_onboarding_and_approval.sql`
   - `20261204000200_hierarchical_onboarding_rls_and_rpcs.sql`
2. Deploy the Supabase Edge Functions:
   - `staff-employee-login`
   - `staff-approve-and-provision`
   - `staff-account-lifecycle`
3. Configure Supabase Auth **Redirect URLs** to allow:
   - `<YOUR_APP_ORIGIN>/staff/activate-account`
   - `<YOUR_APP_ORIGIN>/staff/reset-password`

---

## Step 1 — Provision the Initial Auth Identity (Supabase Dashboard / CLI)

1. Open **Supabase Dashboard → Authentication → Users → Add user → Create new user**.
2. Enter the official Corporation Administrator email address and a strong initial password.
3. Check **Auto Confirm User** and click **Create user**.
4. Copy the generated **User UID** (`uuid`).

*(Never store plaintext passwords inside `public.profiles` or repository files.)*

---

## Step 2 — Run the Locked One-Time Bootstrap Function

Open **Supabase Dashboard → SQL Editor** (running as `postgres` / `service_role`) and run:

```sql
SELECT public.bootstrap_first_corporation_admin(
  p_auth_user_id  => '<PASTE-USER-UID-HERE>'::uuid,
  p_full_name     => 'MSRTC Chief Corporation Administrator',
  p_employee_code => 'MSRTC-CORP-001',
  p_phone         => '+91-22-00000000',
  p_designation   => 'Chief Corporation Administrator'
);
```

### What This Function Enforces

- **Server/Admin Only:** `EXECUTE` is explicitly revoked from `PUBLIC`, `anon`, and `authenticated`.
- **Atomic One-Time Lock:** Uses a PostgreSQL transaction advisory lock and verifies that zero existing `corporation` profiles exist. Any second execution automatically fails with:
  > `First Corporation Administrator bootstrap is already locked...`
- **Audit Trail:** Automatically logs the bootstrap activation event to `public.audit_logs`.

---

## Step 3 — Provisioning a Second Corporation Approver (Dual Control)

Because the hierarchical workflow strictly forbids **self-approval** (`creator !== approver`), if a single Corporation Administrator wishes to approve requests created by another Corporation Administrator (for example, creating a second Corporation Administrator or Division Officer):

- **Recommended dual-control practice:** Provision a designated second senior approver (or initial Division Officer) via controlled governance or have a Division / Corporation peer approve requests created by another officer.
- Note: A Corporation Administrator can create a Division Officer request only when another active Corporation Administrator exists to approve it—ensuring **no single officer can ever self-approve an account**. If you are setting up a two-person Corporation HQ team for initial rollout, repeat Step 1 for the second founding Corporation officer or bootstrap a second officer strictly via a DBA change ticket before going live, after which **every subsequent account** flows exclusively through `employee_account_requests` → approval → Edge Function provisioning.

---

## Verification

1. Visit `/staff/login` and sign in with the bootstrapped Corporation Administrator's email and password.
2. Confirm automatic redirection to `/staff/corporation`.
3. Verify that calling `bootstrap_first_corporation_admin(...)` a second time raises an exception.
