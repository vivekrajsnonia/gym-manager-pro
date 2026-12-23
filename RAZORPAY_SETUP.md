# Razorpay setup for Gym Manager Pro

The GitHub Pages frontend cannot safely hold Razorpay secrets. Payments use authenticated Supabase Edge Functions.

## 1. Add GitHub Actions repository secrets

Open:
https://github.com/vivekrajsnonia/gym-manager-pro

Go to **Settings → Secrets and variables → Actions → New repository secret** and add:

- `SUPABASE_ACCESS_TOKEN` — create from Supabase Dashboard → Account → Access Tokens.
- `RAZORPAY_KEY_ID` — Razorpay Dashboard → Account & Settings → API Keys (start with Test Mode).
- `RAZORPAY_KEY_SECRET` — the matching Test Mode secret.

Never paste the Razorpay secret into chat, source code, or a public repository.

## 2. Apply the database migration

Open Supabase Dashboard → SQL Editor for project `fhtlndwcfgloxjjghzpg`.
Run the contents of `supabase/migrations/20261223000100_razorpay_payments.sql`.

The migration keeps payment rows read-only to browser clients; only the trusted server functions write payment status.

## 3. Deploy

After adding all three GitHub Actions secrets and applying the SQL migration, open the repository's **Actions** tab, choose **Deploy Razorpay Edge Functions**, and press **Run workflow**. The workflow is manual so it will not fail before you configure the secrets.

## 4. Test safely

Use Razorpay Test Mode first. Make a small test payment and confirm:
- a pending order is created,
- the server verifies the signature,
- Razorpay reports the payment as captured,
- the database row changes to `paid`,
- the receipt appears in Gym Manager Pro.

Do not switch to Live Mode until the Razorpay merchant account is activated and the test flow succeeds. Real payment collection is not active until deployment and configuration are complete.
