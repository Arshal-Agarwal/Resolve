const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1"]);
const LOCAL_PREVIEW_ROUTES = new Set(["/admin-demo", "/soc", "/health"]);

export function isLocalDashboardPreview(
  pathname: string,
  hostname: string,
  isDevelopment: boolean,
): boolean {
  return isDevelopment && LOCAL_PREVIEW_ROUTES.has(pathname) && LOCAL_HOSTNAMES.has(hostname);
}
