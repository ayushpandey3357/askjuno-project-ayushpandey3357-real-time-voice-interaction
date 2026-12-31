export interface SpokenChoice {
  label: string;
  value: string;
}

function normalizeSpokenText(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function includesPhrase(text: string, phrase: string): boolean {
  return ` ${text} `.includes(` ${phrase} `);
}

export function matchSpokenChoices<T extends SpokenChoice>(
  transcript: string,
  choices: T[],
): T[] {
  const normalizedTranscript = normalizeSpokenText(transcript);
  if (!normalizedTranscript) return [];

  return choices.filter((choice) => {
    const phrases = [choice.label, choice.value]
      .map(normalizeSpokenText)
      .filter(Boolean);
    return phrases.some((phrase) => includesPhrase(normalizedTranscript, phrase));
  });
}

export function matchSpokenChoice<T extends SpokenChoice>(
  transcript: string,
  choices: T[],
): T | null {
  const matches = matchSpokenChoices(transcript, choices);
  return matches.length === 1 ? matches[0] : null;
}

/**
 * Exact label/value match, punctuation and casing ignored.
 *
 * The phrase matcher above is deliberately conservative: "both india and
 * abroad" also contains "india" and "abroad", so it reads as ambiguous. When
 * someone types or says a whole option verbatim there is nothing to guess, so
 * callers try this first and only then fall back to phrase matching.
 */
export function matchExactChoice<T extends SpokenChoice>(
  transcript: string,
  choices: T[],
): T | null {
  const normalizedTranscript = normalizeSpokenText(transcript);
  if (!normalizedTranscript) return null;
  return (
    choices.find((choice) => {
      const label = normalizeSpokenText(choice.label);
      const value = normalizeSpokenText(choice.value);
      return label === normalizedTranscript || value === normalizedTranscript;
    }) ?? null
  );
}
