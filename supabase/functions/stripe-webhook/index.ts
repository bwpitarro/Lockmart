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

  const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY')!, {
    apiVersion: '2024-06-20',
  });
  const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET')!;
  const supabaseAdmin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  try {
    const signature = req.headers.get('stripe-signature');
    if (!signature) {
      return json({ error: 'MISSING_SIGNATURE' }, 400);
    }

    const rawBody = await req.text();
    let event: Stripe.Event;
    try {
      event = await stripe.webhooks.constructEventAsync(rawBody, signature, webhookSecret);
    } catch {
      return json({ error: 'INVALID_SIGNATURE' }, 400);
    }

    // Idempotency claim — replays are acknowledged but not processed again
    const { data: claimed, error: claimErr } = await supabaseAdmin.rpc('claim_stripe_event', {
      p_event_id: event.id,
      p_event_type: event.type,
    });
    if (claimErr) {
      console.error('claim_stripe_event failed:', claimErr);
      return json({ error: 'IDEMPOTENCY_CHECK_FAILED' }, 500);
    }
    if (claimed === false) {
      return json({ received: true, duplicate: true });
    }

    try {
      switch (event.type) {
        // -----------------------------------------------------
        // ONE-TIME CREDIT PURCHASES
        // -----------------------------------------------------
        case 'checkout.session.completed': {
          const session = event.data.object as Stripe.Checkout.Session;
          if (session.mode === 'payment' && session.metadata?.kind === 'credits') {
            const userId = session.metadata.user_id;
            const bundleSize = Number(session.metadata.bundle_size);
            const BUNDLES: Record<number, { credits: number; fund: number }> = {
              10: { credits: 10, fund: 5.0 },
              25: { credits: 25, fund: 12.5 },
            };
            const bundle = BUNDLES[bundleSize];
            if (!userId || !bundle) break;

            // Retrieve the payment intent to confirm it actually succeeded
            const paymentIntentId =
              typeof session.payment_intent === 'string'
                ? session.payment_intent
                : session.payment_intent?.id;
            if (!paymentIntentId) break;

            const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
            if (pi.status !== 'succeeded') break;

            // Atomic credit grant + purchase record + Creator Fund contribution
            const { data: granted, error: grantErr } = await supabaseAdmin.rpc('grant_credits_admin', {
              p_user_id: userId,
              p_bundle_size: bundleSize,
              p_payment_intent: paymentIntentId,
            });
            if (grantErr || !granted?.ok) {
              throw new Error(`credit grant failed for ${userId}`);
            }

            await supabaseAdmin
              .from('payments')
              .update({
                status: 'paid',
                paid_at: new Date().toISOString(),
                stripe_payment_intent_id: paymentIntentId,
                stripe_customer_id:
                  typeof session.customer === 'string' ? session.customer : session.customer?.id ?? null,
              })
              .eq('stripe_checkout_session_id', session.id);


          }
          break;
        }

        // -----------------------------------------------------
        // SUBSCRIPTION LIFECYCLE
        // -----------------------------------------------------
        case 'invoice.paid': {
          const invoice = event.data.object as Stripe.Invoice;
          if (invoice.billing_reason === 'subscription_create' || invoice.billing_reason === 'subscription_cycle') {
            const subscriptionId =
              typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id;
            if (!subscriptionId) break;

            // Actual Stripe processing fee from the real balance transaction
            let fee = 0;
            if (typeof invoice.charge === 'string' && invoice.charge) {
              const charge = await stripe.charges.retrieve(invoice.charge, {
                expand: ['balance_transaction'],
              });
              const bt = charge.balance_transaction as Stripe.BalanceTransaction | null;
              if (bt) fee = bt.fee / 100;
            }

            // Subscriber/creator come from the subscription metadata
            const sub = await stripe.subscriptions.retrieve(subscriptionId);
            const meta = sub.metadata || {};
            const userId = meta.user_id;
            const creatorId = meta.creator_id;
            if (!userId || !creatorId) break;

            const gross = (invoice.amount_paid ?? 0) / 100;

            // Stripe's actual period end, so "paid through" is exact
            const periodEndTs = sub.current_period_end
              ? new Date(sub.current_period_end * 1000).toISOString()
              : null;

            const { data: result, error: recErr } = await supabaseAdmin.rpc('record_paid_subscription', {
              p_subscriber_id: userId,
              p_creator_id: creatorId,
              p_gross: gross,
              p_stripe_fee: fee,
              p_invoice_id: invoice.id,
              p_stripe_subscription_id: subscriptionId,
              p_period_end: periodEndTs,
            });
            if (recErr) throw recErr;

            await supabaseAdmin
              .from('payments')
              .update({
                status: 'paid',
                paid_at: new Date().toISOString(),
                stripe_invoice_id: invoice.id,
                stripe_subscription_id: subscriptionId,
              })
              .eq('user_id', userId)
              .eq('creator_id', creatorId)
              .eq('kind', 'subscription')
              .eq('status', 'pending');
          }
          break;
        }

        case 'invoice.payment_failed': {
          const invoice = event.data.object as Stripe.Invoice;
          const subscriptionId =
            typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id;
          if (subscriptionId) {
            const sub = await stripe.subscriptions.retrieve(subscriptionId);
            const userId = sub.metadata?.user_id;
            const creatorId = sub.metadata?.creator_id;
            if (userId && creatorId) {
              // A failed payment must not retain subscriber benefits
              await supabaseAdmin.rpc('deactivate_subscription_by_stripe_id', {
                p_stripe_subscription_id: subscriptionId,
                p_status: 'past_due',
              });
              await supabaseAdmin
                .from('creator_subscriptions')
                .update({ payment_status: 'declined' })
                .eq('stripe_subscription_id', subscriptionId);
              await supabaseAdmin
                .from('payments')
                .update({ status: 'failed' })
                .eq('user_id', userId)
                .eq('creator_id', creatorId)
                .eq('kind', 'subscription')
                .eq('status', 'pending');
            }
          }
          break;
        }

        case 'customer.subscription.updated': {
          const subscription = event.data.object as Stripe.Subscription;
          const status = subscription.status;

          if (subscription.cancel_at_period_end) {
            // Cancellation scheduled: keep access until the period end, no renewal charge.
            await supabaseAdmin
              .from('creator_subscriptions')
              .update({
                cancel_scheduled_at: new Date(subscription.cancel_at * 1000).toISOString(),
              })
              .eq('stripe_subscription_id', subscription.id);
          } else if (status === 'active' || status === 'trialing') {
            // Reactivated or renewal — clear any scheduled-cancel flag.
            await supabaseAdmin
              .from('creator_subscriptions')
              .update({ cancel_scheduled_at: null })
              .eq('stripe_subscription_id', subscription.id);
          }

          if (status === 'past_due' || status === 'unpaid') {
            await supabaseAdmin.rpc('deactivate_subscription_by_stripe_id', {
              p_stripe_subscription_id: subscription.id,
              p_status: 'past_due',
            });
          }
          break;
        }

        case 'customer.subscription.deleted': {
          const subscription = event.data.object as Stripe.Subscription;
          await supabaseAdmin.rpc('deactivate_subscription_by_stripe_id', {
            p_stripe_subscription_id: subscription.id,
            p_status: 'canceled',
          });
          break;
        }

        // -----------------------------------------------------
        // REFUNDS / CHARGEBACKS
        // -----------------------------------------------------
        case 'charge.refunded': {
          const charge = event.data.object as Stripe.Charge;
          const piId = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
          if (!piId) break;

          // Process each refund item individually (partial + full refunds), each
          // with its own refund id so duplicates can never double-deduct.
          const refundItems = charge.refunds?.data?.filter((r) => r.status === 'succeeded') ?? [];
          for (const refund of refundItems) {
            const { data: result, error: refundErr } = await supabaseAdmin.rpc('process_credit_refund', {
              p_payment_intent: piId,
              p_amount: refund.amount / 100,
              p_stripe_refund_id: refund.id,
            });
            if (refundErr) {
              console.error('refund processing error:', refund.id, refundErr);
            } else if (result === 'flagged' || result === 'payment_not_found') {
              console.error('refund needs attention:', result, refund.id, piId);
            }
          }
          break;
        }

        case 'charge.dispute.created': {
          const dispute = event.data.object as Stripe.Dispute;
          const piId = typeof dispute.payment_intent === 'string' ? dispute.payment_intent : dispute.payment_intent?.id;
          if (!piId) break;
          const { data: result } = await supabaseAdmin.rpc('claim_chargeback', {
            p_payment_intent: piId,
            p_amount: dispute.amount / 100,
            p_stripe_dispute_id: dispute.id,
            p_reason: dispute.reason ?? '',
          });
          if (result !== 'ok') {
            console.error('chargeback claim result:', result, piId);
          }
          break;
        }

        case 'charge.failed': {
          const charge = event.data.object as Stripe.Charge;
          const sessionId = charge.metadata?.session_id;
          if (sessionId) {
            await supabaseAdmin
              .from('payments')
              .update({ status: 'failed' })
              .eq('stripe_checkout_session_id', sessionId)
              .eq('status', 'pending');
          } else {
            const piId = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
            if (piId) {
              await supabaseAdmin
                .from('payments')
                .update({ status: 'failed' })
                .eq('stripe_payment_intent_id', piId)
                .eq('status', 'pending');
            }
          }
          break;
        }

        default:
          break;
      }

      return json({ received: true });
    } catch (handlerErr) {
      // Release the idempotency claim so Stripe's retry can be processed
      await supabaseAdmin.from('stripe_events').delete().eq('event_id', event.id);
      console.error('webhook handler error:', handlerErr);
      return json({ error: 'PROCESSING_FAILED' }, 500);
    }
  } catch (err) {
    console.error('stripe-webhook error:', err);
    return json({ error: 'WEBHOOK_FAILED' }, 500);
  }
});
