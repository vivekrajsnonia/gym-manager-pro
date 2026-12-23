# Razorpay setup for Gym Manager Pro

The web app is hosted on GitHub Pages. GitHub Pages cannot safely hold Razorpay secrets or create trusted orders, so payments use Supabase Edge Functions.

## Required server secrets

Set these secrets in the Supabase project (never put the secret in index.html or GitHub):

- `RAZORPAY_KEY_ID` — Razorpay API key ID
- `RAZORPAY_KEY_SECRET` — Razorpay API key secret
- `SUPABASE_SERVICE_ROLE_KEY` — existing Supabase service-role key (keep private)

The Edge Functions also receive `SUPABASE_URL` and `SUPABASE_ANON_KEY` from Supabase.

## Deploy

From a trusted computer with Supabase CLI installed and the project linked:

```sh
supabase secrets set RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxx RAZORPAY_KEY_SECRET=your_secret
supabase functions deploy create-razorpay-order
supabase functions deploy verify-razorpay-payment
```

Do not commit real keys. Use Razorpay Test Mode first; switch to Live Mode only after successful test payments and account activation.

## Flow

1. An authenticated gym owner/staff requests an order.
2. The server checks gym access and confirms the member belongs to that gym.
3. The server creates the Razorpay order and stores a pending payment row.
4. Razorpay Checkout collects payment.
5. The server verifies the HMAC signature and confirms Razorpay reports a captured INR payment with the exact amount.
6. Only then does the server mark the payment as paid.

The current static frontend still displays its demo-payment flow until the Edge Functions are deployed and the checkout UI is connected. This setup does not claim that live payments are active.
