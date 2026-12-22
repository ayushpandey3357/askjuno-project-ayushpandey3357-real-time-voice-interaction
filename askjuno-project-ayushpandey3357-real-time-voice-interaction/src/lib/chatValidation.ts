export function isErrorVisibleForMessage(
  error: string,
  messageId: number,
  activeQuestionId: number | null,
): boolean {
  return Boolean(error) && messageId === activeQuestionId;
}
