import type { BenefitPreset, CardPreset } from '../data/cardPresets';
import type { AppData, Benefit, Card } from '../types/models';

export interface CardPresetSyncDetail {
  cardId: string;
  cardName: string;
  presetId: string;
  addedCount: number;
  updatedCount: number;
  removedCount: number;
  addedTitles: string[];
  updatedTitles: string[];
  removedTitles: string[];
}

export interface PresetSyncResult {
  data: AppData;
  changed: boolean;
  totalAdded: number;
  totalUpdated: number;
  totalRemoved: number;
  cardDetails: CardPresetSyncDetail[];
}

export interface PresetSyncOptions {
  /** Custom deterministic ID generator for newly added preset benefits (useful in tests). */
  createBenefitId?: (cardId: string, presetBenefitId: string, index: number) => string;
  /** Injectable ISO timestamp used for `lastModified` when changes occur. */
  now?: string;
  /** Whether archived cards should also be synchronized. Defaults to false. */
  includeArchived?: boolean;
  /** When true, clears `dismissedPresetBenefitIds` before syncing so skipped template benefits are restored. */
  resetDismissed?: boolean;
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function defaultCreateBenefitId(cardId: string, presetBenefitId: string, index: number): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ben-${crypto.randomUUID()}`;
  }
  return `ben-${cardId}-${presetBenefitId}-${index}`;
}

/**
 * Resolves the matching `CardPreset` for a user's `Card`.
 * Prefers explicit `card.presetId`, falling back to normalized name/legacyNames match
 * for cards imported before `presetId` tracking was introduced.
 */
export function resolveCardPreset(
  card: Card,
  presets: readonly CardPreset[],
): CardPreset | undefined {
  if (card.presetId) {
    const byId = presets.find((p) => p.id === card.presetId);
    if (byId) {
      return byId;
    }
  }

  const normalizedCardName = normalizeText(card.name);
  if (!normalizedCardName) {
    return undefined;
  }

  return presets.find((preset) => {
    if (normalizeText(preset.name) === normalizedCardName) {
      return true;
    }
    return (
      preset.legacyNames?.some((legacy) => normalizeText(legacy) === normalizedCardName) ?? false
    );
  });
}

function matchesBenefitPreset(benefit: Benefit, presetBenefit: BenefitPreset): boolean {
  if (benefit.presetBenefitId && benefit.presetBenefitId === presetBenefit.id) {
    return true;
  }
  const normalizedTitle = normalizeText(benefit.title);
  if (normalizedTitle === normalizeText(presetBenefit.title)) {
    return true;
  }
  return (
    presetBenefit.legacyTitles?.some((legacy) => normalizeText(legacy) === normalizedTitle) ?? false
  );
}

function isBenefitRetiredByPreset(
  benefit: Benefit,
  preset: CardPreset,
  activePresetBenefitIds: ReadonlySet<string>,
): boolean {
  // If explicitly linked to a preset benefit ID that is no longer in the template, it was retired.
  if (benefit.presetBenefitId && !activePresetBenefitIds.has(benefit.presetBenefitId)) {
    return true;
  }
  if (
    benefit.presetBenefitId &&
    preset.retiredBenefitIds?.includes(benefit.presetBenefitId)
  ) {
    return true;
  }
  if (preset.retiredBenefitTitles && preset.retiredBenefitTitles.length > 0) {
    const normalizedTitle = normalizeText(benefit.title);
    if (preset.retiredBenefitTitles.some((t) => normalizeText(t) === normalizedTitle)) {
      return true;
    }
  }
  return false;
}

function isBenefitDifferentFromPreset(benefit: Benefit, presetBenefit: BenefitPreset): boolean {
  const expectedNotes = presetBenefit.notes?.trim() || undefined;
  const currentNotes = benefit.notes?.trim() || undefined;
  return (
    benefit.title !== presetBenefit.title ||
    benefit.category !== presetBenefit.category ||
    benefit.amount !== presetBenefit.amount ||
    benefit.currency !== presetBenefit.currency ||
    benefit.frequency !== presetBenefit.frequency ||
    currentNotes !== expectedNotes ||
    benefit.presetBenefitId !== presetBenefit.id
  );
}

/**
 * Pure synchronization engine that propagates built-in `CardPreset` benefit updates
 * to matching user cards while preserving:
 * - Existing `Benefit.id` values (so `benefitRecords` redemption history is never lost)
 * - Existing user-defined `Benefit.personalValue` valuations (including `0`)
 * - Custom user-added benefits (those not linked to or retired by the template)
 * - User's explicitly unchecked/deleted preset benefits (`card.dismissedPresetBenefitIds`)
 * - Synthetic demo cards (`demo-card-*`) and archived cards (unless `includeArchived: true`)
 */
export function syncAppDataWithPresets(
  data: AppData,
  presets: readonly CardPreset[],
  options: PresetSyncOptions = {},
): PresetSyncResult {
  const createBenefitId = options.createBenefitId ?? defaultCreateBenefitId;
  const includeArchived = options.includeArchived ?? false;
  const resetDismissed = options.resetDismissed ?? false;

  const cardDetails: CardPresetSyncDetail[] = [];
  let totalAdded = 0;
  let totalUpdated = 0;
  let totalRemoved = 0;
  let anyStructuralChange = false;
  let newBenefitCounter = 0;

  // Group existing benefits by cardId while keeping original order.
  const benefitsByCardId = new Map<string, Benefit[]>();
  for (const benefit of data.benefits) {
    const list = benefitsByCardId.get(benefit.cardId);
    if (list) {
      list.push(benefit);
    } else {
      benefitsByCardId.set(benefit.cardId, [benefit]);
    }
  }

  const nextCards: Card[] = [];
  const nextBenefits: Benefit[] = [];

  for (const card of data.cards) {
    const cardBenefits = benefitsByCardId.get(card.id) ?? [];

    // Skip synthetic demo cards and (by default) archived cards.
    if (card.id.startsWith('demo-card-') || (!includeArchived && card.archived)) {
      nextCards.push(card);
      nextBenefits.push(...cardBenefits);
      continue;
    }

    const preset = resolveCardPreset(card, presets);
    if (!preset) {
      nextCards.push(card);
      nextBenefits.push(...cardBenefits);
      continue;
    }

    const activePresetBenefitIds = new Set(preset.benefits.map((b) => b.id));
    const dismissedSet = new Set(resetDismissed ? [] : (card.dismissedPresetBenefitIds ?? []));

    const addedTitles: string[] = [];
    const updatedTitles: string[] = [];
    const removedTitles: string[] = [];

    // Track which existing benefits have already been matched to a preset benefit.
    const matchedBenefitIds = new Set<string>();
    const updatedByExistingId = new Map<string, Benefit>();
    const newlyAddedForCard: Benefit[] = [];

    for (const presetBenefit of preset.benefits) {
      const existing = cardBenefits.find(
        (b) => !matchedBenefitIds.has(b.id) && matchesBenefitPreset(b, presetBenefit),
      );

      if (existing) {
        matchedBenefitIds.add(existing.id);
        if (isBenefitDifferentFromPreset(existing, presetBenefit)) {
          const isSubstantiveChange =
            existing.title !== presetBenefit.title ||
            existing.category !== presetBenefit.category ||
            existing.amount !== presetBenefit.amount ||
            existing.currency !== presetBenefit.currency ||
            existing.frequency !== presetBenefit.frequency ||
            (existing.notes?.trim() || undefined) !== (presetBenefit.notes?.trim() || undefined);

          const trimmedNotes = presetBenefit.notes?.trim();
          updatedByExistingId.set(existing.id, {
            ...existing,
            title: presetBenefit.title,
            category: presetBenefit.category,
            amount: presetBenefit.amount,
            currency: presetBenefit.currency,
            frequency: presetBenefit.frequency,
            presetBenefitId: presetBenefit.id,
            ...(trimmedNotes ? { notes: trimmedNotes } : { notes: undefined }),
          });
          anyStructuralChange = true;
          if (isSubstantiveChange) {
            updatedTitles.push(presetBenefit.title);
          }
        }
      } else if (!dismissedSet.has(presetBenefit.id)) {
        const trimmedNotes = presetBenefit.notes?.trim();
        newlyAddedForCard.push({
          id: createBenefitId(card.id, presetBenefit.id, newBenefitCounter++),
          cardId: card.id,
          title: presetBenefit.title,
          category: presetBenefit.category,
          amount: presetBenefit.amount,
          currency: presetBenefit.currency,
          frequency: presetBenefit.frequency,
          presetBenefitId: presetBenefit.id,
          ...(trimmedNotes ? { notes: trimmedNotes } : {}),
        });
        addedTitles.push(presetBenefit.title);
        anyStructuralChange = true;
      }
    }

    // Build final benefits list for this card: keep non-retired existing benefits (with in-place updates) + newly added.
    const finalCardBenefits: Benefit[] = [];
    for (const existing of cardBenefits) {
      const updated = updatedByExistingId.get(existing.id);
      if (updated) {
        finalCardBenefits.push(updated);
        continue;
      }
      if (!matchedBenefitIds.has(existing.id) && isBenefitRetiredByPreset(existing, preset, activePresetBenefitIds)) {
        removedTitles.push(existing.title);
        anyStructuralChange = true;
        continue;
      }
      finalCardBenefits.push(existing);
    }
    finalCardBenefits.push(...newlyAddedForCard);

    // Clean up dismissed IDs that no longer exist in the preset.
    const nextDismissed = Array.from(dismissedSet).filter((id) => activePresetBenefitIds.has(id));
    const prevDismissed = card.dismissedPresetBenefitIds ?? [];
    const dismissedChanged =
      nextDismissed.length !== prevDismissed.length ||
      nextDismissed.some((id, idx) => prevDismissed[idx] !== id);
    const presetIdChanged = card.presetId !== preset.id;

    if (presetIdChanged || dismissedChanged) {
      anyStructuralChange = true;
      nextCards.push({
        ...card,
        presetId: preset.id,
        ...(nextDismissed.length > 0
          ? { dismissedPresetBenefitIds: nextDismissed }
          : { dismissedPresetBenefitIds: undefined }),
      });
    } else {
      nextCards.push(card);
    }

    nextBenefits.push(...finalCardBenefits);

    if (addedTitles.length > 0 || updatedTitles.length > 0 || removedTitles.length > 0) {
      totalAdded += addedTitles.length;
      totalUpdated += updatedTitles.length;
      totalRemoved += removedTitles.length;
      cardDetails.push({
        cardId: card.id,
        cardName: card.nickname ? `${card.name} · ${card.nickname}` : card.name,
        presetId: preset.id,
        addedCount: addedTitles.length,
        updatedCount: updatedTitles.length,
        removedCount: removedTitles.length,
        addedTitles,
        updatedTitles,
        removedTitles,
      });
    }
  }

  // Preserve any orphaned benefits whose cardId didn't exist in data.cards (defensive).
  const knownCardIds = new Set(data.cards.map((c) => c.id));
  for (const benefit of data.benefits) {
    if (!knownCardIds.has(benefit.cardId)) {
      nextBenefits.push(benefit);
    }
  }

  if (!anyStructuralChange) {
    return {
      data,
      changed: false,
      totalAdded: 0,
      totalUpdated: 0,
      totalRemoved: 0,
      cardDetails: [],
    };
  }

  const hasUserVisibleBenefitChanges =
    totalAdded > 0 || totalUpdated > 0 || totalRemoved > 0;

  return {
    data: {
      ...data,
      // Only bump lastModified when benefits actually changed so silent metadata linking doesn't cause spurious sync conflicts.
      lastModified: hasUserVisibleBenefitChanges ? (options.now ?? new Date().toISOString()) : data.lastModified,
      cards: nextCards,
      benefits: nextBenefits,
    },
    changed: hasUserVisibleBenefitChanges,
    totalAdded,
    totalUpdated,
    totalRemoved,
    cardDetails,
  };
}
