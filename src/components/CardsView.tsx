import { useMemo, useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  CreditCard,
  Plus,
  Sparkles,
} from 'lucide-react';
import { buildCardsPortfolio } from '../engine/cardRoiEngine';
import {
  hasAnyCustomPersonalValuation,
  type BenefitRadarItem,
} from '../engine/dashboardEngine';
import { evaluateCardRenewal, type CardRenewalEvaluation } from '../engine/renewalEngine';
import { useAppStore, type BenefitDraft, type CardDraft } from '../store/useAppStore';
import type { Benefit, Card } from '../types/models';
import { formatMoney } from '../utils/formatters';
import { AddCardWizardModal, type WizardMode } from './AddCardWizardModal';
import { BenefitEditorModal } from './BenefitEditorModal';
import { CardEditorModal } from './CardEditorModal';
import { CardItemPanel } from './CardItemPanel';
import { ConfirmDialog } from './ConfirmDialog';
import { PartialRedeemModal } from './PartialRedeemModal';
import { RenewalReviewModal } from './RenewalReviewModal';

type DeleteTarget =
  | { kind: 'card'; card: Card; benefitCount: number }
  | { kind: 'benefit'; card: Card; benefit: Benefit };

export function CardsView() {
  const {
    data,
    todayIso,
    valuationMode,
    setValuationMode,
    addCardWithBenefits,
    updateCard,
    setCardArchived,
    deleteCard,
    upsertRenewalReview,
    deleteRenewalReview,
    addBenefit,
    updateBenefit,
    deleteBenefit,
    redeemBenefitFull,
    redeemBenefitPartial,
    markBenefitPending,
    confirmBenefitPending,
    revertBenefitPending,
    skipBenefit,
    restoreBenefit,
  } = useAppStore();

  const [expandedCardIds, setExpandedCardIds] = useState<Set<string>>(new Set());
  const [showArchived, setShowArchived] = useState(false);

  // Modal states
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardMode, setWizardMode] = useState<WizardMode>('preset');
  const [editingCard, setEditingCard] = useState<Card | null>(null);
  const [benefitEditorState, setBenefitEditorState] = useState<{
    open: boolean;
    card: Card | null;
    benefit: Benefit | null;
  }>({ open: false, card: null, benefit: null });
  const [partialTarget, setPartialTarget] = useState<BenefitRadarItem | null>(null);
  const [renewalModalCardId, setRenewalModalCardId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);

  const portfolio = useMemo(
    () => buildCardsPortfolio(data, todayIso, valuationMode),
    [data, todayIso, valuationMode],
  );
  const hasCustomValuation = useMemo(() => hasAnyCustomPersonalValuation(data), [data]);

  const renewalEvaluationMap = useMemo(() => {
    const map = new Map<string, CardRenewalEvaluation>();
    for (const card of data.cards) {
      if (card.annualFee > 0 && card.anniversaryDate) {
        const evaluation = evaluateCardRenewal(card, data, todayIso, valuationMode);
        if (evaluation) {
          map.set(card.id, evaluation);
        }
      }
    }
    return map;
  }, [data, todayIso, valuationMode]);

  const activeRenewalEvaluation = renewalModalCardId
    ? (renewalEvaluationMap.get(renewalModalCardId) ?? null)
    : null;

  const toggleExpandCard = (cardId: string) => {
    setExpandedCardIds((prev) => {
      const next = new Set(prev);
      if (next.has(cardId)) {
        next.delete(cardId);
      } else {
        next.add(cardId);
      }
      return next;
    });
  };

  const openWizard = (mode: WizardMode) => {
    setWizardMode(mode);
    setWizardOpen(true);
  };

  const handleCreateCard = (
    cardDraft: CardDraft,
    benefitDrafts: readonly BenefitDraft[],
    options?: { openBenefitEditorAfter?: boolean },
  ) => {
    const newCardId = addCardWithBenefits(cardDraft, benefitDrafts);
    setExpandedCardIds((prev) => new Set(prev).add(newCardId));

    if (options?.openBenefitEditorAfter) {
      // Construct lightweight card reference immediately so user can add the first benefit right away.
      const newCardRef: Card = {
        id: newCardId,
        ...cardDraft,
        archived: false,
        createdAt: new Date().toISOString(),
      };
      setBenefitEditorState({ open: true, card: newCardRef, benefit: null });
    }
  };

  const handleSaveBenefit = (draft: BenefitDraft, existingBenefitId?: string) => {
    if (!benefitEditorState.card) return;
    if (existingBenefitId) {
      updateBenefit(existingBenefitId, draft);
    } else {
      addBenefit(benefitEditorState.card.id, draft);
      setExpandedCardIds((prev) => new Set(prev).add(benefitEditorState.card!.id));
    }
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    if (deleteTarget.kind === 'card') {
      deleteCard(deleteTarget.card.id);
      setExpandedCardIds((prev) => {
        const next = new Set(prev);
        next.delete(deleteTarget.card.id);
        return next;
      });
    } else {
      deleteBenefit(deleteTarget.benefit.id);
    }
    setDeleteTarget(null);
  };

  const handleRedeemFull = (item: BenefitRadarItem) => {
    redeemBenefitFull(item.benefit.id, item.cycle.cycleKey, item.benefit.amount);
  };

  const handleMarkPending = (item: BenefitRadarItem) => {
    const targetAmount = item.remainingAmount > 0 ? item.remainingAmount : item.benefit.amount;
    markBenefitPending(item.benefit.id, item.cycle.cycleKey, targetAmount);
  };

  const handleConfirmPending = (item: BenefitRadarItem) => {
    confirmBenefitPending(item.benefit.id, item.cycle.cycleKey);
  };

  const handleRevertPending = (item: BenefitRadarItem) => {
    revertBenefitPending(item.benefit.id, item.cycle.cycleKey);
  };

  const handleSkipBenefit = (item: BenefitRadarItem) => {
    skipBenefit(item.benefit.id, item.cycle.cycleKey);
  };

  const handleRestoreBenefit = (item: BenefitRadarItem) => {
    restoreBenefit(item.benefit.id, item.cycle.cycleKey);
  };

  const totalNet = Math.round((portfolio.totalActiveRedeemed - portfolio.totalActiveAnnualFee) * 100) / 100;

  return (
    <div className="space-y-5">
      {/* Top Header & Quick Summary */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:px-5">
        <div>
          <h1 className="text-base font-semibold text-slate-900 dark:text-white sm:text-lg">
            我的卡片与 ROI 看板
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            在持 {portfolio.activeCards.length} 张卡 · 年费合计{' '}
            {formatMoney(portfolio.totalActiveAnnualFee)} · {portfolio.currentYear} 已核销{' '}
            {formatMoney(portfolio.totalActiveRedeemed)}
            {portfolio.activeCards.length > 0 && (
              <span
                className={
                  totalNet >= 0
                    ? ' ml-1.5 font-semibold text-emerald-600 dark:text-emerald-400'
                    : ' ml-1.5 font-medium text-slate-600 dark:text-slate-300'
                }
              >
                ({totalNet >= 0 ? `净赚 +${formatMoney(totalNet)}` : `净值 ${formatMoney(totalNet)}`})
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="统计口径"
            className="inline-flex shrink-0 rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950/70"
          >
            <button
              type="button"
              onClick={() => setValuationMode('face')}
              aria-pressed={valuationMode === 'face'}
              className={`rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                valuationMode === 'face'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              面值
            </button>
            <button
              type="button"
              onClick={() => setValuationMode('personal')}
              aria-pressed={valuationMode === 'personal'}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                valuationMode === 'personal'
                  ? 'bg-indigo-600 text-white shadow-2xs dark:bg-indigo-500 dark:text-white'
                  : hasCustomValuation
                    ? 'text-indigo-700 hover:text-indigo-900 dark:text-indigo-300 dark:hover:text-indigo-200'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <span>个人估值</span>
              {hasCustomValuation && valuationMode !== 'personal' && (
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-indigo-500 dark:bg-indigo-400"
                />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => openWizard('preset')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 sm:text-sm"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            新增卡片
          </button>
        </div>
      </section>

      {/* Active Cards List or Empty State */}
      {portfolio.activeCards.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <CreditCard className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">
            还没有添加在持信用卡
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400 sm:text-sm">
            你可以直接从热门高年费卡预设模板一键导入福利清单，也可以完全自定义创建任意信用卡。
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => openWizard('preset')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              从预设模板导入
            </button>
            <button
              type="button"
              onClick={() => openWizard('custom')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              完全自定义添加
            </button>
          </div>
        </section>
      ) : (
        <div className="space-y-4">
          {portfolio.activeCards.map((item) => (
            <CardItemPanel
              key={item.card.id}
              item={item}
              valuationMode={valuationMode}
              renewalEvaluation={renewalEvaluationMap.get(item.card.id) ?? null}
              expanded={expandedCardIds.has(item.card.id)}
              onToggleExpand={() => toggleExpandCard(item.card.id)}
              onEditCard={setEditingCard}
              onOpenRenewalReview={(card) => setRenewalModalCardId(card.id)}
              onToggleArchive={(card) => setCardArchived(card.id, true)}
              onDeleteCard={(card, benefitCount) =>
                setDeleteTarget({ kind: 'card', card, benefitCount })
              }
              onAddBenefit={(card) =>
                setBenefitEditorState({ open: true, card, benefit: null })
              }
              onEditBenefit={(card, benefit) =>
                setBenefitEditorState({ open: true, card, benefit })
              }
              onDeleteBenefit={(card, benefit) =>
                setDeleteTarget({ kind: 'benefit', card, benefit })
              }
              onRedeemFull={handleRedeemFull}
              onMarkPending={handleMarkPending}
              onConfirmPending={handleConfirmPending}
              onRevertPending={handleRevertPending}
              onOpenPartial={setPartialTarget}
              onSkipBenefit={handleSkipBenefit}
              onRestoreBenefit={handleRestoreBenefit}
            />
          ))}
        </div>
      )}

      {/* Archived Cards Toggle Section (Hidden by Default) */}
      {portfolio.archivedCards.length > 0 && (
        <section
          aria-label="已归档卡片"
          className="rounded-2xl border border-slate-200 bg-white/70 dark:border-slate-800 dark:bg-slate-900/50"
        >
          <button
            type="button"
            onClick={() => setShowArchived((prev) => !prev)}
            aria-expanded={showArchived}
            className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
          >
            <span className="inline-flex items-center gap-2">
              {showArchived ? (
                <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
              )}
              <Archive className="h-4 w-4 text-slate-400" aria-hidden="true" />
              <span>已归档卡片（历史关卡记录）</span>
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600 tabular-nums dark:bg-slate-800 dark:text-slate-300">
              {portfolio.archivedCards.length} 张
            </span>
          </button>

          {showArchived && (
            <div className="space-y-4 border-t border-slate-200/80 p-3.5 dark:border-slate-800 sm:p-4">
              {portfolio.archivedCards.map((item) => (
                <CardItemPanel
                  key={item.card.id}
                  item={item}
                  valuationMode={valuationMode}
                  renewalEvaluation={renewalEvaluationMap.get(item.card.id) ?? null}
                  expanded={expandedCardIds.has(item.card.id)}
                  onToggleExpand={() => toggleExpandCard(item.card.id)}
                  onEditCard={setEditingCard}
                  onOpenRenewalReview={(card) => setRenewalModalCardId(card.id)}
                  onToggleArchive={(card) => setCardArchived(card.id, false)}
                  onDeleteCard={(card, benefitCount) =>
                    setDeleteTarget({ kind: 'card', card, benefitCount })
                  }
                  onAddBenefit={(card) =>
                    setBenefitEditorState({ open: true, card, benefit: null })
                  }
                  onEditBenefit={(card, benefit) =>
                    setBenefitEditorState({ open: true, card, benefit })
                  }
                  onDeleteBenefit={(card, benefit) =>
                    setDeleteTarget({ kind: 'benefit', card, benefit })
                  }
                  onRedeemFull={handleRedeemFull}
                  onOpenPartial={setPartialTarget}
                  onSkipBenefit={handleSkipBenefit}
                  onRestoreBenefit={handleRestoreBenefit}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Add Card Wizard Modal */}
      <AddCardWizardModal
        open={wizardOpen}
        initialMode={wizardMode}
        onClose={() => setWizardOpen(false)}
        onCreateCard={handleCreateCard}
      />

      {/* Card Editor Modal */}
      <CardEditorModal
        card={editingCard}
        onClose={() => setEditingCard(null)}
        onSave={updateCard}
      />

      {/* Benefit Editor Modal */}
      <BenefitEditorModal
        open={benefitEditorState.open}
        card={benefitEditorState.card}
        benefit={benefitEditorState.benefit}
        onClose={() => setBenefitEditorState({ open: false, card: null, benefit: null })}
        onSave={handleSaveBenefit}
      />

      {/* Partial Redemption Modal */}
      <PartialRedeemModal
        item={partialTarget}
        onClose={() => setPartialTarget(null)}
        onConfirm={redeemBenefitPartial}
      />

      {/* Annual Fee Renewal Review Modal */}
      <RenewalReviewModal
        evaluation={activeRenewalEvaluation}
        onClose={() => setRenewalModalCardId(null)}
        onSave={upsertRenewalReview}
        onDeleteReview={deleteRenewalReview}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={deleteTarget !== null}
        title={
          deleteTarget?.kind === 'card'
            ? `删除卡片「${deleteTarget.card.name}」？`
            : deleteTarget?.kind === 'benefit'
              ? `删除福利「${deleteTarget.benefit.title}」？`
              : ''
        }
        description={
          deleteTarget?.kind === 'card'
            ? `删除后将同时移除该卡名下的 ${deleteTarget.benefitCount} 项周期福利及其核销记录，且无法撤销。若只是已关卡，建议先使用「归档」保留历史数据。`
            : deleteTarget?.kind === 'benefit'
              ? `删除「${deleteTarget.card.name}」下的这项周期福利后，其历史核销记录也将一并清除，且无法撤销。`
              : ''
        }
        confirmLabel="确认永久删除"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
