export interface PackingContext { kind: string; days: number; activities: string[]; transport: string | null; accommodation: string | null; needs: string[] }
export interface PackingItem { category: string; label: string }
/** Rule-based packing list. Destination weather is not fetched live, so weather items are generic for the destination type. */
export function generatePackingList(c: PackingContext): PackingItem[] {
  const out: PackingItem[] = []
  const add = (category: string, ...labels: string[]) => labels.forEach((label) => out.push({ category, label }))
  const has = (re: RegExp) => c.activities.some((a) => re.test(a))
  add('Essentials', 'Government photo ID', 'Phone charger', 'Power bank', 'Cash for small spends', 'Personal medicines')
  add('Clothing', `${Math.max(c.days, 2)} sets of comfortable clothes`, 'Nightwear', 'Comfortable walking footwear')
  add('Toiletries', 'Toothbrush and toiletries', 'Towel', 'Sunscreen')
  if (c.kind === 'hill' || c.kind === 'nature') add('Clothing', 'Warm jacket or hoodie', 'Light rain jacket', 'Socks for cold evenings')
  if (c.kind === 'hill') add('Health', 'Motion-sickness tablets for the ghat road')
  if (c.kind === 'beach') add('Clothing', 'Swimwear', 'Flip-flops', 'Hat and sunglasses')
  if (c.kind === 'adventure' || has(/trek/i)) add('Activities', 'Trekking shoes with grip', 'Small daypack', 'Refillable water bottle')
  if (has(/swim|pool|water/i)) add('Activities', 'Swimming gear', 'Quick-dry towel')
  if (has(/bonfire|campfire|bbq/i)) add('Activities', 'Clothes you do not mind smelling of smoke', 'Mosquito repellent')
  if (has(/music/i)) add('Activities', 'Bluetooth speaker (one for the group)')
  if (has(/game/i)) add('Activities', 'Cards or board games')
  if (has(/photo/i)) add('Activities', 'Camera, spare battery, memory card')
  if (c.transport && /road|traveller|bus|car|van/i.test(c.transport)) add('Travel', 'Neck pillow', 'Light blanket for the overnight drive', 'Snacks and water for the road')
  if (c.accommodation && /dorm/i.test(c.accommodation)) add('Travel', 'Small lock for your bag', 'Ear plugs')
  if (c.days >= 3) add('Travel', 'Laundry bag')
  for (const n of c.needs) add('Your requirements', n)
  return out
}
