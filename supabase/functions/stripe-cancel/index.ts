import Stripe from 'npm:stripe@17.4.0';
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization') || '';

    // The caller's identity comes from their JWT, never from the body
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } }
    );
    const { data: { user }, error: userErr } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''));
    if (userErr || !user) {
      return json({ error: 'NOT_AUTHENTICATED' }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const subscriptionId = body?.subscription_id;
    if (!subscriptionId) {
      return json({ error: 'MISSING_SUBSCRIPTION' }, 400);
    }

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    // Ownership check: the subscription must belong to the authenticated user
    const { data: sub, error: subErr } = await supabaseAdmin
      .from('creator_subscriptions')
      .select('id, status, stripe_subscription_id, current_period_end, cancel_scheduled_at')
      .eq('id', subscriptionId)
      .eq('subscriber_id', user.id)
      .maybeSingle();

    if (subErr || !sub) {
      return json({ error: 'SUBSCRIPTION_NOT_FOUND' }, 404);
    }
    if (sub.status !== 'active') {
      return json({ error: 'NOT_ACTIVE' }, 409);
    }
    if (sub.cancel_scheduled_at) {
      return json({ error: 'ALREADY_SCHEDULED' }, 409);
    }
    if (!sub.stripe_subscription_id) {
      return json({ error: 'NO_STRIPE_SUBSCRIPTION' }, 409);
    }

    const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, {
      apiVersion: '2024-06-20',
    });

    // Cancel at period end: the user keeps access through the paid-through date
    // and Stripe will not charge the next renewal.
    const stripeSub = await stripe.subscriptions.update(sub.stripe_subscription_id, {
      cancel_at_period_end: true,
    });

    if (!stripeSub.cancel_at_period_end) {
      return json({ error: 'CANCEL_NOT_CONFIRMED' }, 502);
    }

    const scheduledFor = stripeSub.cancel_at
      ? new Date(stripeSub.cancel_at * 1000).toISOString()
      : (stripeSub.current_period_end
          ? new Date(stripeSub.current_period_end * 1000).toISOString()
          : (sub.current_period_end as string));

    const { error: updateErr } = await supabaseAdmin
      .from('creator_subscriptions')
      .update({ cancel_scheduled_at: scheduledFor })
      .eq('id', sub.id);

    if (updateErr) {
      // Stripe has confirmed the cancellation; the webhook for
      // customer.subscription.updated will set this flag too, so report success.
      console.error('cancel flag update failed (webhook will reconcile):', updateErr);
    }

    return json({
      ok: true,
      cancel_scheduled_at: scheduledFor,
      paid_through: stripeSub.current_period_end
        ? new Date(stripeSub.current_period_end * 1000).toISOString()
        : null,
    });
  } catch (err) {
    console.error('stripe-cancel error:', err);
    return json({ error: 'CANCEL_FAILED' }, 500);
  }
});
