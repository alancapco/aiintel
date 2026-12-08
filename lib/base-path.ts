/** App base path for reverse-proxy mounts such as /ainews. Empty locally. */
export function getBasePath() {
  const value = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  if (!value || value === "/") return "";
  return value.endsWith("/") ? value.slice(0, -1) : value;
}

/** Prefix an app-absolute path (/editions/current) with the configured basePath. */
export function withBasePath(path: string) {
  const base = getBasePath();
  if (!path.startsWith("/")) return `${base}/${path}`;
  return `${base}${path}` || path;
}

/** Prefix API paths so browser fetches stay under the mounted basePath. */
export function apiUrl(path: string) {
  return withBasePath(path.startsWith("/") ? path : `/${path}`);
}
