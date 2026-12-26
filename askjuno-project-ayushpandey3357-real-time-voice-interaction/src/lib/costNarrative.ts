// ============================================================================
// ASK JUNO — optional AI wording for the budget read
// ============================================================================
// No hardcoded cost figures are sent to the AI service. The structured budget
// card now comes from live API data, so this helper returns null and the
// deterministic wording from buildBudgetBreakdownCard is used.
// ============================================================================

import type { StudentProfile } from '../types';

export async function fetchBudgetNarrative(
  _profile: StudentProfile,
  _budgetINR: number,
): Promise<string | null> {
  return null;
}
