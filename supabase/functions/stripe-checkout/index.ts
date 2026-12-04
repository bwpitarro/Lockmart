import Stripe from 'npm:stripe@17.4.0';
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

const BUNDLES: Record<number, { credits: number; price: number; fund: number }> = {
  10: { credits: 10, price: 10.0, fund: 5.0 },
  25: { credits: 25, price: 25.0, fund: 12.5 },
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
    const kind = body?.kind;

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    // Server-side compliance gate: the buyer must be eligible for purchases
    // and subscriptions from their state. Never trust the browser on this.
    const { data: eligibility } = await supabaseAdmin.rpc('check_user_eligibility', {
      p_user_id: user.id,
      p_action: kind === 'subscription' ? 'subscriptions' : 'picks',
    });
    if (!eligibility?.eligible) {
      return json({ error: eligibility?.code || 'STATE_UNAVAILABLE' }, 403);
    }

    const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, {
      apiVersion: '2024-06-20',
    });

    const origin = req.headers.get('origin') || req.headers.get('referer') || '';
    const siteUrl = origin.startsWith('http') ? origin.replace(/\/$/, '') : '';
    if (!siteUrl) {
      return json({ error: 'MISSING_ORIGIN' }, 400);
    }

    // ---------------------------------------------------------
    // CREDIT BUNDLES
    // ---------------------------------------------------------
    if (kind === 'credits') {
      const bundleSize = Number(body?.bundle_size);
      const bundle = BUNDLES[bundleSize];
      if (!bundle) {
        return json({ error: 'INVALID_BUNDLE' }, 400);
      }

      // Reuse the buyer's Stripe customer when one is already linked
      const { data: acct } = await supabaseAdmin
        .from('pick_credit_accounts')
        .select('stripe_customer_id')
        .eq('user_id', user.id)
        .maybeSingle();
      let customerId: string | undefined = acct?.stripe_customer_id || undefined;
      if (!customerId && user.email) {
        const customers = await stripe.customers.list({ email: user.email, limit: 1 });
        customerId = customers.data[0]?.id;
      }

      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        customer: customerId,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: 'usd',
              unit_amount: Math.round(bundle.price * 100),
              product_data: { name: `LockMart — ${bundle.credits} Pick Credits` },
            },
          },
        ],
        metadata: {
          kind: 'credits',
          user_id: user.id,
          bundle_size: String(bundleSize),
        },
        success_url: `${siteUrl}/membership?checkout=success`,
        cancel_url: `${siteUrl}/membership?checkout=cancelled`,
      });

      await supabaseAdmin.from('payments').insert({
        user_id: user.id,
        kind: 'credits',
        bundle_size: bundleSize,
        amount: bundle.price,
        status: 'pending',
        stripe_checkout_session_id: session.id,
        stripe_customer_id: customerId ?? null,
      });

      if (customerId) {
        await supabaseAdmin
          .from('pick_credit_accounts')
          .update({ stripe_customer_id: customerId })
          .eq('user_id', user.id);
      }

      return json({ url: session.url });
    }

    // ---------------------------------------------------------
    // CREATOR SUBSCRIPTIONS
    // ---------------------------------------------------------
    if (kind === 'subscription') {
      const creatorId = body?.creator_id;
      if (!creatorId || creatorId === user.id) {
        return json({ error: 'INVALID_CREATOR' }, 400);
      }

      // Price comes from the creator's published profile, never the browser
      const { data: creatorProfile } = await supabaseAdmin
        .from('profiles')
        .select('subscription_price, is_creator_enabled')
        .eq('user_id', creatorId)
        .maybeSingle();

      if (!creatorProfile) {
        return json({ error: 'CREATOR_NOT_FOUND' }, 404);
      }
      if (!creatorProfile.is_creator_enabled) {
        return json({ error: 'CREATOR_NOT_ENABLED' }, 400);
      }

      // Creator-side compliance: restricted creators and states that disallow
      // creator payouts cannot take on new subscription revenue.
      const { data: creatorEligibility } = await supabaseAdmin.rpc('check_user_eligibility', {
        p_user_id: creatorId,
        p_action: 'creator_payouts',
      });
      if (!creatorEligibility?.eligible) {
        return json({ error: 'CREATOR_INELIGIBLE' }, 403);
      }

      const price = Number(creatorProfile.subscription_price);
      if (!Number.isFinite(price) || price < 0.5) {
        return json({ error: 'INVALID_CREATOR_PRICE' }, 400);
      }

      // Existing paid subscription must not be duplicated
      const { data: existingSub } = await supabaseAdmin
        .from('creator_subscriptions')
        .select('id, status')
        .eq('subscriber_id', user.id)
        .eq('creator_id', creatorId)
        .maybeSingle();

      if (existingSub?.status === 'active') {
        return json({ error: 'ALREADY_SUBSCRIBED' }, 409);
      }

      const customers = await stripe.customers.list({ email: user.email ?? '', limit: 1 });
      let customerId = customers.data[0]?.id;
      if (!customerId && user.email) {
        const customer = await stripe.customers.create({
          email: user.email,
          metadata: { user_id: user.id },
        });
        customerId = customer.id;
      }
      if (!customerId) {
        return json({ error: 'MISSING_EMAIL' }, 400);
      }

      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        customer: customerId,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: 'usd',
              unit_amount: Math.round(price * 100),
              recurring: { interval: 'month' },
              product_data: { name: `LockMart — Creator Monthly Subscription` },
            },
          },
        ],
        subscription_data: {
          metadata: {
            kind: 'subscription',
            user_id: user.id,
            creator_id: creatorId,
          },
        },
        metadata: {
          kind: 'subscription',
          user_id: user.id,
          creator_id: creatorId,
        },
        success_url: `${siteUrl}/subscriptions?checkout=success`,
        cancel_url: `${siteUrl}/subscriptions?checkout=cancelled`,
      });

      // Pending (incomplete) row — activated only by the verified webhook
      if (existingSub) {
        await supabaseAdmin
          .from('creator_subscriptions')
          .update({ status: 'incomplete', monthly_price: price })
          .eq('id', existingSub.id);
      } else {
        await supabaseAdmin.from('creator_subscriptions').insert({
          subscriber_id: user.id,
          creator_id: creatorId,
          monthly_price: price,
          creator_payout: Math.round(price * 0.8 * 100) / 100,
          platform_fee: Math.round(price * 0.2 * 100) / 100,
          status: 'incomplete',
        });
      }

      await supabaseAdmin.from('payments').insert({
        user_id: user.id,
        kind: 'subscription',
        creator_id: creatorId,
        amount: price,
        status: 'pending',
        stripe_checkout_session_id: session.id,
        stripe_customer_id: customerId,
      });

      await supabaseAdmin
        .from('pick_credit_accounts')
        .upsert({ user_id: user.id, stripe_customer_id: customerId });

      return json({ url: session.url });
    }

    return json({ error: 'UNKNOWN_KIND' }, 400);
  } catch (err) {
    console.error('stripe-checkout error:', err);
    return json({ error: 'CHECKOUT_FAILED' }, 500);
  }
});
