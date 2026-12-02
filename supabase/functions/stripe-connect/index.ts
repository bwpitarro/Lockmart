import Stripe from 'npm:stripe@17.4.0';
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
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

    // Caller identity from the JWT, never from the body
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } }
    );
    const { data: { user }, error: userErr } = await supabase.auth.getUser(
      authHeader.replace('Bearer ', '')
    );
    if (userErr || !user) {
      return json({ error: 'NOT_AUTHENTICATED' }, 401);
    }

    const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, {
      apiVersion: '2024-06-20',
    });
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    const origin = req.headers.get('origin') || req.headers.get('referer') || '';
    const siteUrl = origin.startsWith('http') ? origin.replace(/\/$/, '') : '';
    if (!siteUrl) {
      return json({ error: 'MISSING_ORIGIN' }, 400);
    }

    async function syncAccount(stripeAccountId: string) {
      const acct = await stripe.accounts.retrieve(stripeAccountId);
      const onboardingStatus =
        acct.payouts_enabled ? 'complete' : acct.details_submitted ? 'pending' : 'incomplete';
      await supabaseAdmin.from('stripe_connect_accounts').upsert({
        user_id: user.id,
        stripe_account_id: stripeAccountId,
        onboarding_status: onboardingStatus,
        payouts_enabled: acct.payouts_enabled,
        details_submitted: acct.details_submitted,
        charges_enabled: acct.charges_enabled,
        updated_at: new Date().toISOString(),
      });
      return {
        onboarding_status: onboardingStatus,
        payouts_enabled: acct.payouts_enabled,
        details_submitted: acct.details_submitted,
      };
    }

    // GET: return the caller's current Connect status (refreshed from Stripe)
    if (req.method === 'GET') {
      const { data: row } = await supabaseAdmin
        .from('stripe_connect_accounts')
        .select('stripe_account_id')
        .eq('user_id', user.id)
        .maybeSingle();

      if (!row) {
        return json({ connected: false, onboarding_status: null, payouts_enabled: false });
      }
      const status = await syncAccount(row.stripe_account_id);
      return json({ connected: true, ...status });
    }

    // POST: create the connected account (once) and return an onboarding link
    const body = await req.json().catch(() => ({}));
    const action = body?.action;

    if (action === 'start_onboarding') {
      const { data: existing } = await supabaseAdmin
        .from('stripe_connect_accounts')
        .select('stripe_account_id')
        .eq('user_id', user.id)
        .maybeSingle();

      let accountId = existing?.stripe_account_id;
      if (!accountId) {
        const account = await stripe.accounts.create({
          type: 'express',
          email: user.email ?? undefined,
          metadata: { supabase_user_id: user.id },
        });
        accountId = account.id;
        await supabaseAdmin.from('stripe_connect_accounts').insert({
          user_id: user.id,
          stripe_account_id: accountId,
          onboarding_status: 'incomplete',
        });
      }

      const link = await stripe.accountLinks.create({
        account: accountId,
        refresh_url: `${siteUrl}/wallet?connect=refresh`,
        return_url: `${siteUrl}/wallet?connect=return`,
        type: 'account_onboarding',
      });

      return json({ url: link.url });
    }

    if (action === 'refresh_status') {
      const { data: row } = await supabaseAdmin
        .from('stripe_connect_accounts')
        .select('stripe_account_id')
        .eq('user_id', user.id)
        .maybeSingle();
      if (!row) {
        return json({ connected: false, onboarding_status: null, payouts_enabled: false });
      }
      const status = await syncAccount(row.stripe_account_id);
      return json({ connected: true, ...status });
    }

    return json({ error: 'UNKNOWN_ACTION' }, 400);
  } catch (err) {
    console.error('stripe-connect error:', err);
    return json({ error: 'CONNECT_FAILED' }, 500);
  }
});
