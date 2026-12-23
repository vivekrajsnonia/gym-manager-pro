import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const razorpayKeyId = Deno.env.get("RAZORPAY_KEY_ID")!;
    const razorpayKeySecret = Deno.env.get("RAZORPAY_KEY_SECRET")!;
    if (!razorpayKeyId || !razorpayKeySecret) return json({ error: "Razorpay is not configured on the server" }, 503);

    const authHeader = req.headers.get("Authorization") || "";
    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Sign in required" }, 401);

    const { gymId, memberId, amount, paymentFor = "membership" } = await req.json();
    const rupees = Number(amount);
    if (!gymId || !memberId || !Number.isFinite(rupees) || rupees <= 0 || rupees > 1000000) {
      return json({ error: "Valid gym, member and payment amount are required" }, 400);
    }
    if (!["admission", "membership", "personal_training", "other"].includes(paymentFor)) {
      return json({ error: "Invalid payment category" }, 400);
    }

    const admin = createClient(supabaseUrl, serviceKey);
    const [{ data: gym }, { data: member }, { data: link }] = await Promise.all([
      admin.from("gyms").select("id,name,owner_user_id").eq("id", gymId).maybeSingle(),
      admin.from("members").select("id,gym_id,full_name,phone").eq("id", memberId).maybeSingle(),
      admin.from("gym_users").select("gym_id,role,active").eq("gym_id", gymId).eq("user_id", user.id).eq("active", true).maybeSingle(),
    ]);
    if (!gym || (gym.owner_user_id !== user.id && !link)) return json({ error: "You do not have access to this gym" }, 403);
    if (!member || member.gym_id !== gymId) return json({ error: "Member does not belong to this gym" }, 404);

    const amountPaise = Math.round(rupees * 100);
    const receipt = `gmp_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
    const orderResponse = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        "Authorization": "Basic " + btoa(`${razorpayKeyId}:${razorpayKeySecret}`),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ amount: amountPaise, currency: "INR", receipt, notes: { gym_id: gymId, member_id: memberId, user_id: user.id } }),
    });
    const order = await orderResponse.json();
    if (!orderResponse.ok) return json({ error: order.error?.description || "Razorpay order creation failed" }, 502);

    const { error: insertError } = await admin.from("payments").insert({
      gym_id: gymId, member_id: memberId, amount: rupees, currency: "INR",
      payment_for: paymentFor, status: "pending", gateway: "razorpay",
      gateway_order_id: order.id,
    });
    if (insertError) return json({ error: "Could not save payment order: " + insertError.message }, 500);

    return json({
      keyId: razorpayKeyId, orderId: order.id, amount: amountPaise, currency: "INR",
      name: gym.name, description: `${paymentFor} payment for ${member.full_name}`,
      prefill: { name: member.full_name, contact: member.phone },
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Unexpected server error" }, 500);
  }
});
