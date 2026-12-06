const LOCAL_DEVELOPMENT_ORIGINS = ['http://localhost:5173'];

export function getAllowedOrigins(
  env: NodeJS.ProcessEnv = process.env,
): Set<string> {
  const configuredOrigins = env.CLIENT_ALLOWED_ORIGINS;
  if (!configuredOrigins) {
    if (env.NODE_ENV === 'production') {
      throw new Error('CLIENT_ALLOWED_ORIGINS must be configured in production.');
    }
    return new Set(LOCAL_DEVELOPMENT_ORIGINS);
  }

  const origins = configuredOrigins.split(',').map((origin) => origin.trim());
  if (origins.some((origin) => origin.length === 0)) {
    throw new Error('CLIENT_ALLOWED_ORIGINS must be a comma-separated origin list.');
  }

  const validatedOrigins = origins.map((origin) => {
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      throw new Error('CLIENT_ALLOWED_ORIGINS contains an invalid URL.');
    }
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.origin !== origin ||
      parsed.username.length > 0 ||
      parsed.password.length > 0
    ) {
      throw new Error('CLIENT_ALLOWED_ORIGINS must contain exact HTTP(S) origins.');
    }
    return parsed.origin;
  });

  return new Set(validatedOrigins);
}
