// Phase 13 — Scheduled platform operations: daily alert checks, admin digests,
// and creator weekly summaries. Called by the `lockmart-daily-ops` cron job.
// Requires the shared x-grading-secret header (same trust model as grading).
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-grading-secret",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const secret = (req.headers.get("x-grading-secret") || "").trim();
    if (!secret) {
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) {
      return new Response(JSON.stringify({ error: "not configured" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const sb = createClient(supabaseUrl, serviceKey);

    // Verify the shared secret against the database (same helper grading uses).
    const { data: secretOk, error: secretError } = await sb.rpc("verify_grading_secret", { p_secret: secret });
    if (secretError || secretOk !== true) {
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 1. Run the operational alert checks (deduped, advisory only).
    const { data: alertsInserted, error: alertsError } = await sb.rpc("run_scheduled_ops_checks");
    if (alertsError) {
      console.error("ops checks failed:", alertsError.message);
    }

    // 2. Admin daily digest: an in-app summary for each admin. The digest itself
    //    is deduped by a daily alert row so admins are not flooded on refreshes.
    const { data: summary, error: summaryError } = await sb.rpc("get_admin_daily_summary");
    const day = new Date().toISOString().slice(0, 10);
    if (!summaryError && summary && summary.open_alerts !== undefined) {
      const s = summary as Record<string, number | string>;
      const digestBody = [
        `New users: ${s.new_users} · New picks: ${s.new_picks} · Graded: ${s.picks_graded}`,
        `Purchases: ${s.purchases} (${s.purchase_revenue}) · Failed payments: ${s.failed_transactions}`,
        `Pending payouts: ${s.pending_payouts} · Open support: ${s.open_support} · Open alerts: ${s.open_alerts}`,
        `Details in Admin > Intelligence.`,
      ].join("\n");

      const { data: admins } = await sb
        .from("profiles")
        .select("user_id")
        .eq("is_admin", true);
      for (const a of admins || []) {
        await sb.rpc("create_notification", {
          p_user_id: (a as { user_id: string }).user_id,
          p_type: "admin_digest",
          p_title: `Daily platform summary — ${day}`,
          p_body: digestBody,
          p_link_path: "/admin?tab=intelligence",
          p_pref_column: "notify_weekly_summary",
        });
      }
      // Record the digest in the alerts feed (deduped daily) so the send is auditable.
      await sb
        .from("admin_ops_alerts")
        .upsert({
          alert_key: `admin_digest_sent:${day}`,
          alert_type: "admin_digest_sent",
          severity: "info",
          affected_system: "Admin",
          title: "Daily summary delivered",
          summary: "Automated daily summary was generated and delivered in-app to admins.",
          detail: summary as unknown as object,
          recommended_action: "",
        }, { onConflict: "alert_key" });
    }

    // 3. Creator weekly summary (respects each creator's notify_weekly_summary toggle).
    //    Mondays only (UTC): day-of-week 1.
    if (new Date().getUTCDay() === 1) {
      const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
      const { data: earningsRows } = await sb
        .from("creator_earnings")
        .select("user_id, earnings, unlocks_count")
        .gte("created_at", weekAgo);
      const byCreator = new Map<string, { unlocks: number; earned: number }>();
      for (const row of (earningsRows as Array<{ user_id: string; earnings: number; unlocks_count: number }>) || []) {
        const cur = byCreator.get(row.user_id) || { unlocks: 0, earned: 0 };
        cur.unlocks += Number(row.unlocks_count || 0);
        cur.earned += Number(row.earnings || 0);
        byCreator.set(row.user_id, cur);
      }
      const weekLabel = day;
      for (const [creatorId, stats] of byCreator) {
        // create_notification skips users whose notify_weekly_summary is off.
        await sb.rpc("create_notification", {
          p_user_id: creatorId,
          p_type: "weekly_summary",
          p_title: `Your week on LockMart — ${weekLabel}`,
          p_body: `Last 7 days: ${stats.unlocks} pick unlock${stats.unlocks !== 1 ? "s" : ""} and $${stats.earned.toFixed(2)} in unlock earnings (actual ledger totals). Past results never guarantee future outcomes.`,
          p_link_path: "/profile",
          p_pref_column: "notify_weekly_summary",
        });
      }
      // Milestone nudges: creators crossing 25 or 100 graded picks, or their first 10 unlocks.
      const { data: milestoneRows } = await sb
        .from("picks")
        .select("user_id, result");
      if (milestoneRows) {
        const gradedByCreator = new Map<string, number>();
        for (const row of milestoneRows as Array<{ user_id: string; result: string }>) {
          if (["WIN", "LOSS", "PUSH"].includes(row.result)) {
            gradedByCreator.set(row.user_id, (gradedByCreator.get(row.user_id) || 0) + 1);
          }
        }
        for (const [creatorId, graded] of gradedByCreator) {
          if (graded === 25 || graded === 100) {
            await sb.rpc("create_notification", {
              p_user_id: creatorId,
              p_type: "milestone",
              p_title: `Milestone: ${graded} graded picks`,
              p_body: `You have ${graded} officially graded picks. Keep building your verified record.`,
              p_link_path: "/profile",
              p_pref_column: "notify_milestones",
            });
          }
        }
      }
    }

    // 4. Record the daily report snapshot after checks (§8).
    const { error: snapError } = await sb.rpc("record_admin_report_snapshot", { p_type: "daily_activity" });
    if (snapError) console.error("daily snapshot failed:", snapError.message);

    return new Response(
      JSON.stringify({ ok: true, day, alerts_inserted: alertsInserted ?? null }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("daily-ops error:", err);
    return new Response(JSON.stringify({ error: "internal" }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
