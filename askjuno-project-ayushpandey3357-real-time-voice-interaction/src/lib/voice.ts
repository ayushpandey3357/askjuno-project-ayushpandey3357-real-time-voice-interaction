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
