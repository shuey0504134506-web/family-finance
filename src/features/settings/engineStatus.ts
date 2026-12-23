export type EngineStatus = { providers: string[]; revision: number };

/** A missing or legacy status must not crash consumers or invent a write revision. */
export function readEngineStatus(data: unknown): EngineStatus | null {
  if (!data || typeof data !== 'object' || !('personal' in data) || data.personal !== true) {
    return { providers: [], revision: 0 };
  }
  if (!('providers' in data) || !Array.isArray(data.providers) ||
      !data.providers.every(provider => typeof provider === 'string') ||
      !('revision' in data) || typeof data.revision !== 'number' ||
      !Number.isSafeInteger(data.revision) || data.revision < 0) {
    return null;
  }
  return { providers: [...data.providers], revision: data.revision };
}
