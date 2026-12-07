import { describe, expect, it } from 'vitest';
import { serializeShopCard } from '../src/services/shop.serializer';

describe('serializeShopCard', () => {
  it('tolerates a single pricing item, as produced by the comparison aggregation', () => {
    // $unwind turns pricing.items into one subdocument; a plain `.filter` on it
    // used to throw a TypeError and turn the whole compare request into a 500.
    const card = serializeShopCard({
      _id: '000000000000000000000001',
      slug: 'demo-grocery',
      basicInfo: { name: 'Demo Grocery', category: 'grocery' },
      location: { coordinates: [77.4126, 23.2599], city: 'Bhopal' },
      pricing: { currency: 'INR', items: { name: 'Aashirvaad Atta 5kg', price: 265, isAvailable: true } },
    });

    expect(card.priceRange).toEqual({ min: 265, max: 265 });
    expect(card.itemCount).toBe(1);
  });

  it('prefers the stored price range when present', () => {
    const card = serializeShopCard({
      priceRange: { min: 10, max: 20 },
      pricing: { currency: 'INR', items: [] },
    });

    expect(card.priceRange).toEqual({ min: 10, max: 20 });
    expect(card.itemCount).toBe(0);
  });

  it('computes the range from available items only', () => {
    const card = serializeShopCard({
      pricing: {
        currency: 'INR',
        items: [
          { price: 10, isAvailable: false },
          { price: 30 },
        ],
      },
    });

    expect(card.priceRange).toEqual({ min: 30, max: 30 });
  });

  it('falls back to a zero range when nothing is available', () => {
    const card = serializeShopCard({ pricing: { currency: 'INR', items: [{ price: 10, isAvailable: false }] } });
    expect(card.priceRange).toEqual({ min: 0, max: 0 });
  });
});
