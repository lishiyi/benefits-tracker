import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, makeBenefitRecordKey, type AppData } from '../types/models';
import {
  buildBackupFilename,
  serializeAppDataForBackup,
  summarizeAppData,
  validateAppDataBackup,
} from './backupValidator';
import type { MigrationRegistry } from './localStore';

function createValidSampleAppData(): AppData {
  const recKey = makeBenefitRecordKey('ben-1', '2026-12');
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastModified: '2026-12-12T08:00:00.000Z',
    cards: [
      {
        id: 'card-1',
        name: 'Sample Travel Card',
        issuer: 'Demo Bank',
        nickname: '0000',
        annualFee: 395,
        anniversaryDate: '03-15',
        color: '#1e293b',
        archived: false,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'card-2',
        name: 'Archived Demo Card',
        issuer: 'Demo Bank',
        nickname: '9999',
        annualFee: 95,
        anniversaryDate: '02-29',
        color: '#64748b',
        archived: true,
        createdAt: '2025-01-01T00:00:00.000Z',
      },
    ],
    benefits: [
      {
        id: 'ben-1',
        cardId: 'card-1',
        title: 'Monthly Dining Credit',
        category: 'dining',
        amount: 15,
        currency: 'USD',
        frequency: 'monthly',
      },
    ],
    benefitRecords: {
      [recKey]: {
        benefitId: 'ben-1',
        cycleKey: '2026-12',
        usedAmount: 10,
        skipped: false,
        updatedAt: '2026-12-10T10:00:00.000Z',
        note: 'Synthetic test note',
      },
    },
    vouchers: [
      {
        id: 'vch-1',
        cardId: 'card-1',
        title: 'Sample Free Night',
        type: 'fnc',
        value: 250,
        currency: 'USD',
        expirationDate: '2027-03-14',
        code: 'DEMO-CODE-001',
        status: 'active',
      },
      {
        id: 'vch-2',
        title: 'Used Demo Coupon',
        type: 'coupon',
        value: 20,
        currency: 'USD',
        expirationDate: '2026-11-01',
        status: 'used',
      },
    ],
  };
}

describe('backupValidator', () => {
  it('accepts valid AppData JSON and computes accurate summary metrics', () => {
    const sample = createValidSampleAppData();
    const json = serializeAppDataForBackup(sample);
    const result = validateAppDataBackup(json);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.migrated).toBe(false);
    expect(result.data).toEqual(sample);
    expect(result.summary).toEqual({
      schemaVersion: CURRENT_SCHEMA_VERSION,
      lastModified: '2026-12-12T08:00:00.000Z',
      cardCount: 2,
      activeCardCount: 1,
      archivedCardCount: 1,
      benefitCount: 1,
      benefitRecordCount: 1,
      voucherCount: 2,
      activeVoucherCount: 1,
    });
  });

  it('rejects empty input, syntax errors, and non-object roots', () => {
    expect(validateAppDataBackup('')).toMatchObject({ ok: false });
    expect(validateAppDataBackup('{broken json')).toMatchObject({ ok: false });
    expect(validateAppDataBackup('[]')).toMatchObject({ ok: false });
    expect(validateAppDataBackup('"hello"')).toMatchObject({ ok: false });
    expect(validateAppDataBackup('null')).toMatchObject({ ok: false });
  });

  it('rejects missing, invalid, or future schemaVersion', () => {
    const sample = createValidSampleAppData();

    const missingVersion = { ...sample, schemaVersion: undefined };
    expect(validateAppDataBackup(JSON.stringify(missingVersion)).ok).toBe(false);

    const futureVersion = { ...sample, schemaVersion: CURRENT_SCHEMA_VERSION + 1 };
    const res = validateAppDataBackup(JSON.stringify(futureVersion));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors[0]).toContain('高于当前应用支持的版本');
    }
  });

  it('supports schema migration when migrating older payloads to a higher targetVersion', () => {
    const v1 = createValidSampleAppData();
    const migrations: MigrationRegistry = {
      1: (raw) => ({
        ...raw,
        schemaVersion: 2,
      }),
    };

    const result = validateAppDataBackup(JSON.stringify(v1), {
      migrations,
      targetVersion: 2,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.migrated).toBe(true);
    }
  });

  it('rejects dirty cards, invalid anniversary dates, and duplicate IDs', () => {
    const badAnniversary = createValidSampleAppData();
    badAnniversary.cards[0]!.anniversaryDate = '02-30';
    const res1 = validateAppDataBackup(JSON.stringify(badAnniversary));
    expect(res1.ok).toBe(false);
    if (!res1.ok) {
      expect(res1.errors.some((e) => e.includes('anniversaryDate'))).toBe(true);
    }

    const negativeFee = createValidSampleAppData();
    negativeFee.cards[0]!.annualFee = -10;
    expect(validateAppDataBackup(JSON.stringify(negativeFee)).ok).toBe(false);

    const dupCards = createValidSampleAppData();
    dupCards.cards.push({ ...dupCards.cards[0]! });
    const res3 = validateAppDataBackup(JSON.stringify(dupCards));
    expect(res3.ok).toBe(false);
    if (!res3.ok) {
      expect(res3.errors.some((e) => e.includes('重复'))).toBe(true);
    }
  });

  it('rejects dangling benefit cardId references and invalid frequency values', () => {
    const dangling = createValidSampleAppData();
    dangling.benefits[0]!.cardId = 'non-existent-card';
    const res1 = validateAppDataBackup(JSON.stringify(dangling));
    expect(res1.ok).toBe(false);
    if (!res1.ok) {
      expect(res1.errors.some((e) => e.includes('未匹配到任何卡片'))).toBe(true);
    }

    const badFreq = createValidSampleAppData();
    (badFreq.benefits[0] as unknown as Record<string, unknown>).frequency = 'weekly';
    expect(validateAppDataBackup(JSON.stringify(badFreq)).ok).toBe(false);
  });

  it('rejects invalid benefitRecords and invalid voucher dates/types/statuses', () => {
    const badRecord = createValidSampleAppData();
    const key = makeBenefitRecordKey('ben-1', '2026-12');
    badRecord.benefitRecords[key]!.usedAmount = -5;
    expect(validateAppDataBackup(JSON.stringify(badRecord)).ok).toBe(false);

    const badVoucherDate = createValidSampleAppData();
    badVoucherDate.vouchers[0]!.expirationDate = '2026-02-30';
    const res2 = validateAppDataBackup(JSON.stringify(badVoucherDate));
    expect(res2.ok).toBe(false);
    if (!res2.ok) {
      expect(res2.errors.some((e) => e.includes('expirationDate'))).toBe(true);
    }

    const badVoucherType = createValidSampleAppData();
    (badVoucherType.vouchers[0] as unknown as Record<string, unknown>).type = 'mystery';
    expect(validateAppDataBackup(JSON.stringify(badVoucherType)).ok).toBe(false);

    const badVoucherStatus = createValidSampleAppData();
    (badVoucherStatus.vouchers[0] as unknown as Record<string, unknown>).status = 'deleted';
    expect(validateAppDataBackup(JSON.stringify(badVoucherStatus)).ok).toBe(false);
  });

  it('never leaks unexpected credential fields when serializing backups and builds dated filenames', () => {
    const dirtyWithSecret = {
      ...createValidSampleAppData(),
      token: 'ghp_FAKE_TOKEN_SHOULD_NOT_APPEAR',
      gistId: 'fake_gist_id',
    } as AppData;

    const exported = serializeAppDataForBackup(dirtyWithSecret);
    expect(exported).not.toContain('ghp_FAKE_TOKEN_SHOULD_NOT_APPEAR');
    expect(exported).not.toContain('fake_gist_id');

    expect(buildBackupFilename('2026-12-12')).toBe('cardperk-backup-2026-12-12.json');
    expect(summarizeAppData(dirtyWithSecret).cardCount).toBe(2);
  });

  it('validates and preserves optional personalValue (including 0) on benefits and vouchers while rejecting invalid values', () => {
    const withValuations = createValidSampleAppData();
    withValuations.benefits[0]!.personalValue = 0;
    withValuations.vouchers[0]!.personalValue = 180.5;

    const exported = serializeAppDataForBackup(withValuations);
    const result = validateAppDataBackup(exported);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.benefits[0]?.personalValue).toBe(0);
      expect(result.data.vouchers[0]?.personalValue).toBe(180.5);
    }

    const negBenefitPv = createValidSampleAppData();
    negBenefitPv.benefits[0]!.personalValue = -5;
    expect(validateAppDataBackup(JSON.stringify(negBenefitPv)).ok).toBe(false);

    const badBenefitPvType = createValidSampleAppData();
    (badBenefitPvType.benefits[0] as unknown as Record<string, unknown>).personalValue = '30';
    expect(validateAppDataBackup(JSON.stringify(badBenefitPvType)).ok).toBe(false);

    const negVoucherPv = createValidSampleAppData();
    negVoucherPv.vouchers[0]!.personalValue = -1;
    expect(validateAppDataBackup(JSON.stringify(negVoucherPv)).ok).toBe(false);
  });

  it('validates and preserves optional pending credit fields (status, spentDate, entries) while rejecting invalid values', () => {
    const withPending = createValidSampleAppData();
    const recKey = makeBenefitRecordKey('ben-1', '2026-12');
    withPending.benefitRecords[recKey] = {
      benefitId: 'ben-1',
      cycleKey: '2026-12',
      usedAmount: 15,
      status: 'pending',
      spentDate: '2026-12-01',
      entries: [
        {
          amount: 5,
          status: 'posted',
          spentDate: '2026-12-01',
          updatedAt: '2026-12-03T10:00:00.000Z',
        },
        {
          amount: 10,
          status: 'pending',
          spentDate: '2026-12-02',
          updatedAt: '2026-12-02T10:00:00.000Z',
          note: 'Pending restaurant charge',
        },
      ],
      skipped: false,
      updatedAt: '2026-12-03T10:00:00.000Z',
      note: 'Pending restaurant charge',
    };

    const exported = serializeAppDataForBackup(withPending);
    const validated = validateAppDataBackup(exported);
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.data.benefitRecords[recKey]).toEqual(withPending.benefitRecords[recKey]);
    }

    // Invalid record status
    const badStatus = createValidSampleAppData();
    (badStatus.benefitRecords[recKey] as unknown as Record<string, unknown>).status = 'cleared';
    expect(validateAppDataBackup(JSON.stringify(badStatus)).ok).toBe(false);

    // Invalid record spentDate
    const badSpentDate = createValidSampleAppData();
    badSpentDate.benefitRecords[recKey]!.spentDate = '2026-02-30';
    expect(validateAppDataBackup(JSON.stringify(badSpentDate)).ok).toBe(false);

    // Invalid entry amount
    const badEntryAmount = createValidSampleAppData();
    badEntryAmount.benefitRecords[recKey]!.entries = [{ amount: -10, status: 'pending' }];
    expect(validateAppDataBackup(JSON.stringify(badEntryAmount)).ok).toBe(false);

    // Invalid entry status
    const badEntryStatus = createValidSampleAppData();
    badEntryStatus.benefitRecords[recKey]!.entries = [
      { amount: 10, status: 'unknown' as unknown as 'pending' },
    ];
    expect(validateAppDataBackup(JSON.stringify(badEntryStatus)).ok).toBe(false);

    // Invalid entry spentDate
    const badEntryDate = createValidSampleAppData();
    badEntryDate.benefitRecords[recKey]!.entries = [
      { amount: 10, status: 'pending', spentDate: 'not-a-date' },
    ];
    expect(validateAppDataBackup(JSON.stringify(badEntryDate)).ok).toBe(false);
  });

  it('validates and preserves optional renewalReviews on cards while rejecting malformed reviews', () => {
    const withReviews = createValidSampleAppData();
    withReviews.cards[0]!.renewalReviews = [
      {
        id: 'rev-2026',
        cycleYear: 2026,
        anniversaryDate: '2026-03-15',
        annualFee: 695,
        decision: 'keep',
        decidedAt: '2026-03-10T09:00:00.000Z',
        retentionOffer: {
          summary: 'Spend $3,000 in 3 months for 30k pts',
          bonusValue: 300,
          minSpend: 3000,
          deadline: '2026-06-10',
        },
        note: 'Accepted retention offer',
      },
    ];

    const exported = serializeAppDataForBackup(withReviews);
    const validated = validateAppDataBackup(exported);
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.data.cards[0]?.renewalReviews).toEqual(withReviews.cards[0]?.renewalReviews);
    }

    // Invalid decision
    const badDecision = createValidSampleAppData();
    badDecision.cards[0]!.renewalReviews = [
      {
        id: 'rev-bad',
        cycleYear: 2026,
        anniversaryDate: '2026-03-15',
        annualFee: 695,
        decision: 'upgrade' as unknown as 'keep',
      },
    ];
    expect(validateAppDataBackup(JSON.stringify(badDecision)).ok).toBe(false);

    // Invalid retentionOffer deadline
    const badDeadline = createValidSampleAppData();
    badDeadline.cards[0]!.renewalReviews = [
      {
        id: 'rev-bad-deadline',
        cycleYear: 2026,
        anniversaryDate: '2026-03-15',
        annualFee: 695,
        decision: 'keep',
        retentionOffer: {
          summary: 'Offer',
          deadline: '2026-02-30',
        },
      },
    ];
    expect(validateAppDataBackup(JSON.stringify(badDeadline)).ok).toBe(false);
  });

  it('validates and round-trips optional Benefit preset-sync metadata while rejecting malformed entries', () => {
    const sample = createValidSampleAppData();
    sample.benefits[0] = {
      ...sample.benefits[0]!,
      notes: 'My personal dining note',
      presetBenefitId: 'sample-dining-1',
      presetNotes: 'Template enrollment required',
      isCustom: true,
      userEditedFields: ['amount', 'notes'],
      presetSyncedSnapshot: {
        title: 'Monthly Dining Credit',
        category: 'dining',
        amount: 10,
        currency: 'USD',
        frequency: 'monthly',
        notes: 'Template enrollment required',
      },
    };

    const exported = serializeAppDataForBackup(sample);
    const validated = validateAppDataBackup(exported);
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.data.benefits[0]).toEqual(sample.benefits[0]);
    }

    // Reject unknown field name in userEditedFields
    const badEditedField = createValidSampleAppData();
    (badEditedField.benefits[0] as unknown as Record<string, unknown>).userEditedFields = [
      'unknownField',
    ];
    expect(validateAppDataBackup(JSON.stringify(badEditedField)).ok).toBe(false);

    // Reject invalid snapshot frequency
    const badSnapshotFreq = createValidSampleAppData();
    (badSnapshotFreq.benefits[0] as unknown as Record<string, unknown>).presetSyncedSnapshot = {
      title: 'Credit',
      category: 'dining',
      amount: 10,
      currency: 'USD',
      frequency: 'weekly',
    };
    expect(validateAppDataBackup(JSON.stringify(badSnapshotFreq)).ok).toBe(false);

    // Accept recovered card with empty anniversaryDate and legacy missing nickname/archived
    const legacyCardBackup = createValidSampleAppData();
    const rawCard = legacyCardBackup.cards[0] as unknown as Record<string, unknown>;
    delete rawCard.nickname;
    delete rawCard.archived;
    rawCard.anniversaryDate = '';
    const legacyResult = validateAppDataBackup(JSON.stringify(legacyCardBackup));
    expect(legacyResult.ok).toBe(true);
    if (legacyResult.ok) {
      expect(legacyResult.data.cards[0]?.nickname).toBe('');
      expect(legacyResult.data.cards[0]?.archived).toBe(false);
      expect(legacyResult.data.cards[0]?.anniversaryDate).toBe('');
    }
  });

  it('rejects non-ISO timestamps and throws a readable error during serializeAppDataForBackup self-check', () => {
    for (const badTimestamp of ['invalid-date', '2026/12/01', '2026-02-30T00:00:00.000Z']) {
      const badLastModified = {
        ...createValidSampleAppData(),
        lastModified: badTimestamp,
      };
      const validation = validateAppDataBackup(JSON.stringify(badLastModified));
      expect(validation.ok).toBe(false);
      if (!validation.ok) {
        expect(validation.errors.some((e) => e.includes('lastModified'))).toBe(true);
      }
      expect(() => serializeAppDataForBackup(badLastModified)).toThrow(/自检未通过/);
    }

    const danglingBenefit = createValidSampleAppData();
    danglingBenefit.benefits[0]!.cardId = 'missing-card-id';
    expect(() => serializeAppDataForBackup(danglingBenefit)).toThrow(/自检未通过/);
  });
});
