export interface DiceRollResult {
  normalizedExpr: string;
  count: number;
  sides: number;
  rolls: number[];
  keptRolls: number[];
  droppedRolls: number[];
  modifier: number;
  total: number;
  comparison?: {
    operator: "<=" | ">=" | "<" | ">";
    target: number;
    success: boolean;
  };
  special?: "critical" | "fumble";
}

const DICE_REGEX =
  /^(\d*)d(\d+)(?:(kh|kl)(\d+))?([+-]\d+)?(?:(<=|>=|<|>)(\d+))?$/i;

export function rollDiceExpression(
  rawExpr: string,
  rng: () => number = Math.random,
): DiceRollResult | null {
  const compact = rawExpr.replace(/\s+/g, "").toLowerCase();
  if (!compact) return null;

  const match = DICE_REGEX.exec(compact);
  if (!match) return null;

  const count = match[1] ? Number(match[1]) : 1;
  const sides = Number(match[2]);
  const keepMode = match[3] as "kh" | "kl" | undefined;
  const keepCount = match[4] ? Number(match[4]) : undefined;
  const modifier = match[5] ? Number(match[5]) : 0;
  const compOp = match[6] as "<=" | ">=" | "<" | ">" | undefined;
  const compTarget = match[7] !== undefined ? Number(match[7]) : undefined;

  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 100 ||
    !Number.isInteger(sides) ||
    sides < 2 ||
    sides > 1000
  ) {
    return null;
  }

  if (
    keepMode &&
    (keepCount === undefined ||
      !Number.isInteger(keepCount) ||
      keepCount < 1 ||
      keepCount > count)
  ) {
    return null;
  }

  const rolls: number[] = [];
  for (let i = 0; i < count; i++) {
    const val = Math.floor(Math.max(0, Math.min(0.999999999, rng())) * sides) + 1;
    rolls.push(val);
  }

  let keptRolls = [...rolls];
  let droppedRolls: number[] = [];

  if (keepMode && keepCount !== undefined && keepCount < count) {
    const indexed = rolls.map((value, idx) => ({ value, idx }));
    indexed.sort((a, b) =>
      keepMode === "kh" ? b.value - a.value : a.value - b.value,
    );
    const keepIdxSet = new Set(indexed.slice(0, keepCount).map((x) => x.idx));
    keptRolls = [];
    droppedRolls = [];
    for (let i = 0; i < rolls.length; i++) {
      if (keepIdxSet.has(i)) keptRolls.push(rolls[i]);
      else droppedRolls.push(rolls[i]);
    }
  }

  const sum = keptRolls.reduce((acc, v) => acc + v, 0);
  const total = sum + modifier;

  let comparison: DiceRollResult["comparison"];
  if (compOp && compTarget !== undefined) {
    const success =
      compOp === "<="
        ? total <= compTarget
        : compOp === ">="
          ? total >= compTarget
          : compOp === "<"
            ? total < compTarget
            : total > compTarget;
    comparison = { operator: compOp, target: compTarget, success };
  }

  let special: DiceRollResult["special"];
  if (count === 1 && sides === 20) {
    if (rolls[0] === 20) special = "critical";
    else if (rolls[0] === 1) special = "fumble";
  } else if (count === 1 && sides === 100 && compOp === "<=") {
    if (rolls[0] <= 5) special = "critical";
    else if (rolls[0] >= 96) special = "fumble";
  }

  const modStr =
    modifier > 0 ? `+${modifier}` : modifier < 0 ? `${modifier}` : "";
  const keepStr = keepMode && keepCount ? `${keepMode}${keepCount}` : "";
  const compStr =
    compOp && compTarget !== undefined ? `${compOp}${compTarget}` : "";

  return {
    normalizedExpr: `${count}d${sides}${keepStr}${modStr}${compStr}`,
    count,
    sides,
    rolls,
    keptRolls,
    droppedRolls,
    modifier,
    total,
    comparison,
    special,
  };
}

export function parseMemberList(raw: string): string[] {
  const tokens = raw
    .split(/[\s,、，\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return [...new Set(tokens)];
}

export function shuffleItems<T>(
  items: readonly T[],
  rng: () => number = Math.random,
): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.max(0, Math.min(0.999999999, rng())) * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function splitIntoTeams(
  members: readonly string[],
  teamCount: number,
  rng: () => number = Math.random,
): string[][] {
  const safeTeamCount = Math.max(2, Math.min(10, Math.floor(teamCount)));
  const shuffled = shuffleItems(members, rng);
  const teams: string[][] = Array.from({ length: safeTeamCount }, () => []);
  for (let i = 0; i < shuffled.length; i++) {
    teams[i % safeTeamCount].push(shuffled[i]);
  }
  return teams;
}
