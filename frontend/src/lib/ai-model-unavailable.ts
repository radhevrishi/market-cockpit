export function isUnavailableAiModel(status: number, message: string, code = ''): boolean {
  if (![400, 403, 404].includes(status)) return false;
  return /^model_(?:not_found|deprecated|unavailable)$/.test(code)
    || /\bmodel\b[^\n]*\b(?:has been deprecated|is deprecated|is no longer available|does not exist|not found|does not have access|do not have access|is unsupported|is unknown)\b/i.test(message);
}
