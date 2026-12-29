import { describe, it, expect } from 'vitest';
import * as s from '../src/index.js';

describe('factory time', () => {
  it('round-trips an IST moment regardless of host timezone', () => {
    const at = s.fromFactory('2026-12-29', 940);
    expect(at.toISOString()).toBe('2026-12-29T10:10:00.000Z');
    expect(s.toFactory(at)).toEqual({ date: '2026-12-29', minute: 940 });
    expect(s.toFactory('2026-12-28T18:30:00Z')).toEqual({ date: '2026-12-29', minute: 0 });
  });
  it('handles months and leap years', () => {
    expect(s.monthDates('2028-02')).toHaveLength(29);
    expect(s.addMonths('2026-01', -1)).toBe('2025-12');
    expect(s.weekday('2026-12-29')).toBe(2);
    expect(s.isDate('2026-02-30')).toBe(false);
  });
  it('formats like the prototype', () => {
    expect(s.fmtTime(940)).toBe('03:40 PM'); expect(s.fmtTime(0)).toBe('12:00 AM');
    expect(s.fmtDur(125)).toBe('2h 05m'); expect(s.fmtDate('2026-12-09')).toBe('09 Dec 2026');
  });
});
describe('money', () => {
  it('rounds and groups the Indian way', () => {
    expect(s.r2(1.005)).toBe(1.01); expect(s.inr(5183475)).toBe('₹51,83,475.00'); expect(s.inr0(-1200.4)).toBe('−₹1,200');
  });
  it('writes amounts in words', () => {
    expect(s.inWords(5183475.5)).toBe('Rupees Fifty One Lakh Eighty Three Thousand Four Hundred Seventy Five and Fifty Paise Only');
    expect(s.inWords(0)).toBe('Rupees Zero Only');
  });
});
describe('permissions', () => {
  it('defines every module for every role', () => {
    const p = s.defaultPermissions();
    for (const r of s.ROLES) expect(Object.keys(p[r]).sort()).toEqual([...s.MODULE_KEYS].sort());
    expect(s.allows(p['Read-only User'], 'attendance', 'edit')).toBe(false);
  });
});
