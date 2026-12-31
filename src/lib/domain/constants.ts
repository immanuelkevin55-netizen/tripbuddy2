export const STAGES = [
  { key: 'create', label: 'Create', href: '' },
  { key: 'invite', label: 'Invite & RSVP', href: '/members' },
  { key: 'preferences', label: 'Preferences', href: '/preferences' },
  { key: 'decide', label: 'Dates & place', href: '/decide' },
  { key: 'budget', label: 'Budget', href: '/budget' },
  { key: 'plan', label: 'Itinerary', href: '/itinerary' },
  { key: 'bookings', label: 'Bookings', href: '/bookings' },
  { key: 'ready', label: 'Get ready', href: '/ready' },
  { key: 'live', label: 'Live trip', href: '/live' },
  { key: 'settle', label: 'Settle up', href: '/expenses' },
  { key: 'memories', label: 'Memories', href: '/memories' },
  { key: 'closed', label: 'Closed', href: '/report' },
] as const
export type StageKey = (typeof STAGES)[number]['key']
export const stageIndex = (k: string) => STAGES.findIndex((s) => s.key === k)

export const TRIP_TYPES: Record<string, string> = {
  friends: 'Friends getaway', family: 'Family vacation', corporate: 'Corporate outing', adventure: 'Adventure trip',
  road: 'Road trip', beach: 'Beach vacation', hill: 'Hill station', international: 'International trip',
  pilgrimage: 'Pilgrimage', custom: 'Custom trip',
}
export const MEMBER_STATUS: Record<string, { label: string; tone: string }> = {
  invited: { label: 'Invited', tone: 'muted' }, viewed: { label: 'Viewed invitation', tone: 'muted' },
  interested: { label: 'Interested', tone: 'info' }, tentative: { label: 'Tentative', tone: 'warn' },
  confirmed: { label: 'Confirmed', tone: 'good' }, declined: { label: 'Declined', tone: 'bad' },
  withdrawn: { label: 'Withdrawn', tone: 'bad' },
}
export const PREF_OPTIONS = {
  travel: ['Hill station', 'Beach', 'Nature', 'Adventure', 'Sightseeing', 'Relaxation', 'Nightlife', 'Road trip', 'Cultural experiences', 'Shopping', 'Food exploration'],
  accommodation: ['Private villa', 'Resort', 'Hotel', 'Dormitory', 'Homestay', 'Shared rooms', 'Individual rooms', 'Pool', 'Bonfire', 'Outdoor gathering area'],
  activity: ['Trekking', 'Swimming', 'Water sports', 'BBQ', 'Campfire', 'Music', 'Games', 'Local sightseeing', 'Photography', 'Night activities'],
  food: ['Vegetarian', 'Non-vegetarian', 'Vegan', 'Jain', 'Other dietary requirements'],
} as const
export type PrefCategory = keyof typeof PREF_OPTIONS
export const PREF_LABELS: Record<PrefCategory, string> = { travel: 'Travel style', accommodation: 'Stay', activity: 'Activities', food: 'Food' }

export const BUDGET_CATEGORIES = ['Transport', 'Fuel', 'Tolls', 'Accommodation', 'Food', 'Activities', 'Tickets', 'Local transportation', 'Bonfire', 'BBQ', 'Shopping', 'Miscellaneous', 'Emergency contingency']
export const BOOKING_STATUS: Record<string, string> = {
  researching: 'Researching', quote_received: 'Quote received', awaiting_approval: 'Awaiting approval',
  approved: 'Approved', booked: 'Booked', cancelled: 'Cancelled',
}
export const BOOKING_TYPES: Record<string, string> = { accommodation: 'Accommodation', vehicle: 'Vehicle', activity: 'Activity', ticket: 'Tickets', restaurant: 'Restaurant', other: 'Other' }
export const AMOUNT_STAGES = ['estimated', 'quoted', 'approved', 'booked', 'paid'] as const
export const SPLIT_LABELS: Record<string, string> = { equal: 'Equal — everyone confirmed', selected: 'Equal — selected members', custom: 'Custom amounts', percentage: 'Percentages', personal: 'Personal' }
export const VOTE_LABELS: Record<string, string> = { available: 'Available', flexible: 'Flexible', prefer_other: 'Prefer another date', unavailable: 'Not available' }
export const THEMES: Record<string, string> = { neutral: 'Trip Buddy neutral', hill: 'Hill station', beach: 'Beach', adventure: 'Adventure', city: 'City getaway' }
