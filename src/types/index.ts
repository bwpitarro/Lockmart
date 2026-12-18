export interface Profile {
  id: string;
  user_id: string;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  date_of_birth: string;
  bio: string;
  avatar_url: string;
  instagram_connected: boolean;
  instagram_handle: string;
  x_connected: boolean;
  x_handle: string;
  is_verified: boolean;
  is_admin: boolean;
  state: string;
  state_code: string | null;
  state_verified: boolean;
  restricted_at: string | null;
  restricted_reason: string | null;
  created_at: string;
  subscription_price: number;
  is_creator_enabled: boolean;
  subscription_bio: string;
}

export interface Sport {
  id: string;
  key: string;
  name: string;
  icon: string;
  display_order: number;
}

export interface Game {
  id: string;
  event_id: string;
  sport_key: string;
  sport_name: string;
  away_team: string;
  home_team: string;
  game_date: string;
  game_time: string;
  commence_time: string;
  status: string;
  spread_away: { point: string; price: string };
  spread_home: { point: string; price: string };
  moneyline_away: { price: string };
  moneyline_home: { price: string };
  total_over: { point: string; price: string };
  total_under: { point: string; price: string };
  season: number;
  week: number;
  away_score?: number | null;
  home_score?: number | null;
  score_source?: string | null;
  score_updated_at?: string | null;
}

export interface Pick {
  id: string;
  user_id: string;
  username: string;
  sport_key: string;
  sport_name: string;
  game_id: string;
  event_id: string;
  away_team: string;
  home_team: string;
  market: string;
  selection: string;
  line: string;
  odds: string;
  result: string;
  season: number;
  week: number;
  submitted_at: string;
  locked: boolean;
  copy_status: string;
  share_url: string;
  units: number;
  game_commence_time?: string | null;
  graded_at?: string | null;
  grading_source?: string | null;
  voided?: boolean;
}

export interface MembershipPlan {
  id: string;
  tier: string;
  name: string;
  billing: string;
  price: number;
  picks_per_week: number;
  description: string;
}

export interface PendingPlanChange {
  plan_tier: string;
  billing_type: string;
  price: number;
  picks_per_week: number;
}

export interface UserMembership {
  id: string;
  user_id: string;
  plan_tier: string;
  billing_type: string;
  price: number;
  picks_per_week: number;
  picks_remaining: number;
  status: string;
  started_at: string;
  next_refresh: string;
  paused_at: string | null;
  resumes_at: string | null;
  pending_plan_change?: PendingPlanChange | null;
  payment_status?: string;
}

export interface CreatorFund {
  id: string;
  total_balance: number;
  monthly_addition: number;
  updated_at: string;
}

export interface CreatorEarning {
  id: string;
  user_id: string;
  username: string;
  pick_id: string;
  unlocks_count: number;
  earnings: number;
  transaction_id: string;
  created_at: string;
}

export interface Transaction {
  id: string;
  user_id: string;
  transaction_id: string;
  amount: number;
  source: string;
  status: string;
  created_at: string;
}

export interface StateEligibility {
  id: string;
  state_name: string;
  state_code: string;
  platform: boolean;
  new_users: boolean;
  subscriptions: boolean;
  picks: boolean;
  creator_payouts: boolean;
  game_lines: boolean;
  submitted_picks: boolean;
  creator_fund_accrual: boolean;
  withdrawals: boolean;
}

export interface StateAuditLog {
  id: string;
  state_name: string;
  field_changed: string;
  previous_status: string;
  new_status: string;
  admin_user: string;
  reason: string;
  created_at: string;
}

export interface PickCopyFlag {
  id: string;
  original_pick_id: string;
  flagged_pick_id: string;
  original_user: string;
  flagged_user: string;
  original_time: string;
  flagged_time: string;
  time_diff_minutes: number;
  match_detail: string;
  review_status: string;
  admin_notes: string;
  created_at: string;
}

export interface ShareAnalytics {
  id: string;
  pick_id: string;
  user_id: string;
  event_type: string;
  platform: string;
  share_url: string;
  created_at: string;
}

export interface PickRecord {
  wins: number;
  losses: number;
  pushes: number;
  total: number;
  winPercentage: number;
}

export interface LeaderboardEntry {
  username: string;
  wins: number;
  losses: number;
  pushes: number;
  total: number;
  winPercentage: number;
  units: number;
  volumeBonus: number;
  score: number;
  streak: number;
  streakType: string;
}

export interface Follow {
  id: string;
  follower_id: string;
  followee_id: string;
  created_at: string;
}

export interface PlayerProp {
  player_name: string;
  market: string;
  price: number;
  point?: number;
  selection?: string;
}

export interface PlayerStat {
  id: string;
  game_id: string | null;
  event_id: string;
  player_name: string;
  market: string;
  actual_value: number;
  did_score_td: boolean;
  created_at: string;
}

export interface ParlayLeg {
  id: string;
  parlay_id: string;
  user_id: string;
  game_id: string;
  event_id: string;
  sport_key: string;
  sport_name: string;
  away_team: string;
  home_team: string;
  market: string;
  selection: string;
  line: string;
  odds: string;
  result: string;
  game_date: string;
  game_time: string;
  created_at: string;
}

export interface Parlay {
  id: string;
  user_id: string;
  username: string;
  status: string;
  total_legs: number;
  calculated_odds: string;
  sport_keys: string[];
  season: number;
  week: number;
  submitted_at: string;
  share_url: string;
  locked: boolean;
}

export interface FeedItem extends Pick {
  item_type: 'pick' | 'parlay';
  total_legs?: number;
  calculated_odds?: string;
  legs?: ParlayLeg[];
}

export interface ParlayBasketLeg {
  event_id: string;
  game_id: string;
  sport_key: string;
  sport_name: string;
  away_team: string;
  home_team: string;
  market: string;
  selection: string;
  line: string;
  odds: string;
  game_date: string;
  game_time: string;
}

export interface CreatorSubscription {
  id: string;
  subscriber_id: string;
  creator_id: string;
  monthly_price: number;
  creator_payout: number;
  platform_fee: number;
  status: string;
  billing_cycle: string;
  current_period_start: string;
  current_period_end: string;
  canceled_at: string | null;
  cancel_scheduled_at?: string | null;
  stripe_subscription_id: string | null;
  payment_status: string;
  created_at: string;
}

export interface CreatorPayout {
  id: string;
  creator_id: string;
  subscription_id: string;
  subscriber_id: string;
  amount: number;
  status: string;
  period_start: string;
  period_end: string;
  stripe_subscription_id: string | null;
  created_at: string;
}

export interface PickCreditAccount {
  user_id: string;
  credits_remaining: number;
  auto_recharge_enabled: boolean;
  auto_recharge_bundle: string;
  stripe_customer_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface PickCreditPurchase {
  id: string;
  user_id: string;
  bundle_size: number;
  amount_paid: number;
  creator_fund_amount: number;
  stripe_payment_intent_id: string | null;
  status: string;
  created_at: string;
}

export interface CreditBundle {
  size: number;
  price: number;
  creatorFundContribution: number;
  label: string;
  perPick: string;
  popular?: boolean;
}

export interface CreatorProfile {
  id: string;
  user_id: string;
  display_name: string;
  sports_specialties: string[];
  instagram_url: string;
  x_url: string;
  creator_since: string;
  updated_at: string;
}

export interface CreatorShareLink {
  id: string;
  creator_id: string;
  slug: string;
  label: string;
  is_active: boolean;
  created_at: string;
}

export interface NotificationRow {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  link_path: string;
  is_read: boolean;
  created_at: string;
}

export interface NotificationPreferences {
  user_id: string;
  notify_unlocks: boolean;
  notify_subscribers: boolean;
  notify_renewals: boolean;
  notify_cancellations: boolean;
  notify_earnings: boolean;
  notify_weekly_summary: boolean;
  notify_milestones: boolean;
  notify_followed_picks: boolean;
  updated_at: string;
}

export interface PromoContent {
  id: string;
  key: string;
  title: string;
  body: string;
  image_url: string;
  cta_label: string;
  cta_path: string;
  is_active: boolean;
  updated_at: string;
}

export interface GrowthMetrics {
  users: { total_users: number; new_today: number; new_week: number; new_month: number };
  creators: { total_creators: number; new_creators_week: number; new_creators_month: number };
  purchases: { total_purchases: number; paying_users: number; revenue_bundles_30d: number; revenue_bundles_total: number };
  subscriptions: { total_subscriptions: number; subscribing_users: number; platform_revenue_subs: number; creator_revenue_subs: number };
  fees: { creator_share_total: number; platform_share_total: number; stripe_fees_total: number };
  fund: { fund_earned_total: number };
  links: { link_clicks: number; link_signups: number; link_purchases: number; link_subscriptions: number };
  activity: { unlocking_users: number; membership_rows: number };
  activation_rate: number;
  reg_to_purchase_rate: number;
}

export interface RefundReviewCase {
  review_id: string;
  username: string | null;
  user_email: string | null;
  bundle_size: number | null;
  purchase_date: string | null;
  payment_amount: number | null;
  refund_amount: number;
  credits_issued: number;
  credits_spent: number;
  credits_removed: number;
  refund_date: string;
  review_status: 'pending' | 'auto_resolved' | 'reviewed';
  review_reason: string;
  stripe_payment_intent: string | null;
  stripe_refund_id: string | null;
}


