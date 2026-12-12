export function canAccessPlatformAdmin({
  isPlatformAdmin,
  canViewDashboard,
  canViewModule = true,
}: {
  isPlatformAdmin: boolean;
  canViewDashboard: boolean;
  canViewModule?: boolean;
}): boolean {
  return isPlatformAdmin && canViewDashboard && canViewModule;
}
