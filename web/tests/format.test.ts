import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  debounce,
  directionsUrl,
  discountLabel,
  formatDistance,
  formatINR,
  formatTime,
  initials,
  openStateLabel,
  relativeTime,
  safeUrl,
  titleCase,
  whatsappUrl,
} from '../src/lib/format';

afterEach(() => {
  vi.useRealTimers();
});

describe('formatINR', () => {
  it('formats whole rupees without decimals', () => {
    expect(formatINR(1499)).toBe('₹1,499');
  });

  it('compacts only large values when asked', () => {
    const compact = formatINR(150000, { compact: true });
    expect(compact.startsWith('₹')).toBe(true);
    expect(compact).not.toContain(',');
    expect(formatINR(999, { compact: true })).toBe('₹999');
  });
});

describe('formatDistance', () => {
  it('uses metres below one kilometre and one decimal above', () => {
    expect(formatDistance(0.42)).toBe('420 m');
    expect(formatDistance(2.345)).toBe('2.3 km');
  });

  it('returns null when distance is unknown', () => {
    expect(formatDistance()).toBeNull();
  });
});

describe('formatTime', () => {
  it('converts 24-hour values to 12-hour labels', () => {
    expect(formatTime('10:00')).toBe('10:00 AM');
    expect(formatTime('00:30')).toBe('12:30 AM');
    expect(formatTime('13:05')).toBe('1:05 PM');
  });

  it('renders a dash for missing hours and passes through garbage', () => {
    expect(formatTime()).toBe('—');
    expect(formatTime('not-time')).toBe('not-time');
  });
});

describe('titleCase and initials', () => {
  it('splits on separators and capitalises each word', () => {
    expect(titleCase('coffee_shop-deluxe')).toBe('Coffee Shop Deluxe');
  });

  it('takes at most two initials', () => {
    expect(initials('Aarav Kumar Singh')).toBe('AK');
    expect(initials('')).toBe('');
  });
});

describe('labels', () => {
  it('maps open-state reasons with a safe fallback', () => {
    expect(openStateLabel('on_break')).toBe('On break');
    expect(openStateLabel('something_new')).toBe('Hours not listed');
  });

  it('formats each discount type', () => {
    expect(discountLabel('percentage', 20)).toBe('20% OFF');
    expect(discountLabel('fixed', 100)).toBe('₹100 OFF');
    expect(discountLabel('bogo', 0)).toBe('BUY 1 GET 1');
  });
});

describe('safeUrl', () => {
  it('accepts http(s) and site-relative URLs', () => {
    expect(safeUrl('https://example.com/shop')).toBe('https://example.com/shop');
    expect(safeUrl('/static/uploads/a.jpg')).toBe('/static/uploads/a.jpg');
  });

  it('rejects javascript, protocol-relative and malformed URLs', () => {
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('data:text/html,<script>')).toBeNull();
    expect(safeUrl('//evil.example.com')).toBeNull();
    expect(safeUrl('not a url')).toBeNull();
    expect(safeUrl(undefined)).toBeNull();
  });
});

describe('deep links', () => {
  it('builds a maps directions link from [lng, lat]', () => {
    expect(directionsUrl([77.41, 23.25], 'Cafe')).toContain('destination=Cafe%2C%2023.25%2C77.41');
    expect(directionsUrl()).toBe('#');
  });

  it('prefixes WhatsApp numbers with the 91 country code', () => {
    expect(whatsappUrl('9876543210', 'Hi there')).toBe('https://wa.me/919876543210?text=Hi%20there');
  });
});

describe('relativeTime', () => {
  it('describes recent and older timestamps', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-10T12:00:00Z'));
    const now = new Date('2026-01-10T12:00:00Z');
    expect(relativeTime(now)).toBe('just now');

    const twoHoursAgo = new Date(now.getTime() - 2 * 3600 * 1000);
    expect(relativeTime(twoHoursAgo)).toBe('2 hours ago');

    const threeDaysAgo = new Date(now.getTime() - 3 * 86_400 * 1000);
    expect(relativeTime(threeDaysAgo)).toBe('3 days ago');
  });
});

describe('debounce', () => {
  it('runs once with the latest arguments after the delay', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const debounced = debounce(fn, 100);
    debounced('first');
    debounced('second');

    vi.advanceTimersByTime(99);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('second');
  });
});
