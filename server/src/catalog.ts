/** Stable, reviewed comparison identities. Changing a specification requires a new id. */
export interface CatalogEntry {
  id: string;
  name: string;
  kind: 'product' | 'service';
  category: string;
  brand: string;
  quantity: number;
  unit: string;
  variant: string;
  label: string;
  aliases: string[];
}

export const CATALOG: readonly CatalogEntry[] = [
  { id: 'aashirvaad-atta-1kg', name: 'Atta', kind: 'product', category: 'grocery', brand: 'Aashirvaad', quantity: 1, unit: 'kg', variant: 'Whole wheat', label: 'Aashirvaad whole wheat atta · 1 kg', aliases: ['Aashirvaad Atta 1kg'] },
  { id: 'aashirvaad-atta-5kg', name: 'Atta', kind: 'product', category: 'grocery', brand: 'Aashirvaad', quantity: 5, unit: 'kg', variant: 'Whole wheat', label: 'Aashirvaad whole wheat atta · 5 kg', aliases: ['Aashirvaad Atta 5kg'] },
  { id: 'fortune-atta-5kg', name: 'Atta', kind: 'product', category: 'grocery', brand: 'Fortune', quantity: 5, unit: 'kg', variant: 'Whole wheat', label: 'Fortune whole wheat atta · 5 kg', aliases: ['Fortune Atta 5kg'] },
  { id: 'tata-salt-1kg', name: 'Salt', kind: 'product', category: 'grocery', brand: 'Tata', quantity: 1, unit: 'kg', variant: 'Iodised', label: 'Tata iodised salt · 1 kg', aliases: ['Tata Salt 1kg'] },
  { id: 'amul-taaza-500ml', name: 'Milk', kind: 'product', category: 'grocery', brand: 'Amul', quantity: 500, unit: 'ml', variant: 'Taaza toned milk', label: 'Amul Taaza toned milk · 500 ml', aliases: ['Amul Taaza 500ml', 'Amul Milk 500ml'] },
  { id: 'amul-taaza-1l', name: 'Milk', kind: 'product', category: 'grocery', brand: 'Amul', quantity: 1, unit: 'litre', variant: 'Taaza toned milk', label: 'Amul Taaza toned milk · 1 litre', aliases: ['Amul Taaza 1L', 'Amul Milk 1L'] },
  { id: 'mens-basic-haircut', name: 'Haircut', kind: 'service', category: 'salons', brand: '', quantity: 1, unit: 'session', variant: 'Men; basic cut only; no wash or styling', label: 'Men’s basic haircut · cut only', aliases: ['Haircut (Men)'] },
  { id: 'beard-trim', name: 'Beard trim', kind: 'service', category: 'salons', brand: '', quantity: 1, unit: 'session', variant: 'Trim only; no shave', label: 'Beard trim · trim only', aliases: ['Beard Trim', 'Beard Trim & Shape'] },
  { id: 'cappuccino-200ml', name: 'Cappuccino', kind: 'product', category: 'restaurants', brand: '', quantity: 200, unit: 'ml', variant: 'Hot; regular dairy milk; no extras', label: 'Cappuccino · 200 ml · regular milk', aliases: ['Cappuccino'] },
  { id: 'cappuccino-300ml', name: 'Cappuccino', kind: 'product', category: 'restaurants', brand: '', quantity: 300, unit: 'ml', variant: 'Hot; regular dairy milk; no extras', label: 'Cappuccino · 300 ml · regular milk', aliases: ['Cappuccino (Large)'] },
  { id: 'paneer-tikka-sandwich', name: 'Paneer Tikka Sandwich', kind: 'product', category: 'restaurants', brand: '', quantity: 1, unit: 'serving', variant: 'Grilled paneer tikka sandwich; single serving', label: 'Paneer tikka sandwich · single', aliases: ['Paneer Tikka Sandwich'] },
  { id: 'chocolate-brownie-ice-cream', name: 'Chocolate Brownie', kind: 'product', category: 'restaurants', brand: '', quantity: 1, unit: 'serving', variant: 'Warm chocolate brownie with vanilla ice cream', label: 'Chocolate brownie with ice cream · single', aliases: ['Chocolate Brownie with Ice Cream'] },
  { id: 'masala-dosa', name: 'Masala Dosa', kind: 'product', category: 'restaurants', brand: '', quantity: 1, unit: 'plate', variant: 'Crisp dosa with spiced potato filling, sambar and chutney', label: 'Masala dosa · 1 plate', aliases: ['Masala Dosa'] },
  { id: 'poha-jalebi', name: 'Poha Jalebi', kind: 'product', category: 'restaurants', brand: '', quantity: 1, unit: 'plate', variant: 'Bhopali poha served with crisp jalebi', label: 'Poha jalebi · 1 plate', aliases: ['Poha Jalebi'] },
  { id: 'cold-coffee-300ml', name: 'Cold Coffee', kind: 'product', category: 'restaurants', brand: '', quantity: 300, unit: 'ml', variant: 'Chilled blended coffee; 300 ml glass', label: 'Cold coffee · 300 ml', aliases: ['Cold Coffee'] },
  { id: 'fortune-sunflower-oil-1l', name: 'Sunflower Oil', kind: 'product', category: 'grocery', brand: 'Fortune', quantity: 1, unit: 'litre', variant: 'Refined sunflower cooking oil', label: 'Fortune sunflower oil · 1 litre', aliases: ['Fortune Sunflower Oil 1L'] },
  { id: 'basmati-rice-1kg', name: 'Basmati Rice', kind: 'product', category: 'grocery', brand: '', quantity: 1, unit: 'kg', variant: 'Long-grain basmati rice (loose)', label: 'Basmati rice (loose) · 1 kg', aliases: ['Basmati Rice (Loose)'] },
  { id: 'toor-dal-1kg', name: 'Toor Dal', kind: 'product', category: 'grocery', brand: '', quantity: 1, unit: 'kg', variant: 'Split pigeon peas (toor dal)', label: 'Toor dal · 1 kg', aliases: ['Toor Dal'] },
  { id: 'gym-month-equipment', name: 'Monthly Membership', kind: 'service', category: 'gyms', brand: '', quantity: 1, unit: 'month', variant: 'Equipment access only; no trainer, classes or joining fee', label: 'Gym membership · 1 month · equipment only', aliases: ['Monthly Membership'] },
  { id: 'gym-quarter-equipment', name: 'Quarterly Membership', kind: 'service', category: 'gyms', brand: '', quantity: 3, unit: 'months', variant: '3-month equipment access only; no trainer or classes', label: 'Gym membership · 3 months · equipment only', aliases: ['Quarterly Membership'] },
  { id: 'mobile-screen-replacement', name: 'Mobile Screen Replacement', kind: 'service', category: 'electronics', brand: '', quantity: 1, unit: 'device', variant: 'Standard smartphone display glass/panel replacement', label: 'Mobile screen replacement · standard', aliases: ['Mobile Screen Replacement'] },
  { id: 'ac-service-split', name: 'AC Service (Split)', kind: 'service', category: 'home-services', brand: '', quantity: 1, unit: 'unit', variant: 'Standard split AC wet/dry preventive service', label: 'Split AC service · 1 unit', aliases: ['AC Service (Split)'] },
  { id: 'blood-test-cbc', name: 'Complete Blood Count (CBC)', kind: 'service', category: 'healthcare', brand: '', quantity: 1, unit: 'test', variant: 'Standard CBC blood panel (no fasting required)', label: 'Complete blood count (CBC) · per test', aliases: ['Complete Blood Count (CBC)'] },
];

export function findCatalog(id: string) {
  return CATALOG.find((entry) => entry.id === id);
}

/**
 * Folds case, splits digit/letter runs ("5kg" → "5 kg") and drops punctuation,
 * so a shopper typing "Tata Salt 1kg" matches the reviewed "1 kg" specification.
 */
function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function searchCatalog(query = '', category?: string) {
  const words = normalize(query).split(' ').filter(Boolean);
  return CATALOG.filter((entry) => (!category || entry.category === category) &&
    words.every((word) =>
      normalize([entry.label, entry.name, entry.brand, entry.variant, `${entry.quantity} ${entry.unit}`, ...entry.aliases].join(' ')).includes(word),
    ));
}

/** Only explicit aliases in the controlled demo dataset may be linked automatically. */
export function demoCatalogId(name: string, category: string) {
  return CATALOG.find((entry) => entry.category === category && entry.aliases.includes(name))?.id;
}
