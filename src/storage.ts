// Pages previews share the production origin. Keep their saved runs and UI
// preferences separate while preserving the existing main-site keys.
export function storageKey(key: string, path = location.pathname): string {
  const id = path.match(/\/pr\/(\d+)\//)?.[1];
  return id ? 'pr-' + id + ':' + key : key;
}
