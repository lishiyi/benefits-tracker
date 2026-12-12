import type { BenefitFrequency } from '../types/models';

export type PresetCategory = 'travel' | 'hotel' | 'dining' | 'airline';

export interface BenefitPreset {
  id: string;
  title: string;
  category: string;
  amount: number;
  currency: string;
  frequency: BenefitFrequency;
  notes?: string;
}

export interface CardPreset {
  id: string;
  name: string;
  issuer: string;
  category: PresetCategory;
  tagline: string;
  annualFee: number;
  color: string;
  benefits: readonly BenefitPreset[];
}

export const CARD_PRESETS_DISCLAIMER = '模板金额仅供参考，导入后可任意编辑修改';

export const PRESET_CATEGORY_LABELS: Record<PresetCategory | 'all', string> = {
  all: '全部',
  travel: '旅行',
  hotel: '酒店',
  dining: '餐饮买菜',
  airline: '航空',
};

export interface CardColorSwatch {
  name: string;
  hex: string;
}

export const CARD_COLOR_SWATCHES: readonly CardColorSwatch[] = [
  { name: '钛金灰', hex: '#334155' },
  { name: '曜石黑', hex: '#0f172a' },
  { name: '宝石蓝', hex: '#1d4ed8' },
  { name: '鎏金色', hex: '#b45309' },
  { name: '翡翠绿', hex: '#0f766e' },
  { name: '酒红色', hex: '#881337' },
  { name: '深紫罗兰', hex: '#4c1d95' },
  { name: '航空蓝', hex: '#0369a1' },
  { name: '古铜棕', hex: '#7c2d12' },
] as const;

/**
 * Built-in generic card templates for popular high-annual-fee credit cards.
 * All amounts and benefit rules are reference templates and can be customized freely after import.
 */
export const CARD_PRESETS: readonly CardPreset[] = [
  {
    id: 'preset-amex-platinum',
    name: 'Amex Platinum',
    issuer: 'American Express',
    category: 'travel',
    tagline: '高端金属旅行卡 · 报销项目丰富',
    annualFee: 695,
    color: '#334155',
    benefits: [
      {
        id: 'amex-plat-uber',
        title: 'Uber Cash 月度额度',
        category: '出行',
        amount: 15,
        currency: 'USD',
        frequency: 'monthly',
        notes: '需绑定 Uber 账户，12 月通常额外多 $20',
      },
      {
        id: 'amex-plat-digital',
        title: '数字娱乐流媒体报销',
        category: '娱乐',
        amount: 20,
        currency: 'USD',
        frequency: 'monthly',
        notes: '需提前 Enroll，支持指定影音与新闻订阅',
      },
      {
        id: 'amex-plat-walmart',
        title: 'Walmart+ 会员月费报销',
        category: '购物',
        amount: 12.95,
        currency: 'USD',
        frequency: 'monthly',
        notes: '按月扣款自动报销',
      },
      {
        id: 'amex-plat-saks',
        title: 'Saks Fifth Avenue 报销',
        category: '购物',
        amount: 50,
        currency: 'USD',
        frequency: 'semi-annual',
        notes: '需提前 Enroll，上半年与下半年各 $50',
      },
      {
        id: 'amex-plat-airline',
        title: '年度航司杂费报销',
        category: '旅行',
        amount: 200,
        currency: 'USD',
        frequency: 'annual-calendar',
        notes: '需先选定一家合作航司，按自然年重置',
      },
      {
        id: 'amex-plat-hotel',
        title: 'FHR / THC 精选酒店报销',
        category: '酒店',
        amount: 200,
        currency: 'USD',
        frequency: 'annual-calendar',
        notes: '需通过 Amex Travel 预付预订',
      },
      {
        id: 'amex-plat-clear',
        title: 'CLEAR Plus 快速安检报销',
        category: '旅行',
        amount: 199,
        currency: 'USD',
        frequency: 'annual-calendar',
        notes: '按自然年重置',
      },
    ],
  },
  {
    id: 'preset-chase-sapphire-reserve',
    name: 'Chase Sapphire Reserve',
    issuer: 'Chase',
    category: 'travel',
    tagline: '高端旅行卡 · 广义旅行报销省心',
    annualFee: 550,
    color: '#1d4ed8',
    benefits: [
      {
        id: 'csr-travel',
        title: '年度广义旅行报销',
        category: '旅行',
        amount: 300,
        currency: 'USD',
        frequency: 'annual-cardmember',
        notes: '机票、酒店、打车、停车费自动触发，按持卡年重置',
      },
      {
        id: 'csr-doordash-restaurant',
        title: 'DoorDash 餐厅外卖月度抵扣',
        category: '餐饮',
        amount: 5,
        currency: 'USD',
        frequency: 'monthly',
        notes: '需激活 DashPass 会员',
      },
      {
        id: 'csr-doordash-non-restaurant',
        title: 'DoorDash 便利店/杂货抵扣',
        category: '购物',
        amount: 20,
        currency: 'USD',
        frequency: 'monthly',
        notes: '每月两张 $10 非餐厅订单券',
      },
    ],
  },
  {
    id: 'preset-capital-one-venture-x',
    name: 'Capital One Venture X',
    issuer: 'Capital One',
    category: 'travel',
    tagline: '负年费高端金属旅行卡',
    annualFee: 395,
    color: '#0f172a',
    benefits: [
      {
        id: 'vx-travel-portal',
        title: 'Capital One Travel 年度报销',
        category: '旅行',
        amount: 300,
        currency: 'USD',
        frequency: 'annual-cardmember',
        notes: '需在 Capital One Travel 平台预订，按持卡年重置',
      },
      {
        id: 'vx-anniversary-miles',
        title: '持卡周年 10,000 里程估值',
        category: '旅行',
        amount: 100,
        currency: 'USD',
        frequency: 'annual-cardmember',
        notes: '每年续费后发放 10k 里程，按 1 cpp 保守估值',
      },
    ],
  },
  {
    id: 'preset-amex-gold',
    name: 'Amex Gold',
    issuer: 'American Express',
    category: 'dining',
    tagline: '餐饮买菜神卡 · 高频月度报销',
    annualFee: 325,
    color: '#b45309',
    benefits: [
      {
        id: 'amex-gold-uber',
        title: 'Uber Cash 月度额度',
        category: '出行',
        amount: 10,
        currency: 'USD',
        frequency: 'monthly',
        notes: '可用于 Uber 打车或 Uber Eats 外卖',
      },
      {
        id: 'amex-gold-dining',
        title: '指定餐厅/外卖月度报销',
        category: '餐饮',
        amount: 10,
        currency: 'USD',
        frequency: 'monthly',
        notes: '需提前 Enroll（Grubhub / Five Guys 等）',
      },
      {
        id: 'amex-gold-dunkin',
        title: "Dunkin' 月度报销",
        category: '餐饮',
        amount: 7,
        currency: 'USD',
        frequency: 'monthly',
        notes: '需提前 Enroll，支持美国门店或 App 充值',
      },
      {
        id: 'amex-gold-resy',
        title: 'Resy 合作餐厅半年度报销',
        category: '餐饮',
        amount: 50,
        currency: 'USD',
        frequency: 'semi-annual',
        notes: '需提前 Enroll，上下半年各 $50',
      },
    ],
  },
  {
    id: 'preset-hilton-aspire',
    name: 'Hilton Honors Aspire',
    issuer: 'American Express',
    category: 'hotel',
    tagline: '顶级酒店联名卡 · 度假村与机票报销',
    annualFee: 550,
    color: '#0f766e',
    benefits: [
      {
        id: 'aspire-flight',
        title: '季度机票消费报销',
        category: '旅行',
        amount: 50,
        currency: 'USD',
        frequency: 'quarterly',
        notes: '直接向航司购票触发，每季度 $50',
      },
      {
        id: 'aspire-resort',
        title: '半年度希尔顿度假村报销',
        category: '酒店',
        amount: 200,
        currency: 'USD',
        frequency: 'semi-annual',
        notes: '限指定 Hilton Resorts 消费，上下半年各 $200',
      },
      {
        id: 'aspire-clear',
        title: 'CLEAR Plus 快速安检报销',
        category: '旅行',
        amount: 199,
        currency: 'USD',
        frequency: 'annual-calendar',
        notes: '按自然年重置',
      },
    ],
  },
  {
    id: 'preset-marriott-brilliant',
    name: 'Marriott Bonvoy Brilliant',
    issuer: 'American Express',
    category: 'hotel',
    tagline: '万豪顶级联名卡 · 月度餐饮与白金会籍',
    annualFee: 650,
    color: '#7c2d12',
    benefits: [
      {
        id: 'brilliant-dining',
        title: '全球餐饮月度报销',
        category: '餐饮',
        amount: 25,
        currency: 'USD',
        frequency: 'monthly',
        notes: '全球餐厅消费自动触发，每月 $25',
      },
      {
        id: 'brilliant-property',
        title: '奢华酒店入住消费额度',
        category: '酒店',
        amount: 100,
        currency: 'USD',
        frequency: 'annual-cardmember',
        notes: '预订 Ritz-Carlton / St. Regis 连住 2 晚以上可用',
      },
    ],
  },
  {
    id: 'preset-delta-reserve',
    name: 'Delta SkyMiles Reserve',
    issuer: 'American Express',
    category: 'airline',
    tagline: '高端航空联名卡 · 贵宾厅与高频返现',
    annualFee: 650,
    color: '#4c1d95',
    benefits: [
      {
        id: 'delta-res-resy',
        title: 'Resy 合作餐厅月度报销',
        category: '餐饮',
        amount: 20,
        currency: 'USD',
        frequency: 'monthly',
        notes: '需提前 Enroll，美国 Resy 餐厅消费触发',
      },
      {
        id: 'delta-res-rideshare',
        title: '月度网约车报销',
        category: '出行',
        amount: 10,
        currency: 'USD',
        frequency: 'monthly',
        notes: '需提前 Enroll，支持美国主流网约车平台',
      },
      {
        id: 'delta-res-stays',
        title: 'Delta Stays 酒店预订报销',
        category: '酒店',
        amount: 200,
        currency: 'USD',
        frequency: 'annual-calendar',
        notes: '通过 Delta Stays 预付酒店触发，按自然年重置',
      },
    ],
  },
  {
    id: 'preset-united-club-infinite',
    name: 'United Club Infinite',
    issuer: 'Chase',
    category: 'airline',
    tagline: '航空联名卡 · 休息室与出行报销',
    annualFee: 525,
    color: '#0369a1',
    benefits: [
      {
        id: 'uc-rideshare',
        title: '月度网约车报销',
        category: '出行',
        amount: 12,
        currency: 'USD',
        frequency: 'monthly',
        notes: '需激活后使用，按月重置',
      },
      {
        id: 'uc-instacart',
        title: 'Instacart 生鲜配送月度抵扣',
        category: '购物',
        amount: 10,
        currency: 'USD',
        frequency: 'monthly',
        notes: '按月发放抵扣额度',
      },
      {
        id: 'uc-ihg',
        title: '合作酒店年度报销',
        category: '酒店',
        amount: 75,
        currency: 'USD',
        frequency: 'annual-calendar',
        notes: '按自然年重置',
      },
    ],
  },
] as const;
