import type {
  GameCategory,
  GameModel,
  GameModelDefinition,
  GameModelParameters,
  GameRoundEvaluation,
} from './types';

const ROULETTE_RED_NUMBERS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

// --- 1. Crash Game Model (Aviator-style theoretical multiplier distribution) ---
export class CrashGameModel implements GameModel {
  readonly definition: GameModelDefinition = {
    id: 'crash-aviator-v1',
    name: 'Crash Multiplier Model (Synthetic Pareto-Inverse)',
    category: 'crash',
    version: '1.0.0',
    description:
      'Synthetic Aviator-style crash multiplier model using an inverse-uniform heavy-tailed distribution with configurable house edge and instant-bust probability. Not a replica of any proprietary operator.',
    houseEdge: 0.01,
    theoreticalRtp: 0.99,
    isSynthetic: true,
    parameters: {
      houseEdge: 0.01,
      maxMultiplier: 10000,
    },
    formulas: {
      winProbability: 'P(M >= t) = (1 - h) / t  for t >= 1.00',
      expectedValue: 'EV(t) = P(M >= t) * t - 1 = -h',
      payoutRule: 'If M >= t: net = stake * (t - 1); else: net = -stake',
    },
  };

  private resolveParams(params?: Partial<GameModelParameters>) {
    const houseEdge = Math.min(0.25, Math.max(0, params?.houseEdge ?? this.definition.houseEdge));
    const maxMultiplier = Math.max(2, params?.maxMultiplier ?? this.definition.parameters.maxMultiplier ?? 10000);
    return { houseEdge, maxMultiplier };
  }

  sampleOutcome(rng: () => number, params?: Partial<GameModelParameters>) {
    const { houseEdge, maxMultiplier } = this.resolveParams(params);
    const u = rng();
    if (u < houseEdge) {
      return { value: 1.0, label: '1.00x (Instant Bust)' };
    }
    const denom = Math.max(1e-9, 1 - u);
    const raw = (1 - houseEdge) / denom;
    const clamped = Math.min(maxMultiplier, Math.max(1.0, Math.floor(raw * 100) / 100));
    return {
      value: clamped,
      label: `${clamped.toFixed(2)}x`,
    };
  }

  evaluateRound(
    rng: () => number,
    targetMultiplier: number,
    params?: Partial<GameModelParameters>
  ): GameRoundEvaluation {
    const outcome = this.sampleOutcome(rng, params);
    return this.evaluateObservedOutcome(outcome.value, targetMultiplier, params);
  }

  evaluateObservedOutcome(
    observedValue: number,
    targetMultiplier: number,
    params?: Partial<GameModelParameters>
  ): GameRoundEvaluation {
    const target = Math.max(1.01, targetMultiplier);
    const theory = this.calculateTheoreticalMetrics(target, params);
    const won = observedValue >= target;
    return {
      outcomeValue: observedValue,
      outcomeLabel: `${observedValue.toFixed(2)}x`,
      won,
      grossMultiplier: won ? target : 0,
      winProbability: theory.winProbability,
      theoreticalEvPerUnit: theory.expectedValuePerUnit,
    };
  }

  calculateTheoreticalMetrics(targetMultiplier: number, params?: Partial<GameModelParameters>) {
    const { houseEdge, maxMultiplier } = this.resolveParams(params);
    const target = Math.min(maxMultiplier, Math.max(1.01, targetMultiplier));
    const winProbability = (1 - houseEdge) / target;
    const expectedValuePerUnit = winProbability * target - 1;
    const variancePerUnit = winProbability * Math.pow(target - 1, 2) + (1 - winProbability) * 1 - Math.pow(expectedValuePerUnit, 2);
    return {
      winProbability,
      payoutMultiplier: target,
      expectedValuePerUnit,
      houseEdge,
      theoreticalRtp: 1 + expectedValuePerUnit,
      variancePerUnit,
    };
  }
}

// --- 2. Roulette Game Model (European & American) ---
export class RouletteGameModel implements GameModel {
  readonly definition: GameModelDefinition = {
    id: 'roulette-wheel-v1',
    name: 'Roulette Wheel Model (European / American)',
    category: 'roulette',
    version: '1.0.0',
    description:
      'Discrete uniform pocket wheel supporting single-zero European (37 pockets, 2.70% edge) and double-zero American (38 pockets, 5.26% edge) configurations.',
    houseEdge: 1 / 37,
    theoreticalRtp: 36 / 37,
    isSynthetic: true,
    parameters: {
      houseEdge: 1 / 37,
      wheelType: 'european',
      rouletteBetType: 'red_black',
    },
    formulas: {
      winProbability: 'P(win) = k / N  (N=37 European, N=38 American)',
      expectedValue: 'EV = (k / N) * payout - 1 = -1/37 (-2.70%) or -2/38 (-5.26%)',
      payoutRule: 'Red/Black & Even/Odd: 2x | Dozen: 3x | Straight: 36x',
    },
  };

  private resolveConfig(params?: Partial<GameModelParameters>) {
    const wheelType = params?.wheelType ?? 'european';
    const betType = params?.rouletteBetType ?? 'red_black';
    const pockets = wheelType === 'american' ? 38 : 37;
    const betSpecs = {
      red_black: { winners: 18, payout: 2 },
      even_odd: { winners: 18, payout: 2 },
      dozen: { winners: 12, payout: 3 },
      straight: { winners: 1, payout: 36 },
    } as const;
    return { wheelType, betType, pockets, ...betSpecs[betType] };
  }

  sampleOutcome(rng: () => number, params?: Partial<GameModelParameters>) {
    const { pockets } = this.resolveConfig(params);
    const pocket = Math.floor(rng() * pockets);
    const label =
      pocket === 37
        ? '00 (Green)'
        : pocket === 0
          ? '0 (Green)'
          : ROULETTE_RED_NUMBERS.has(pocket)
            ? `${pocket} (Red)`
            : `${pocket} (Black)`;
    return { value: pocket, label };
  }

  evaluateRound(
    rng: () => number,
    targetMultiplier: number,
    params?: Partial<GameModelParameters>
  ): GameRoundEvaluation {
    const outcome = this.sampleOutcome(rng, params);
    return this.evaluateObservedOutcome(outcome.value, targetMultiplier, params);
  }

  evaluateObservedOutcome(
    observedValue: number,
    _targetMultiplier: number,
    params?: Partial<GameModelParameters>
  ): GameRoundEvaluation {
    const { betType, payout } = this.resolveConfig(params);
    const pocket = Math.round(observedValue);
    let won = false;
    if (betType === 'red_black') {
      won = ROULETTE_RED_NUMBERS.has(pocket);
    } else if (betType === 'even_odd') {
      won = pocket >= 1 && pocket <= 36 && pocket % 2 === 0;
    } else if (betType === 'dozen') {
      won = pocket >= 1 && pocket <= 12;
    } else {
      won = pocket === 7;
    }
    const theory = this.calculateTheoreticalMetrics(payout, params);
    const label =
      pocket === 37
        ? '00 (Green)'
        : pocket === 0
          ? '0 (Green)'
          : ROULETTE_RED_NUMBERS.has(pocket)
            ? `${pocket} (Red)`
            : `${pocket} (Black)`;
    return {
      outcomeValue: pocket,
      outcomeLabel: label,
      won,
      grossMultiplier: won ? payout : 0,
      winProbability: theory.winProbability,
      theoreticalEvPerUnit: theory.expectedValuePerUnit,
    };
  }

  calculateTheoreticalMetrics(_targetMultiplier: number, params?: Partial<GameModelParameters>) {
    const { pockets, winners, payout } = this.resolveConfig(params);
    const winProbability = winners / pockets;
    const expectedValuePerUnit = winProbability * payout - 1;
    const houseEdge = -expectedValuePerUnit;
    const variancePerUnit =
      winProbability * Math.pow(payout - 1, 2) + (1 - winProbability) * 1 - Math.pow(expectedValuePerUnit, 2);
    return {
      winProbability,
      payoutMultiplier: payout,
      expectedValuePerUnit,
      houseEdge,
      theoreticalRtp: 1 + expectedValuePerUnit,
      variancePerUnit,
    };
  }
}

// --- 3. Dice Game Model (Over/Under threshold) ---
export class DiceGameModel implements GameModel {
  readonly definition: GameModelDefinition = {
    id: 'dice-over-under-v1',
    name: 'Dice Threshold Model (0.00 - 99.99)',
    category: 'dice',
    version: '1.0.0',
    description:
      'Discrete 10,000-step uniform dice roll model with configurable Over/Under threshold and house edge.',
    houseEdge: 0.01,
    theoreticalRtp: 0.99,
    isSynthetic: true,
    parameters: {
      houseEdge: 0.01,
      diceDirection: 'under',
      diceTarget: 49.5,
    },
    formulas: {
      winProbability: 'Under: P = floor(T*100)/10000 | Over: P = (9999 - floor(T*100))/10000',
      expectedValue: 'EV = P * ((1 - h) / P) - 1 = -h',
      payoutRule: 'Payout Multiplier = (1 - h) / P(win)',
    },
  };

  private resolveParams(params?: Partial<GameModelParameters>, targetMultiplier?: number) {
    const houseEdge = Math.min(0.25, Math.max(0, params?.houseEdge ?? 0.01));
    const direction = params?.diceDirection ?? 'under';
    let target = params?.diceTarget;
    if (target === undefined && targetMultiplier && targetMultiplier >= 1.02) {
      const impliedProb = Math.min(0.98, Math.max(0.01, (1 - houseEdge) / targetMultiplier));
      target = direction === 'under' ? impliedProb * 100 : 99.99 - impliedProb * 100;
    }
    const rawTarget = target ?? 49.5;
    const clampedTarget = Math.min(98.99, Math.max(1.0, rawTarget));
    return { houseEdge, direction, target: Number(clampedTarget.toFixed(2)) };
  }

  sampleOutcome(rng: () => number, _params?: Partial<GameModelParameters>) {
    const rollStep = Math.floor(rng() * 10000);
    const val = Number((rollStep / 100).toFixed(2));
    return { value: val, label: val.toFixed(2) };
  }

  evaluateRound(
    rng: () => number,
    targetMultiplier: number,
    params?: Partial<GameModelParameters>
  ): GameRoundEvaluation {
    const outcome = this.sampleOutcome(rng, params);
    return this.evaluateObservedOutcome(outcome.value, targetMultiplier, params);
  }

  evaluateObservedOutcome(
    observedValue: number,
    targetMultiplier: number,
    params?: Partial<GameModelParameters>
  ): GameRoundEvaluation {
    const { direction, target } = this.resolveParams(params, targetMultiplier);
    const theory = this.calculateTheoreticalMetrics(targetMultiplier, params);
    const obsStep = Math.round(observedValue * 100);
    const targetStep = Math.round(target * 100);
    const won = direction === 'under' ? obsStep < targetStep : obsStep > targetStep;
    return {
      outcomeValue: observedValue,
      outcomeLabel: `${observedValue.toFixed(2)} (${direction} ${target.toFixed(2)})`,
      won,
      grossMultiplier: won ? theory.payoutMultiplier : 0,
      winProbability: theory.winProbability,
      theoreticalEvPerUnit: theory.expectedValuePerUnit,
    };
  }

  calculateTheoreticalMetrics(targetMultiplier: number, params?: Partial<GameModelParameters>) {
    const { houseEdge, direction, target } = this.resolveParams(params, targetMultiplier);
    const targetStep = Math.round(target * 100);
    const winProbability =
      direction === 'under' ? Math.max(0.0001, targetStep / 10000) : Math.max(0.0001, (9999 - targetStep) / 10000);
    const payoutMultiplier = Number(((1 - houseEdge) / winProbability).toFixed(4));
    const expectedValuePerUnit = winProbability * payoutMultiplier - 1;
    const variancePerUnit =
      winProbability * Math.pow(payoutMultiplier - 1, 2) +
      (1 - winProbability) * 1 -
      Math.pow(expectedValuePerUnit, 2);
    return {
      winProbability,
      payoutMultiplier,
      expectedValuePerUnit,
      houseEdge: -expectedValuePerUnit,
      theoreticalRtp: 1 + expectedValuePerUnit,
      variancePerUnit,
    };
  }
}

// --- 4. Slots Game Model (Configurable weighted reels & exact paytable RTP) ---
interface SlotSymbol {
  code: string;
  weight: number;
  threeKindPayout: number;
}

const SLOT_SYMBOLS: SlotSymbol[] = [
  { code: 'CHR', weight: 42, threeKindPayout: 3.0 },
  { code: 'LEM', weight: 26, threeKindPayout: 6.0 },
  { code: 'BEL', weight: 18, threeKindPayout: 12.0 },
  { code: 'DIA', weight: 10, threeKindPayout: 32.0 },
  { code: 'SEV', weight: 4, threeKindPayout: 140.0 },
];

export class SlotsGameModel implements GameModel {
  readonly definition: GameModelDefinition = {
    id: 'slots-reel-v1',
    name: 'Weighted Reel Slots Model (3-Reel / 5-Reel)',
    category: 'slots',
    version: '1.0.0',
    description:
      'Configurable weighted-symbol slot machine model computing exact combinatorial hit frequency, RTP, and volatility from the symbol paytable.',
    houseEdge: 0.04,
    theoreticalRtp: 0.96,
    isSynthetic: true,
    parameters: {
      houseEdge: 0.04,
      reelCount: 3,
    },
    formulas: {
      winProbability: 'Hit Freq = Sum P(winning symbol combinations)',
      expectedValue: 'EV = Sum [P(combo) * payout(combo)] - 1',
      payoutRule: '3-of-a-kind paytable + 2x Cherry partial match (1.05x) scaled to target RTP',
    },
  };

  private computeExactPaytableStats(houseEdge: number, reelCount: 3 | 5 = 3) {
    const totalW = SLOT_SYMBOLS.reduce((acc, s) => acc + s.weight, 0);
    let rawHitProb = 0;
    let rawRtp = 0;
    for (const s of SLOT_SYMBOLS) {
      const p = s.weight / totalW;
      const p3 = Math.pow(p, 3);
      rawHitProb += p3;
      if (reelCount === 5) {
        const p5 = Math.pow(p, 5);
        const p3Only = p3 - p5;
        rawRtp += p3Only * s.threeKindPayout + p5 * s.threeKindPayout * 1.5;
      } else {
        rawRtp += p3 * s.threeKindPayout;
      }
    }
    const pChr = SLOT_SYMBOLS[0].weight / totalW;
    const pTwoChr = 3 * Math.pow(pChr, 2) * (1 - pChr);
    const twoChrRawPay = 1.05;
    rawHitProb += pTwoChr;
    rawRtp += pTwoChr * twoChrRawPay;

    const targetRtp = Math.max(0.5, 1 - houseEdge);
    const scale = targetRtp / rawRtp;
    const twoChrPay = Number((twoChrRawPay * scale).toFixed(4));
    const threeKindPayouts = new Map<string, number>();
    const fiveKindPayouts = new Map<string, number>();
    for (const s of SLOT_SYMBOLS) {
      const p3Pay = Number((s.threeKindPayout * scale).toFixed(4));
      threeKindPayouts.set(s.code, p3Pay);
      fiveKindPayouts.set(s.code, Number((s.threeKindPayout * scale * 1.5).toFixed(4)));
    }

    return {
      totalW,
      rawHitProb,
      scale,
      twoChrPay,
      threeKindPayouts,
      fiveKindPayouts,
    };
  }

  private pickSymbol(rng: () => number, totalW: number): SlotSymbol {
    let roll = rng() * totalW;
    for (const s of SLOT_SYMBOLS) {
      roll -= s.weight;
      if (roll <= 0) return s;
    }
    return SLOT_SYMBOLS[0];
  }

  sampleOutcome(rng: () => number, params?: Partial<GameModelParameters>) {
    const houseEdge = Math.min(0.25, Math.max(0, params?.houseEdge ?? 0.04));
    const reelCount: 3 | 5 = params?.reelCount === 5 ? 5 : 3;
    const { totalW, twoChrPay, threeKindPayouts, fiveKindPayouts } = this.computeExactPaytableStats(
      houseEdge,
      reelCount
    );
    const reels: SlotSymbol[] = [];
    for (let i = 0; i < reelCount; i++) {
      reels.push(this.pickSymbol(rng, totalW));
    }
    const [r0, r1, r2] = reels;
    let payout = 0;
    if (r0.code === r1.code && r1.code === r2.code) {
      if (reelCount === 5 && reels[3].code === r0.code && reels[4].code === r0.code) {
        payout = fiveKindPayouts.get(r0.code) ?? 0;
      } else {
        payout = threeKindPayouts.get(r0.code) ?? 0;
      }
    } else {
      const chrCount = [r0, r1, r2].filter((r) => r.code === 'CHR').length;
      if (chrCount === 2) {
        payout = twoChrPay;
      }
    }
    return {
      value: payout,
      label: `${reels.map((r) => r.code).join('-')} (${payout.toFixed(2)}x)`,
    };
  }

  evaluateRound(
    rng: () => number,
    _targetMultiplier: number,
    params?: Partial<GameModelParameters>
  ): GameRoundEvaluation {
    const outcome = this.sampleOutcome(rng, params);
    return this.evaluateObservedOutcome(outcome.value, _targetMultiplier, params);
  }

  evaluateObservedOutcome(
    observedValue: number,
    _targetMultiplier: number,
    params?: Partial<GameModelParameters>
  ): GameRoundEvaluation {
    const theory = this.calculateTheoreticalMetrics(1, params);
    const won = observedValue > 0;
    return {
      outcomeValue: observedValue,
      outcomeLabel: `${observedValue.toFixed(2)}x`,
      won,
      grossMultiplier: observedValue,
      winProbability: theory.winProbability,
      theoreticalEvPerUnit: theory.expectedValuePerUnit,
    };
  }

  calculateTheoreticalMetrics(_targetMultiplier: number, params?: Partial<GameModelParameters>) {
    const houseEdge = Math.min(0.25, Math.max(0, params?.houseEdge ?? 0.04));
    const reelCount: 3 | 5 = params?.reelCount === 5 ? 5 : 3;
    const { rawHitProb, twoChrPay, totalW, threeKindPayouts, fiveKindPayouts } =
      this.computeExactPaytableStats(houseEdge, reelCount);

    let expectedRtp = 0;
    let secondMoment = 0;
    for (const s of SLOT_SYMBOLS) {
      const p = s.weight / totalW;
      const p3 = Math.pow(p, 3);
      const p3Pay = threeKindPayouts.get(s.code) ?? 0;
      if (reelCount === 5) {
        const p5 = Math.pow(p, 5);
        const p3Only = p3 - p5;
        const p5Pay = fiveKindPayouts.get(s.code) ?? 0;
        expectedRtp += p3Only * p3Pay + p5 * p5Pay;
        secondMoment += p3Only * Math.pow(p3Pay - 1, 2) + p5 * Math.pow(p5Pay - 1, 2);
      } else {
        expectedRtp += p3 * p3Pay;
        secondMoment += p3 * Math.pow(p3Pay - 1, 2);
      }
    }
    const pChr = SLOT_SYMBOLS[0].weight / totalW;
    const pTwoChr = 3 * Math.pow(pChr, 2) * (1 - pChr);
    expectedRtp += pTwoChr * twoChrPay;
    secondMoment += pTwoChr * Math.pow(twoChrPay - 1, 2);
    secondMoment += (1 - rawHitProb) * 1;

    const expectedValuePerUnit = expectedRtp - 1;
    const variancePerUnit = secondMoment - Math.pow(expectedValuePerUnit, 2);
    return {
      winProbability: rawHitProb,
      payoutMultiplier: expectedRtp / rawHitProb,
      expectedValuePerUnit,
      houseEdge: -expectedValuePerUnit,
      theoreticalRtp: expectedRtp,
      variancePerUnit,
    };
  }
}

// --- 5. Card Game Model (Finite-Deck Conditional High-Card Research) ---
export class CardGameModel implements GameModel {
  readonly definition: GameModelDefinition = {
    id: 'cards-shoe-v1',
    name: 'Finite-Deck Conditional Card Model',
    category: 'cards',
    version: '1.0.0',
    description:
      'Configurable multi-deck (1-8 decks) finite-shoe card model evaluating conditional probability without replacement against a target rank.',
    houseEdge: 0.02,
    theoreticalRtp: 0.98,
    isSynthetic: true,
    parameters: {
      houseEdge: 0.02,
      deckCount: 1,
      cardTargetRank: 8, // Beat rank 8 (9..Ace win)
    },
    formulas: {
      winProbability: 'P(rank > T | shoe) = remainingWinningCards / remainingTotalCards',
      expectedValue: 'EV = P(win) * payout - 1 = -h',
      payoutRule: 'Draws 2 cards without replacement; conditional odds adjust payout',
    },
  };

  private resolveParams(params?: Partial<GameModelParameters>) {
    const houseEdge = Math.min(0.25, Math.max(0, params?.houseEdge ?? 0.02));
    const deckCount = Math.min(8, Math.max(1, Math.round(params?.deckCount ?? 1)));
    const targetRank = Math.min(13, Math.max(2, Math.round(params?.cardTargetRank ?? 8)));
    return { houseEdge, deckCount, targetRank };
  }

  sampleOutcome(rng: () => number, params?: Partial<GameModelParameters>) {
    const { deckCount } = this.resolveParams(params);
    const totalCards = 52 * deckCount;
    // Draw burn card + player card without replacement
    const idx1 = Math.floor(rng() * totalCards);
    let idx2 = Math.floor(rng() * (totalCards - 1));
    if (idx2 >= idx1) idx2 += 1;
    const rank1 = (idx1 % 13) + 2;
    const rank2 = (idx2 % 13) + 2;
    const rankNames: Record<number, string> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
    const r1Label = rankNames[rank1] ?? String(rank1);
    const r2Label = rankNames[rank2] ?? String(rank2);
    return {
      value: rank2,
      label: `${r2Label} (burn ${r1Label})`,
    };
  }

  evaluateRound(
    rng: () => number,
    targetMultiplier: number,
    params?: Partial<GameModelParameters>
  ): GameRoundEvaluation {
    const outcome = this.sampleOutcome(rng, params);
    return this.evaluateObservedOutcome(outcome.value, targetMultiplier, params);
  }

  evaluateObservedOutcome(
    observedValue: number,
    targetMultiplier: number,
    params?: Partial<GameModelParameters>
  ): GameRoundEvaluation {
    const { targetRank } = this.resolveParams(params);
    const theory = this.calculateTheoreticalMetrics(targetMultiplier, params);
    const won = observedValue > targetRank;
    return {
      outcomeValue: observedValue,
      outcomeLabel: `Rank ${observedValue} (vs >${targetRank})`,
      won,
      grossMultiplier: won ? theory.payoutMultiplier : 0,
      winProbability: theory.winProbability,
      theoreticalEvPerUnit: theory.expectedValuePerUnit,
    };
  }

  calculateTheoreticalMetrics(_targetMultiplier: number, params?: Partial<GameModelParameters>) {
    const { houseEdge, targetRank } = this.resolveParams(params);
    const winningRanks = 14 - targetRank; // Ranks strictly greater than targetRank up to Ace(14)
    const winProbability = winningRanks / 13;
    const payoutMultiplier = Number(((1 - houseEdge) / winProbability).toFixed(4));
    const expectedValuePerUnit = winProbability * payoutMultiplier - 1;
    const variancePerUnit =
      winProbability * Math.pow(payoutMultiplier - 1, 2) +
      (1 - winProbability) * 1 -
      Math.pow(expectedValuePerUnit, 2);
    return {
      winProbability,
      payoutMultiplier,
      expectedValuePerUnit,
      houseEdge: -expectedValuePerUnit,
      theoreticalRtp: 1 + expectedValuePerUnit,
      variancePerUnit,
    };
  }
}

export const GAME_MODELS: Record<GameCategory, GameModel> = {
  crash: new CrashGameModel(),
  roulette: new RouletteGameModel(),
  dice: new DiceGameModel(),
  slots: new SlotsGameModel(),
  cards: new CardGameModel(),
};

export function getGameModel(category: GameCategory): GameModel {
  return GAME_MODELS[category];
}

export function getAllGameDefinitions(): GameModelDefinition[] {
  return Object.values(GAME_MODELS).map((m) => m.definition);
}
