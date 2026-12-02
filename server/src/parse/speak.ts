import type { League, ValidationResult } from '../types.ts';
import type { Suggestion } from '../suggest.ts';

/**
 * Builds the spoken reply from the engine's findings. It is assembled from
 * the engine's own sentences so the voice never states a rule the engine
 * didn't check.
 *
 * `withheld` is for a try at the daily challenge, where naming a fix would
 * hand over the answer.
 */
export function speak(result: ValidationResult, suggestions: Suggestion[], league: League, withheld = false): string {
  const parts: string[] = [];

  if (result.valid) {
    parts.push('That trade works.');
    for (const team of result.teams) {
      if (team.hardCapTriggered) {
        parts.push(
          `It would hard-cap the ${league.teams[team.teamId].name} at the ${team.hardCapTriggered} apron.`,
        );
      }
    }
    for (const issue of result.issues) parts.push(issue.message);
  } else {
    const violations = result.issues.filter((i) => i.severity === 'violation');
    parts.push("That trade doesn't work.");
    parts.push(...violations.slice(0, 3).map((i) => i.message));
    if (violations.length > 3) {
      const more = violations.length - 3;
      parts.push(more === 1 ? "There is one more problem." : `There are ${more} more problems.`);
    }

    if (withheld) {
      parts.push('No fixes on the daily challenge. This one is yours to work out.');
    } else if (suggestions.length === 1) {
      parts.push(`One fix: ${suggestions[0].description}`);
    } else if (suggestions.length > 1) {
      parts.push(`Two ways to fix it: ${suggestions[0].description} Or, ${suggestions[1].description}`);
    } else {
      parts.push("I couldn't find a small change that fixes it.");
    }
  }

  if (result.unchecked.length > 0) {
    const n = result.unchecked.length;
    parts.push(`I couldn't check ${n === 1 ? 'one thing' : `${n} things`} because I'm missing data.`);
  }
  return parts.join(' ');
}
