import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, type AppData } from '../types/models';
import {
  buildVoucherWalletSnapshot,
  expireOverdueVouchers,
  resolveEffectiveVoucherStatus,
} from './voucherEngine';

function createVoucherFixture(): AppData {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastModified: '2026-06-15T10:00:00.000Z',
    cards: [
      {
        id: 'card-travel',
        name: 'Sample Travel Card',
        issuer: 'Demo Bank',
        nickname: '0001',
        annualFee: 550,
        anniversaryDate: '03-15',
        color: '#1d4ed8',
        archived: false,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'card-hotel',
        name: 'Sample Hotel Card',
        issuer: 'Demo Rewards',
        nickname: '0002',
        annualFee: 95,
        anniversaryDate: '08-20',
        color: '#0f766e',
        archived: true,
        createdAt: '2025-01-01T00:00:00.000Z',
      },
    ],
    benefits: [],
    benefitRecords: {},
    vouchers: [
      {
        id: 'vch-normal',
        title: 'Demo Gift Card',
        type: 'gift-card',
        value: 50,
        currency: 'USD',
        expirationDate: '2026-08-20', // +66 days
        code: 'DEMO-GC-01',
        status: 'active',
      },
      {
        id: 'vch-today',
        cardId: 'card-travel',
        title: 'Expiring Today Coupon',
        type: 'coupon',
        value: 25,
        currency: 'USD',
        expirationDate: '2026-06-15', // 0 days -> still active & urgent
        status: 'active',
      },
      {
        id: 'vch-warning',
        cardId: 'card-hotel',
        title: 'Sample 35k FNC',
        type: 'fnc',
        value: 220,
        currency: 'USD',
        expirationDate: '2026-07-05', // +20 days -> warning
        code: 'DEMO-FNC-35K',
        status: 'active',
      },
      {
        id: 'vch-overdue-active',
        cardId: 'card-travel',
        title: 'Overdue Airline Credit',
        type: 'airline-credit',
        value: 100,
        currency: 'USD',
        expirationDate: '2026-06-14', // -1 day -> auto-expired
        status: 'active',
      },
      {
        id: 'vch-used',
        title: 'Used Hotel FNC',
        type: 'fnc',
        value: 300,
        currency: 'USD',
        expirationDate: '2026-09-01',
        status: 'used',
      },
    ],
  };
}

describe('voucherEngine', () => {
  it('auto-marks overdue active vouchers as expired while keeping today-expiring vouchers active', () => {
    const todayStatus = resolveEffectiveVoucherStatus(
      { status: 'active', expirationDate: '2026-06-15' },
      '2026-06-15',
    );
    expect(todayStatus).toEqual({
      effectiveStatus: 'active',
      daysRemaining: 0,
      autoExpired: false,
    });

    const overdueStatus = resolveEffectiveVoucherStatus(
      { status: 'active', expirationDate: '2026-06-14' },
      '2026-06-15',
    );
    expect(overdueStatus).toEqual({
      effectiveStatus: 'expired',
      daysRemaining: -1,
      autoExpired: true,
    });

    const usedOverdueStatus = resolveEffectiveVoucherStatus(
      { status: 'used', expirationDate: '2026-01-01' },
      '2026-06-15',
    );
    expect(usedOverdueStatus.effectiveStatus).toBe('used');
    expect(usedOverdueStatus.autoExpired).toBe(false);
  });

  it('builds wallet snapshot sorted by daysRemaining ascending and moves auto-expired items to history', () => {
    const snapshot = buildVoucherWalletSnapshot(createVoucherFixture(), '2026-06-15', 'all');

    expect(snapshot.activeVouchers.map((item) => item.voucher.id)).toEqual([
      'vch-today',
      'vch-warning',
      'vch-normal',
    ]);
    expect(snapshot.activeVouchers[0]?.urgency).toBe('urgent');
    expect(snapshot.activeVouchers[1]?.urgency).toBe('warning');
    expect(snapshot.activeVouchers[2]?.urgency).toBe('normal');

    expect(snapshot.historyVouchers.map((item) => item.voucher.id)).toEqual([
      'vch-used',
      'vch-overdue-active',
    ]);
    const autoExpiredItem = snapshot.historyVouchers.find(
      (item) => item.voucher.id === 'vch-overdue-active',
    );
    expect(autoExpiredItem?.effectiveStatus).toBe('expired');
    expect(autoExpiredItem?.voucher.status).toBe('expired');
    expect(autoExpiredItem?.autoExpired).toBe(true);

    expect(snapshot.summary.activeCount).toBe(3);
    expect(snapshot.summary.urgentCount).toBe(1);
    expect(snapshot.summary.usedCount).toBe(1);
    expect(snapshot.summary.expiredCount).toBe(1);
    expect(snapshot.summary.activeTotalValue).toBe(295);
  });

  it('filters by voucher type while keeping portfolio summary counts intact', () => {
    const fncOnly = buildVoucherWalletSnapshot(createVoucherFixture(), '2026-06-15', 'fnc');

    expect(fncOnly.activeVouchers.map((item) => item.voucher.id)).toEqual(['vch-warning']);
    expect(fncOnly.historyVouchers.map((item) => item.voucher.id)).toEqual(['vch-used']);
    expect(fncOnly.summary.totalCount).toBe(5);
    expect(fncOnly.summary.countsByType.fnc).toBe(2);
    expect(fncOnly.summary.activeCountsByType.fnc).toBe(1);
  });

  it('transitions overdue active vouchers via expireOverdueVouchers', () => {
    const fixture = createVoucherFixture();
    const result = expireOverdueVouchers(fixture.vouchers, '2026-06-15');

    expect(result.expiredIds).toEqual(['vch-overdue-active']);
    expect(result.vouchers.find((v) => v.id === 'vch-overdue-active')?.status).toBe('expired');
    expect(result.vouchers.find((v) => v.id === 'vch-today')?.status).toBe('active');
    expect(result.vouchers.find((v) => v.id === 'vch-used')?.status).toBe('used');
  });
});
