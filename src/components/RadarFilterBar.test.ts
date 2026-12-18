import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Card } from '../types/models';
import { RadarFilterBar } from './RadarFilterBar';
import {
  DEFAULT_RADAR_GROUP_BY,
  DEFAULT_RADAR_HIDE_ZERO_VALUED,
  DEFAULT_RADAR_VALUATION_MODE,
  RadarFilterSheet,
  countActiveRadarSheetOptions,
} from './RadarFilterSheet';

const SAMPLE_CARDS: Card[] = [
  {
    id: 'card-1',
    name: 'Sample Platinum Card',
    issuer: 'Sample Bank',
    nickname: '0000',
    annualFee: 695,
    anniversaryDate: '03-15',
    color: '#0f172a',
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'card-2',
    name: 'Sample Travel Card',
    issuer: 'Demo Bank',
    nickname: '1111',
    annualFee: 95,
    anniversaryDate: '08-01',
    color: '#2563eb',
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('RadarFilterBar & RadarFilterSheet', () => {
  it('counts active non-default sheet options accurately and resets cleanly to 0', () => {
    expect(
      countActiveRadarSheetOptions({
        selectedCardId: 'all',
        groupBy: DEFAULT_RADAR_GROUP_BY,
        valuationMode: DEFAULT_RADAR_VALUATION_MODE,
        hideZeroValued: DEFAULT_RADAR_HIDE_ZERO_VALUED,
      }),
    ).toBe(0);

    expect(
      countActiveRadarSheetOptions({
        selectedCardId: 'card-1',
        groupBy: 'urgency',
        valuationMode: 'face',
        hideZeroValued: true,
      }),
    ).toBe(1);

    expect(
      countActiveRadarSheetOptions({
        selectedCardId: 'card-1',
        groupBy: 'category',
        valuationMode: 'personal',
        hideZeroValued: false,
      }),
    ).toBe(4);
  });

  it('renders mobile active card clear chip and active count badge when filters are active', () => {
    const htmlWithActive = renderToStaticMarkup(
      createElement(RadarFilterBar, {
        cards: SAMPLE_CARDS,
        selectedCardId: 'card-1',
        onCardChange: vi.fn(),
        statusFilter: 'all',
        onStatusChange: vi.fn(),
        availableCategories: ['餐饮', '出行'],
        selectedCategory: 'all',
        onCategoryChange: vi.fn(),
        groupBy: 'category',
        onGroupByChange: vi.fn(),
        valuationMode: 'personal',
        hideZeroValued: true,
        onToggleHideZeroValued: vi.fn(),
        zeroValuedCount: 2,
        onOpenFilterSheet: vi.fn(),
      }),
    );

    expect(htmlWithActive).toContain('aria-label="清除卡片筛选：Sample Platinum Card"');
    expect(htmlWithActive).toContain('data-testid="radar-filter-active-count"');
    expect(htmlWithActive).toContain('aria-label="打开筛选与视图（已启用 3 项）"');

    const htmlDefault = renderToStaticMarkup(
      createElement(RadarFilterBar, {
        cards: SAMPLE_CARDS,
        selectedCardId: 'all',
        onCardChange: vi.fn(),
        statusFilter: 'all',
        onStatusChange: vi.fn(),
        availableCategories: ['餐饮'],
        selectedCategory: 'all',
        onCategoryChange: vi.fn(),
        groupBy: 'urgency',
        onGroupByChange: vi.fn(),
        valuationMode: 'face',
        hideZeroValued: true,
        onToggleHideZeroValued: vi.fn(),
        zeroValuedCount: 0,
        onOpenFilterSheet: vi.fn(),
      }),
    );

    expect(htmlDefault).not.toContain('清除卡片筛选');
    expect(htmlDefault).not.toContain('data-testid="radar-filter-active-count"');
    expect(htmlDefault).toContain('aria-label="打开筛选与视图"');
  });

  it('renders RadarFilterSheet with all four configuration sections and footer controls when open', () => {
    const closedHtml = renderToStaticMarkup(
      createElement(RadarFilterSheet, {
        isOpen: false,
        onClose: vi.fn(),
        cards: SAMPLE_CARDS,
        selectedCardId: 'all',
        onCardChange: vi.fn(),
        groupBy: 'urgency',
        onGroupByChange: vi.fn(),
        valuationMode: 'face',
        onValuationModeChange: vi.fn(),
        hideZeroValued: true,
        onToggleHideZeroValued: vi.fn(),
        zeroValuedCount: 2,
        onResetDefaults: vi.fn(),
      }),
    );
    expect(closedHtml).toBe('');

    const openHtml = renderToStaticMarkup(
      createElement(RadarFilterSheet, {
        isOpen: true,
        onClose: vi.fn(),
        cards: SAMPLE_CARDS,
        selectedCardId: 'card-1',
        onCardChange: vi.fn(),
        groupBy: 'category',
        onGroupByChange: vi.fn(),
        valuationMode: 'personal',
        onValuationModeChange: vi.fn(),
        hasCustomValuation: true,
        hideZeroValued: true,
        onToggleHideZeroValued: vi.fn(),
        zeroValuedCount: 2,
        onResetDefaults: vi.fn(),
      }),
    );

    expect(openHtml).toContain('筛选与视图');
    expect(openHtml).toContain('Sample Platinum Card');
    expect(openHtml).toContain('按到期紧迫度');
    expect(openHtml).toContain('按消费类型');
    expect(openHtml).toContain('个人估值');
    expect(openHtml).toContain('隐藏 $0 估值项');
    expect(openHtml).toContain('当前已隐藏 2 项个人估值为 $0 的福利');
    expect(openHtml).toContain('恢复默认筛选');
    expect(openHtml).toContain('完成');
  });
});
