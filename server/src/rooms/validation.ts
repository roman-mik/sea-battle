const MAX_DISPLAY_NAME_LENGTH = 255;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateDisplayName(
  value: unknown,
):
  | { valid: true; displayName: string }
  | { valid: false; message: string } {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return { valid: false, message: 'Must be a non-empty string.' };
  }

  const displayName = value.trim();
  if (displayName.length > MAX_DISPLAY_NAME_LENGTH) {
    return {
      valid: false,
      message: `Must be ${MAX_DISPLAY_NAME_LENGTH} characters or fewer.`,
    };
  }

  return { valid: true, displayName };
}
