import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { BenefitRadarItem, VoucherRadarItem } from '../engine/dashboardEngine';
import { RadarItemCard, type RadarItemCardProps } from './RadarItemCard';

function createBenefitItem(overrides: Partial<BenefitRadarItem> = {}): BenefitRadarItem {
  return {
    kind: 'benefit',
    id: 'benefit::b1::2026-05',
    benefit: {
      id: 'b1',
      cardId: 'c1',
      title: 'Sample Dining Credit',
      category: '餐饮',
      amount: 50,
      currency: 'USD',
      frequency: 'monthly',
    },
    card: {
      id: 'c1',
      name: 'Sample Travel Card',
      issuer: 'Sample Bank',
      nickname: '0000',
      annualFee: 250,
      anniversaryDate: '01-15',
      color: '#2563eb',
      archived: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    cycle: {
      cycleKey: '2026-05',
      startDate: '2026-05-01',
      endDate: '2026-05-31',
      daysRemaining: 12,
      urgency: 'warning',
    },
    postedAmount: 0,
    pendingAmount: 0,
    usedAmount: 0,
    remainingAmount: 50,
    pendingDays: 0,
    isPendingOverdue: false,
    effectiveTotalAmount: 50,
    effectivePostedAmount: 0,
    effectivePendingAmount: 0,
    effectiveUsedAmount: 0,
    effectiveRemainingAmount: 50,
    personalTotalAmount: 50,
    postedProgressPercent: 0,
    pendingProgressPercent: 0,
    progressPercent: 0,
    status: 'pending',
    daysRemaining: 12,
    urgency: 'warning',
    ...overrides,
  };
}

function createVoucherItem(overrides: Partial<VoucherRadarItem> = {}): VoucherRadarItem {
  return {
    kind: 'voucher',
    id: 'voucher::v1',
    voucher: {
      id: 'v1',
      title: 'Sample Hotel Night',
      type: 'fnc',
      value: 250,
      currency: 'USD',
      expirationDate: '2026-08-31',
      status: 'active',
    },
    effectiveValue: 250,
    personalValueTotal: 250,
    daysRemaining: 45,
    urgency: 'normal',
    status: 'active',
    ...overrides,
  };
}

function hasNestedButtons(html: string): boolean {
  const tokenRegex = /<\/?button\b[^>]*>/gi;
  let depth = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(html)) !== null) {
    const token = match[0].toLowerCase();
    if (token.startsWith('</button')) {
      depth = Math.max(0, depth - 1);
    } else {
      depth += 1;
      if (depth > 1) {
        return true;
      }
    }
  }
  return false;
}

function findButtonsInElementTree(
  node: ReactNode,
  results: Array<ReactElement<{ 'aria-label'?: string; onClick?: () => void }>> = [],
): Array<ReactElement<{ 'aria-label'?: string; onClick?: () => void }>> {
  if (!node) {
    return results;
  }
  if (Array.isArray(node)) {
    for (const child of node) {
      findButtonsInElementTree(child, results);
    }
    return results;
  }
  if (isValidElement(node)) {
    const props = node.props as {
      children?: ReactNode;
      'aria-label'?: string;
      onClick?: () => void;
    };
    if (node.type === 'button') {
      results.push(node as ReactElement<{ 'aria-label'?: string; onClick?: () => void }>);
    }
    if (props.children) {
      findButtonsInElementTree(props.children, results);
    }
  }
  return results;
}

function createBaseProps(item: RadarItemCardProps['item'], expanded = false): RadarItemCardProps {
  return {
    item,
    valuationMode: 'face',
    expanded,
    onToggleExpand: vi.fn(),
    onRedeemFull: vi.fn(),
    onMarkPending: vi.fn(),
    onConfirmPending: vi.fn(),
    onRevertPending: vi.fn(),
    onOpenPartial: vi.fn(),
    onSkipBenefit: vi.fn(),
    onRestoreBenefit: vi.fn(),
    onMarkVoucherUsed: vi.fn(),
    onRestoreVoucher: vi.fn(),
  };
}

describe('RadarItemCard quick actions and accessibility structure', () => {
  it('never renders nested <button> elements across all benefit and voucher states', () => {
    const cases: RadarItemCardProps['item'][] = [
      createBenefitItem(),
      createBenefitItem({
        pendingAmount: 50,
        usedAmount: 50,
        remainingAmount: 0,
        effectivePendingAmount: 50,
        effectiveUsedAmount: 50,
        effectiveRemainingAmount: 0,
        status: 'awaiting-credit',
      }),
      createBenefitItem({
        postedAmount: 50,
        usedAmount: 50,
        remainingAmount: 0,
        status: 'completed',
      }),
      createBenefitItem({ status: 'skipped' }),
      createVoucherItem(),
      createVoucherItem({
        status: 'used',
        voucher: { ...createVoucherItem().voucher, status: 'used' },
      }),
    ];

    for (const item of cases) {
      for (const expanded of [false, true]) {
        const html = renderToStaticMarkup(createElement(RadarItemCard, createBaseProps(item, expanded)));
        expect(hasNestedButtons(html)).toBe(false);
      }
    }
  });

  it('triggers quick redeem without calling onToggleExpand on remaining benefit', () => {
    const props = createBaseProps(createBenefitItem(), false);
    const tree = RadarItemCard(props);
    const buttons = findButtonsInElementTree(tree);
    const quickBtn = buttons.find((btn) =>
      btn.props['aria-label']?.startsWith('标记全额已到账'),
    );

    expect(quickBtn).toBeDefined();
    quickBtn?.props.onClick?.();
    expect(props.onRedeemFull).toHaveBeenCalledTimes(1);
    expect(props.onToggleExpand).not.toHaveBeenCalled();
  });

  it('renders 确认到账 quick pill for awaiting-credit benefit and triggers onConfirmPending only', () => {
    const awaitingItem = createBenefitItem({
      pendingAmount: 50,
      usedAmount: 50,
      remainingAmount: 0,
      effectivePendingAmount: 50,
      effectiveUsedAmount: 50,
      effectiveRemainingAmount: 0,
      status: 'awaiting-credit',
    });
    const props = createBaseProps(awaitingItem, false);
    const tree = RadarItemCard(props);
    const buttons = findButtonsInElementTree(tree);
    const confirmBtn = buttons.find((btn) =>
      btn.props['aria-label']?.startsWith('确认到账'),
    );

    expect(confirmBtn).toBeDefined();
    confirmBtn?.props.onClick?.();
    expect(props.onConfirmPending).toHaveBeenCalledTimes(1);
    expect(props.onToggleExpand).not.toHaveBeenCalled();
  });

  it('triggers quick voucher mark-used without expanding, and omits quick button on resolved items', () => {
    const voucherProps = createBaseProps(createVoucherItem(), false);
    const voucherTree = RadarItemCard(voucherProps);
    const voucherButtons = findButtonsInElementTree(voucherTree);
    const quickVoucherBtn = voucherButtons.find((btn) =>
      btn.props['aria-label']?.startsWith('标记卡券已用'),
    );

    expect(quickVoucherBtn).toBeDefined();
    quickVoucherBtn?.props.onClick?.();
    expect(voucherProps.onMarkVoucherUsed).toHaveBeenCalledTimes(1);
    expect(voucherProps.onToggleExpand).not.toHaveBeenCalled();

    // Completed benefit must not render quick-action button in collapsed header
    const completedProps = createBaseProps(
      createBenefitItem({ postedAmount: 50, usedAmount: 50, remainingAmount: 0, status: 'completed' }),
      false,
    );
    const completedTree = RadarItemCard(completedProps);
    const completedButtons = findButtonsInElementTree(completedTree);
    expect(
      completedButtons.some(
        (btn) =>
          btn.props['aria-label']?.startsWith('标记全额已到账') ||
          btn.props['aria-label']?.startsWith('确认到账'),
      ),
    ).toBe(false);
  });
});
