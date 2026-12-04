// Maps server eligibility error codes to user-facing messages.
// The exact codes are raised by database functions and triggers (Phase 5).
export const UNAVAILABLE_MESSAGE = 'LockMart is currently unavailable in your state.';

export function eligibilityErrorMessage(raw: string | null | undefined): string {
  const msg = raw || '';
  if (msg.includes('PLATFORM_UNAVAILABLE')) {
    return 'LockMart is temporarily unavailable. Please try again later.';
  }
  if (msg.includes('ACCOUNT_RESTRICTED')) {
    return 'Your account is currently restricted. Contact support if you believe this is a mistake.';
  }
  if (msg.includes('AGE_RESTRICTED')) {
    return 'You must be at least 18 years old to use LockMart.';
  }
  if (
    msg.includes('STATE_UNAVAILABLE') ||
    msg.includes('STATE_UNKNOWN') ||
    msg.includes('STATE_UNVERIFIED') ||
    msg.includes('STATE_UNCERTAIN')
  ) {
    return UNAVAILABLE_MESSAGE;
  }
  if (msg.includes('CREATOR_INELIGIBLE')) {
    return 'This creator cannot accept new subscriptions right now.';
  }
  if (msg.includes('INSUFFICIENT_CREDITS')) {
    return 'You need a pick credit to unlock this pick.';
  }
  if (msg.includes('ALREADY_UNLOCKED')) {
    return 'You already unlocked this pick.';
  }
  return '';
}

// The 50 US states plus DC, keyed by 2-letter code.
export const US_STATES: Array<{ code: string; name: string }> = [
  { code: 'AL', name: 'Alabama' },
  { code: 'AK', name: 'Alaska' },
  { code: 'AZ', name: 'Arizona' },
  { code: 'AR', name: 'Arkansas' },
  { code: 'CA', name: 'California' },
  { code: 'CO', name: 'Colorado' },
  { code: 'CT', name: 'Connecticut' },
  { code: 'DE', name: 'Delaware' },
  { code: 'DC', name: 'District of Columbia' },
  { code: 'FL', name: 'Florida' },
  { code: 'GA', name: 'Georgia' },
  { code: 'HI', name: 'Hawaii' },
  { code: 'ID', name: 'Idaho' },
  { code: 'IL', name: 'Illinois' },
  { code: 'IN', name: 'Indiana' },
  { code: 'IA', name: 'Iowa' },
  { code: 'KS', name: 'Kansas' },
  { code: 'KY', name: 'Kentucky' },
  { code: 'LA', name: 'Louisiana' },
  { code: 'ME', name: 'Maine' },
  { code: 'MD', name: 'Maryland' },
  { code: 'MA', name: 'Massachusetts' },
  { code: 'MI', name: 'Michigan' },
  { code: 'MN', name: 'Minnesota' },
  { code: 'MS', name: 'Mississippi' },
  { code: 'MO', name: 'Missouri' },
  { code: 'MT', name: 'Montana' },
  { code: 'NE', name: 'Nebraska' },
  { code: 'NV', name: 'Nevada' },
  { code: 'NH', name: 'New Hampshire' },
  { code: 'NJ', name: 'New Jersey' },
  { code: 'NM', name: 'New Mexico' },
  { code: 'NY', name: 'New York' },
  { code: 'NC', name: 'North Carolina' },
  { code: 'ND', name: 'North Dakota' },
  { code: 'OH', name: 'Ohio' },
  { code: 'OK', name: 'Oklahoma' },
  { code: 'OR', name: 'Oregon' },
  { code: 'PA', name: 'Pennsylvania' },
  { code: 'RI', name: 'Rhode Island' },
  { code: 'SC', name: 'South Carolina' },
  { code: 'SD', name: 'South Dakota' },
  { code: 'TN', name: 'Tennessee' },
  { code: 'TX', name: 'Texas' },
  { code: 'UT', name: 'Utah' },
  { code: 'VT', name: 'Vermont' },
  { code: 'VA', name: 'Virginia' },
  { code: 'WA', name: 'Washington' },
  { code: 'WV', name: 'West Virginia' },
  { code: 'WI', name: 'Wisconsin' },
  { code: 'WY', name: 'Wyoming' },
];
