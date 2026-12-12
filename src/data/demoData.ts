import {
  calculateBenefitCycle,
  formatCalendarDate,
  parseDateInput,
  type DateInput,
} from '../engine/cycleEngine';
import {
  CURRENT_SCHEMA_VERSION,
  makeBenefitRecordKey,
  type AppData,
  type Benefit,
  type BenefitRecord,
  type Card,
  type Voucher,
} from '../types/models';

function addDaysToIso(baseIso: string, deltaDays: number): string {
  const parsed = parseDateInput(baseIso);
  const shifted = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + deltaDays));
  return formatCalendarDate({
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  });
}

function getAnniversaryOffset(baseIso: string, daysUntilCycleEnd: number): string {
  // If cycle ends in `daysUntilCycleEnd` days, the next anniversary is `daysUntilCycleEnd + 1` days from today.
  const nextAnniversary = parseDateInput(addDaysToIso(baseIso, daysUntilCycleEnd + 1));
  return `${String(nextAnniversary.month).padStart(2, '0')}-${String(nextAnniversary.day).padStart(2, '0')}`;
}

/**
 * Generates strictly synthetic, fictional demo data relative to `today`
 * so users can preview all urgency levels, partial redemptions, and KPIs immediately.
 */
export function createDemoAppData(today: DateInput = new Date()): AppData {
  const parsed = parseDateInput(today);
  const todayIso = formatCalendarDate(parsed);
  const nowIso = `${todayIso}T12:00:00.000Z`;

  // Set card anniversaries relative to today so annual-cardmember benefits demonstrate urgency buckets cleanly.
  const travelAnniversary = getAnniversaryOffset(todayIso, 4); // 4 days left -> urgent
  const hotelAnniversary = getAnniversaryOffset(todayIso, 65); // 65 days left -> normal
  const diningAnniversary = getAnniversaryOffset(todayIso, 18); // 18 days left -> warning

  const cards: Card[] = [
    {
      id: 'demo-card-platinum',
      name: 'Sample Platinum Travel',
      issuer: 'Demo Bank',
      nickname: '尾号 0001',
      annualFee: 695,
      anniversaryDate: travelAnniversary,
      color: '#334155',
      archived: false,
      createdAt: nowIso,
    },
    {
      id: 'demo-card-sapphire',
      name: 'Sample Reserve Card',
      issuer: 'Example Chase',
      nickname: '尾号 0002',
      annualFee: 550,
      anniversaryDate: diningAnniversary,
      color: '#1d4ed8',
      archived: false,
      createdAt: nowIso,
    },
    {
      id: 'demo-card-hotel',
      name: 'Sample Grand Hotel',
      issuer: 'Demo Rewards',
      nickname: '尾号 0003',
      annualFee: 95,
      anniversaryDate: hotelAnniversary,
      color: '#0f766e',
      archived: false,
      createdAt: nowIso,
    },
  ];

  const benefits: Benefit[] = [
    {
      id: 'demo-ben-rideshare',
      cardId: 'demo-card-platinum',
      title: '月度网约车额度',
      category: '出行',
      amount: 15,
      currency: 'USD',
      frequency: 'monthly',
      notes: '每月自动到账，需绑定账户使用',
    },
    {
      id: 'demo-ben-streaming',
      cardId: 'demo-card-platinum',
      title: '月度流媒体报销',
      category: '娱乐',
      amount: 20,
      currency: 'USD',
      frequency: 'monthly',
      notes: '支持指定影音或新闻订阅',
    },
    {
      id: 'demo-ben-airline-fee',
      cardId: 'demo-card-platinum',
      title: '年度航司杂费报销',
      category: '旅行',
      amount: 200,
      currency: 'USD',
      frequency: 'annual-calendar',
      notes: '需先选定一家合作航司',
    },
    {
      id: 'demo-ben-hotel-credit',
      cardId: 'demo-card-platinum',
      title: '半年度精选酒店报销',
      category: '酒店',
      amount: 200,
      currency: 'USD',
      frequency: 'semi-annual',
    },
    {
      id: 'demo-ben-lounge-pass',
      cardId: 'demo-card-platinum',
      title: '持卡年会员贵宾厅额度',
      category: '旅行',
      amount: 100,
      currency: 'USD',
      frequency: 'annual-cardmember',
      notes: '按开卡周年重置',
    },
    {
      id: 'demo-ben-travel-credit',
      cardId: 'demo-card-sapphire',
      title: '年度广义旅行报销',
      category: '旅行',
      amount: 300,
      currency: 'USD',
      frequency: 'annual-cardmember',
      notes: '机票、酒店、停车费自动触发',
    },
    {
      id: 'demo-ben-dining-quarterly',
      cardId: 'demo-card-sapphire',
      title: '季度餐饮外卖补贴',
      category: '餐饮',
      amount: 50,
      currency: 'USD',
      frequency: 'quarterly',
    },
    {
      id: 'demo-ben-hotel-annual',
      cardId: 'demo-card-hotel',
      title: '持卡年房晚返现',
      category: '酒店',
      amount: 50,
      currency: 'USD',
      frequency: 'annual-cardmember',
    },
  ];

  const cardById = new Map(cards.map((c) => [c.id, c]));
  const benefitRecords: Record<string, BenefitRecord> = {};

  const putRecord = (
    benefitId: string,
    usedAmount: number,
    skipped: boolean,
    note?: string,
  ): void => {
    const benefit = benefits.find((b) => b.id === benefitId);
    if (!benefit) return;
    const card = cardById.get(benefit.cardId);
    if (!card) return;
    const cycle = calculateBenefitCycle(benefit, card.anniversaryDate, todayIso);
    const key = makeBenefitRecordKey(benefit.id, cycle.cycleKey);
    benefitRecords[key] = {
      benefitId: benefit.id,
      cycleKey: cycle.cycleKey,
      usedAmount,
      skipped,
      updatedAt: nowIso,
      note,
    };
  };

  // Partial redemption example ($120 of $200 used)
  putRecord('demo-ben-airline-fee', 120, false, '已报销行李托运与选座费');
  // Partial redemption example ($30 of $50 used)
  putRecord('demo-ben-dining-quarterly', 30, false, '周末聚餐已用 $30');
  // Completed benefit example
  putRecord('demo-ben-travel-credit', 300, false, '机票自动报销完成');
  // Skipped benefit example
  putRecord('demo-ben-streaming', 0, true, '本月暂不需要订阅');

  // Add a historical redemption earlier in the same calendar year so annual KPI looks realistic
  const earlierMonth = parsed.month > 1 ? parsed.month - 1 : 1;
  if (earlierMonth !== parsed.month) {
    const prevCycleKey = `${String(parsed.year).padStart(4, '0')}-${String(earlierMonth).padStart(2, '0')}`;
    const prevKey = makeBenefitRecordKey('demo-ben-rideshare', prevCycleKey);
    benefitRecords[prevKey] = {
      benefitId: 'demo-ben-rideshare',
      cycleKey: prevCycleKey,
      usedAmount: 15,
      skipped: false,
      updatedAt: `${parsed.year}-${String(earlierMonth).padStart(2, '0')}-15T10:00:00.000Z`,
    };
  }

  const vouchers: Voucher[] = [
    {
      id: 'demo-vch-airline',
      cardId: 'demo-card-platinum',
      title: '演示航司电子代金券',
      type: 'airline-credit',
      value: 100,
      currency: 'USD',
      expirationDate: addDaysToIso(todayIso, 3), // 3 days left -> urgent
      code: 'DEMO-AIR-001',
      note: '仅限官网购票抵扣',
      status: 'active',
    },
    {
      id: 'demo-vch-fnc',
      cardId: 'demo-card-hotel',
      title: '演示免费房券 (35k FNC)',
      type: 'fnc',
      value: 220,
      currency: 'USD',
      expirationDate: addDaysToIso(todayIso, 19), // 19 days left -> warning
      code: 'DEMO-FNC-2026',
      note: '需在到期前完成入住',
      status: 'active',
    },
    {
      id: 'demo-vch-gc',
      title: '演示品牌礼品卡',
      type: 'gift-card',
      value: 50,
      currency: 'USD',
      expirationDate: addDaysToIso(todayIso, 75), // 75 days left -> normal
      code: 'DEMO-GC-8888',
      status: 'active',
    },
  ];

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastModified: nowIso,
    cards,
    benefits,
    benefitRecords,
    vouchers,
  };
}
