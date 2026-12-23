import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function hmacHex(secret: string, message: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const keySecret = Deno.env.get("RAZORPAY_KEY_SECRET")!;
    const keyId = Deno.env.get("RAZORPAY_KEY_ID")!;
    const authHeader = req.headers.get("Authorization") || "";
    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Sign in required" }, 401);

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = await req.json();
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) return json({ error: "Missing Razorpay verification fields" }, 400);

    const admin = createClient(supabaseUrl, serviceKey);
    const { data: payment, error: lookupError } = await admin.from("payments")
      .select("id,gym_id,amount,status,gateway_order_id")
      .eq("gateway_order_id", razorpay_order_id).eq("gateway", "razorpay").maybeSingle();
    if (lookupError || !payment) return json({ error: "Payment order not found" }, 404);
    const [{ data: gym }, { data: link }] = await Promise.all([
      admin.from("gyms").select("owner_user_id").eq("id", payment.gym_id).maybeSingle(),
      admin.from("gym_users").select("role,active").eq("gym_id", payment.gym_id).eq("user_id", user.id).eq("active", true).maybeSingle(),
    ]);
    if (!gym || (gym.owner_user_id !== user.id && !link)) return json({ error: "You do not have access to this payment" }, 403);

    const expected = await hmacHex(keySecret, `${razorpay_order_id}|${razorpay_payment_id}`);
    if (!safeEqual(expected, String(razorpay_signature))) return json({ error: "Invalid payment signature" }, 400);

    const rp = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpay_payment_id)}`, {
      headers: { "Authorization": "Basic " + btoa(`${keyId}:${keySecret}`) },
    });
    const details = await rp.json();
    if (!rp.ok || details.order_id !== razorpay_order_id || details.status !== "captured" ||
        details.currency !== "INR" || Number(details.amount) !== Math.round(Number(payment.amount) * 100)) {
      return json({ error: "Razorpay reports that this payment is not captured or the amount does not match" }, 409);
    }

    if (payment.status !== "paid") {
      const receipt = `GMP-${Date.now()}`;
      const { error: updateError } = await admin.from("payments").update({
        status: "paid", gateway_payment_id: razorpay_payment_id,
        receipt_number: receipt, paid_at: new Date().toISOString(),
      }).eq("id", payment.id).eq("status", "pending");
      if (updateError) return json({ error: "Payment verified but database update failed: " + updateError.message }, 500);
    }
    return json({ verified: true, status: "paid", paymentId: razorpay_payment_id });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Unexpected server error" }, 500);
  }
});
