import { ReactionStatus } from "../types";

export interface TickObservation {
  timestamp: number;
  price: number;
}

export interface ReactionConfig {
  t0Price: number;              // Price at exact news release timestamp
  signalDirection: "BUY" | "SELL" | "WAIT";
  pipSize: number;              // 0.1 for XAUUSD, 0.0001 for EURUSD
  confirmationThresholdPips: number; // e.g. 25 pips
  rejectionThresholdPips: number;    // e.g. -20 pips
  reactionWindowMinutes: number;    // typically 15 to 30 mins
  releaseTimeUtc: string;
}

export interface ReactionEvaluation {
  status: ReactionStatus;
  netPips: number;
  confidence: number;          // 0.0 - 1.0
  isFinal: boolean;
  finalAt: string | null;
}

/**
 * Calculates live post-news reaction metrics as price ticks stream in.
 */
export function evaluateLiveReaction(
  currentPrice: number,
  config: ReactionConfig,
  currentHigh: number,
  currentLow: number
): ReactionEvaluation {
  const isBuy = config.signalDirection === "BUY";
  const isSell = config.signalDirection === "SELL";

  if (!isBuy && !isSell) {
    return {
      status: "CHOPPY",
      netPips: 0,
      confidence: 0,
      isFinal: false,
      finalAt: null
    };
  }

  // Calculate raw pip displacement in the direction of the signal
  const rawDiff = currentPrice - config.t0Price;
  const netPips = (isBuy ? rawDiff : -rawDiff) / config.pipSize;

  // Max favorable excursion (MFE) vs adverse excursion (MAE)
  const maxFavorablePips = (isBuy ? (currentHigh - config.t0Price) : (config.t0Price - currentLow)) / config.pipSize;
  const maxAdversePips = (isBuy ? (config.t0Price - currentLow) : (currentHigh - config.t0Price)) / config.pipSize;

  const elapsedMs = Date.now() - new Date(config.releaseTimeUtc).getTime();
  const windowMs = config.reactionWindowMinutes * 60 * 1000;
  const isFinal = elapsedMs >= windowMs;

  let status: ReactionStatus = "PENDING";
  let confidence = 0.5;

  // Whipsaw detection (high in both directions)
  if (maxFavorablePips > 15 && maxAdversePips > 15 && Math.abs(netPips) < 10) {
    status = "CHOPPY";
    confidence = 0.4;
  }
  // Initial spike followed by total failure
  else if (maxFavorablePips > config.confirmationThresholdPips * 0.7 && netPips < -5) {
    status = "FLIPPED";
    confidence = 0.8;
  }
  // Confirmed momentum in signal direction
  else if (netPips >= config.confirmationThresholdPips) {
    status = "CONFIRMED";
    confidence = Math.min(0.98, 0.7 + (netPips / (config.confirmationThresholdPips * 2)) * 0.28);
  }
  // Immediate move against signal
  else if (netPips <= config.rejectionThresholdPips) {
    status = "REJECTED";
    confidence = 0.85;
  } else {
    status = "PENDING";
    confidence = 0.5;
  }

  return {
    status,
    netPips: Math.round(netPips * 10) / 10,
    confidence,
    isFinal,
    finalAt: isFinal ? new Date().toISOString() : null
  };
}
