import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { createSupabaseAdminClient } from "@/lib/supabase/adminClient";

type ProfileFields = { tier: "free" | "pro"; stripe_customer_id?: string; stripe_subscription_id: string | null };

/** Aktualisiert das Profil und liefert, ob eine Zeile getroffen wurde.
 * supabase-js wirft bei Fehlern nicht, sondern liefert `{ error }` — hier wird
 * daraus eine Exception, damit POST mit 500 antwortet und Stripe erneut
 * zustellt. Nur Code und Meldung übernehmen: `details` kann Zeilenwerte
 * enthalten und gehört nicht ins Log. */
async function updateProfile(column: "id" | "stripe_customer_id", value: string, fields: ProfileFields): Promise<boolean> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("profiles")
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq(column, value)
    .select("id");
  if (error) {
    throw new Error(`profiles update failed (code ${error.code || "none"}): ${error.message}`);
  }
  return data.length > 0;
}

export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "STRIPE_WEBHOOK_SECRET not configured" }, { status: 500 });
  }

  const body = await request.text();
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing stripe-signature header" }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, signature, secret);
  } catch (error) {
    return NextResponse.json({ error: `Invalid signature: ${(error as Error).message}` }, { status: 400 });
  }

  try {
    await handleEvent(event);
  } catch (error) {
    // Jeder Status außer 2xx lässt Stripe das Ereignis erneut zustellen.
    console.error(`Stripe webhook ${event.type} (${event.id}) failed: ${(error as Error).message}`);
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}

async function handleEvent(event: Stripe.Event) {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const userId = session.client_reference_id;
      if (userId && typeof session.customer === "string") {
        const updated = await updateProfile("id", userId, {
          tier: "pro",
          stripe_customer_id: session.customer,
          stripe_subscription_id: typeof session.subscription === "string" ? session.subscription : null,
        });
        if (!updated) {
          throw new Error("no profile matches client_reference_id");
        }
      }
      break;
    }
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const subscription = event.data.object as Stripe.Subscription;
      const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
      const isActive = subscription.status === "active" || subscription.status === "trialing";
      const updated = await updateProfile("stripe_customer_id", customerId, {
        tier: isActive ? "pro" : "free",
        stripe_subscription_id: isActive ? subscription.id : null,
      });
      if (!updated) {
        // stripe_customer_id wird erst durch checkout.session.completed gesetzt,
        // und Stripe garantiert keine Reihenfolge.
        // - deleted: erneut zustellen lassen. Sonst setzt ein verspätetes
        //   checkout.session.completed das gekündigte Abo dauerhaft auf "pro".
        //   Gehört der Kunde zu keinem Profil mehr (Konto gelöscht), gibt
        //   Stripe nach einigen Tagen von selbst auf.
        // - updated: bestätigen. checkout.session.completed setzt "pro" selbst;
        //   eine spätere Wiederholung brächte nur einen veralteten Stand und
        //   könnte einen zahlenden Kunden auf "free" zurücksetzen.
        if (event.type === "customer.subscription.deleted") {
          throw new Error("no profile matches the Stripe customer");
        }
        console.warn(`Stripe webhook ${event.type} (${event.id}): no profile matches the Stripe customer, skipped`);
      }
      break;
    }
    default:
      break;
  }
}
