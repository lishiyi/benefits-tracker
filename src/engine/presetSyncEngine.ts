import type { BenefitPreset, CardPreset } from '../data/cardPresets';
import type {
  AppData,
  Benefit,
  BenefitEditableField,
  BenefitPresetSyncSnapshot,
  Card,
} from '../types/models';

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

type MatchKind = 'preset-id' | 'title' | 'legacy-title';

type CoreBenefitField = 'title' | 'category' | 'amount' | 'currency' | 'frequency';

const CORE_BENEFIT_FIELDS: readonly CoreBenefitField[] = [
  'title',
  'category',
  'amount',
  'currency',
  'frequency',
];

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Deterministic cross-device ID generator for newly added preset benefits.
 * Ensures multiple devices running passive startup sync produce identical IDs and content hashes.
 */
function defaultCreateBenefitId(cardId: string, presetBenefitId: string, _index: number): string {
  return `ben-${cardId}-${presetBenefitId}`;
}

/**
 * Guarantees deterministic, collision-free benefit IDs without randomness.
 * Existing benefit IDs are never altered; collisions append a stable numeric suffix (`-2`, `-3`, ...).
 */
function allocateUniqueBenefitId(baseId: string, usedBenefitIds: Set<string>): string {
  if (!usedBenefitIds.has(baseId)) {
    usedBenefitIds.add(baseId);
    return baseId;
  }
  let suffix = 2;
  while (usedBenefitIds.has(`${baseId}-${suffix}`)) {
    suffix += 1;
  }
  const uniqueId = `${baseId}-${suffix}`;
  usedBenefitIds.add(uniqueId);
  return uniqueId;
}

/** Builds a normalized template snapshot from a `BenefitPreset`. */
export function buildPresetSyncSnapshot(presetBenefit: BenefitPreset): BenefitPresetSyncSnapshot {
  const trimmedNotes = presetBenefit.notes?.trim() || undefined;
  return {
    title: presetBenefit.title,
    category: presetBenefit.category,
    amount: presetBenefit.amount,
    currency: presetBenefit.currency,
    frequency: presetBenefit.frequency,
    ...(trimmedNotes ? { notes: trimmedNotes } : {}),
  };
}

function snapshotsEqual(
  a: BenefitPresetSyncSnapshot | undefined,
  b: BenefitPresetSyncSnapshot,
): boolean {
  if (!a) {
    return false;
  }
  return (
    a.title === b.title &&
    a.category === b.category &&
    a.amount === b.amount &&
    a.currency === b.currency &&
    a.frequency === b.frequency &&
    (a.notes?.trim() || undefined) === (b.notes?.trim() || undefined)
  );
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

function matchBenefitPreset(benefit: Benefit, presetBenefit: BenefitPreset): MatchKind | null {
  if (benefit.presetBenefitId) {
    return benefit.presetBenefitId === presetBenefit.id ? 'preset-id' : null;
  }

  // Tightened title fallback: only link unlinked legacy benefits that were neither created
  // as custom benefits nor explicitly edited by the user.
  if (benefit.isCustom || (benefit.userEditedFields && benefit.userEditedFields.length > 0)) {
    return null;
  }

  const normalizedTitle = normalizeText(benefit.title);
  if (normalizedTitle === normalizeText(presetBenefit.title)) {
    return 'title';
  }
  if (presetBenefit.legacyTitles?.some((legacy) => normalizeText(legacy) === normalizedTitle)) {
    return 'legacy-title';
  }
  return null;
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
  if (
    !benefit.presetBenefitId &&
    !benefit.isCustom &&
    !(benefit.userEditedFields && benefit.userEditedFields.length > 0) &&
    preset.retiredBenefitTitles &&
    preset.retiredBenefitTitles.length > 0
  ) {
    const normalizedTitle = normalizeText(benefit.title);
    if (preset.retiredBenefitTitles.some((t) => normalizeText(t) === normalizedTitle)) {
      return true;
    }
  }
  return false;
}

function mergeBenefitWithPreset(
  existing: Benefit,
  presetBenefit: BenefitPreset,
  matchKind: MatchKind,
): { merged: Benefit; anyChange: boolean; isSubstantiveChange: boolean } {
  const editedSet = new Set<BenefitEditableField>(existing.userEditedFields ?? []);
  const prevSnapshot = existing.presetSyncedSnapshot;
  const nextSnapshot = buildPresetSyncSnapshot(presetBenefit);

  const shouldUpdateCoreField = (field: CoreBenefitField): boolean => {
    if (editedSet.has(field)) {
      return false;
    }
    if (prevSnapshot) {
      const templateChanged = prevSnapshot[field] !== nextSnapshot[field];
      const userDiverged = existing[field] !== prevSnapshot[field];
      return templateChanged && !userDiverged;
    }
    // Legacy benefit without historical sync snapshot:
    // Protect all core fields from forced reset (preventing silent overwrite of pre-snapshot user edits
    // or frequency shifts) unless matched via an explicit template revamp (`legacy-title`).
    return existing[field] !== nextSnapshot[field] && matchKind === 'legacy-title';
  };

  const nextTitle = shouldUpdateCoreField('title') ? nextSnapshot.title : existing.title;
  const nextCategory = shouldUpdateCoreField('category') ? nextSnapshot.category : existing.category;
  const nextAmount = shouldUpdateCoreField('amount') ? nextSnapshot.amount : existing.amount;
  const nextCurrency = shouldUpdateCoreField('currency') ? nextSnapshot.currency : existing.currency;
  const nextFrequency = shouldUpdateCoreField('frequency')
    ? nextSnapshot.frequency
    : existing.frequency;

  const coreFieldChanged =
    nextTitle !== existing.title ||
    nextCategory !== existing.category ||
    nextAmount !== existing.amount ||
    nextCurrency !== existing.currency ||
    nextFrequency !== existing.frequency;

  // When backfilling a missing snapshot on a legacy benefit, record any core fields that already
  // diverge from the current template in `userEditedFields` so future template upgrades never
  // overwrite the user's pre-snapshot customizations.
  const nextEditedSet = new Set<BenefitEditableField>(editedSet);
  if (!prevSnapshot) {
    const retainedCoreValues: Record<CoreBenefitField, string | number> = {
      title: nextTitle,
      category: nextCategory,
      amount: nextAmount,
      currency: nextCurrency,
      frequency: nextFrequency,
    };
    for (const field of CORE_BENEFIT_FIELDS) {
      if (retainedCoreValues[field] !== nextSnapshot[field]) {
        nextEditedSet.add(field);
      }
    }
  }
  const userEditedFieldsChanged = nextEditedSet.size !== editedSet.size;

  // Never overwrite user `notes`; keep template usage guidance in `presetNotes`.
  const prevPresetNotes = existing.presetNotes?.trim() || undefined;
  const nextPresetNotes = nextSnapshot.notes;
  const presetNotesChanged = prevPresetNotes !== nextPresetNotes;
  const visiblePresetNotesChanged =
    presetNotesChanged &&
    !existing.notes &&
    (prevSnapshot !== undefined || prevPresetNotes !== undefined);

  const metadataChanged =
    existing.presetBenefitId !== presetBenefit.id ||
    presetNotesChanged ||
    userEditedFieldsChanged ||
    !snapshotsEqual(prevSnapshot, nextSnapshot);

  const anyChange = coreFieldChanged || metadataChanged;
  if (!anyChange) {
    return { merged: existing, anyChange: false, isSubstantiveChange: false };
  }

  const merged: Benefit = {
    ...existing,
    title: nextTitle,
    category: nextCategory,
    amount: nextAmount,
    currency: nextCurrency,
    frequency: nextFrequency,
    presetBenefitId: presetBenefit.id,
    presetSyncedSnapshot: nextSnapshot,
  };
  if (nextEditedSet.size > 0) {
    merged.userEditedFields = Array.from(nextEditedSet);
  }
  if (nextPresetNotes) {
    merged.presetNotes = nextPresetNotes;
  } else {
    delete merged.presetNotes;
  }

  return {
    merged,
    anyChange: true,
    isSubstantiveChange: coreFieldChanged || visiblePresetNotesChanged,
  };
}

/**
 * Pure synchronization engine that propagates built-in `CardPreset` benefit updates
 * to matching user cards while preserving:
 * - Existing `Benefit.id` values (so `benefitRecords` redemption history is never lost)
 * - Existing user-defined `Benefit.personalValue` valuations (including `0`)
 * - User-written `Benefit.notes` (template notes sync into `Benefit.presetNotes`)
 * - User-edited fields (`Benefit.userEditedFields` / diverged fields vs `presetSyncedSnapshot`)
 * - Legacy diverged `frequency` values so `cycleKey` never shifts unexpectedly
 * - Custom user-added benefits (`isCustom` or edited unlinked benefits are never hijacked by title)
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

  // Track all existing benefit IDs globally so newly added preset benefits never collide.
  const usedBenefitIds = new Set<string>(data.benefits.map((b) => b.id));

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
      let existing: Benefit | undefined;
      let matchKind: MatchKind | null = null;
      for (const candidate of cardBenefits) {
        if (matchedBenefitIds.has(candidate.id)) {
          continue;
        }
        const kind = matchBenefitPreset(candidate, presetBenefit);
        if (kind) {
          existing = candidate;
          matchKind = kind;
          break;
        }
      }

      if (existing && matchKind) {
        matchedBenefitIds.add(existing.id);
        const { merged, anyChange, isSubstantiveChange } = mergeBenefitWithPreset(
          existing,
          presetBenefit,
          matchKind,
        );
        if (anyChange) {
          updatedByExistingId.set(existing.id, merged);
          anyStructuralChange = true;
          if (isSubstantiveChange) {
            updatedTitles.push(merged.title);
          }
        }
      } else if (!dismissedSet.has(presetBenefit.id)) {
        const snapshot = buildPresetSyncSnapshot(presetBenefit);
        const candidateId = createBenefitId(card.id, presetBenefit.id, newBenefitCounter++);
        const uniqueId = allocateUniqueBenefitId(candidateId, usedBenefitIds);
        newlyAddedForCard.push({
          id: uniqueId,
          cardId: card.id,
          title: presetBenefit.title,
          category: presetBenefit.category,
          amount: presetBenefit.amount,
          currency: presetBenefit.currency,
          frequency: presetBenefit.frequency,
          presetBenefitId: presetBenefit.id,
          ...(snapshot.notes ? { presetNotes: snapshot.notes } : {}),
          presetSyncedSnapshot: snapshot,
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
