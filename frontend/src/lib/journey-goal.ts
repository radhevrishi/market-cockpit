export interface JourneyGoal {
  startingCr: number;
  targetCr: number;
  cagrPct: number;
  startYear: number;
}

export function compound(start: number, cagrPct: number, years: number): number {
  return start * (1 + cagrPct / 100) ** years;
}

export function projectJourneyGoal(goal: JourneyGoal) {
  const multiple = goal.targetCr / goal.startingCr;
  const years = Math.log(multiple) / Math.log1p(goal.cagrPct / 100);
  if (!Number.isFinite(years) || years <= 0 || years > 100) return null;
  const fullYears = Math.ceil(years - 1e-10);
  const milestones = Array.from({ length: fullYears + 1 }, (_, year) => ({
    year,
    calendarYear: goal.startYear + year,
    capitalCr: compound(goal.startingCr, goal.cagrPct, year),
  }));
  return { multiple, returnPct: (multiple - 1) * 100, years, milestones, final: milestones[fullYears] };
}

export function parseJourneyGoal(raw: string | undefined): JourneyGoal | null {
  if (!raw) return null;
  try {
    const goal = JSON.parse(raw) as Partial<JourneyGoal> | null;
    if (!goal || typeof goal.startingCr !== 'number' || typeof goal.targetCr !== 'number'
      || typeof goal.cagrPct !== 'number' || typeof goal.startYear !== 'number') return null;
    const { startingCr, targetCr, cagrPct, startYear } = goal as JourneyGoal;
    if (![startingCr, targetCr, cagrPct, startYear].every(Number.isFinite)
      || startingCr <= 0 || targetCr <= startingCr || cagrPct <= 0 || cagrPct > 100
      || !Number.isInteger(startYear) || startYear < 1900 || startYear > 2200) return null;
    const value = { startingCr, targetCr, cagrPct, startYear };
    return projectJourneyGoal(value) ? value : null;
  } catch {
    return null;
  }
}
