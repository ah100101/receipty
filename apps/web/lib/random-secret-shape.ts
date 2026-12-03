// The shape of a secret from randomSecret in lib/secrets.ts: 43 URL-safe characters. This file imports
// nothing, so the browser can check a printed code before sending it, and scripts can load it directly.

export const randomSecretPattern = /^[A-Za-z0-9_-]{43}$/;

/** Whether a value has the shape of a secret from randomSecret, such as the one in a printed code. */
export const hasRandomSecretShape = (value: unknown): value is string =>
  typeof value === "string" && randomSecretPattern.test(value);
