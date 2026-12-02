export function isLocalAccount(user: { uid: string }): boolean {
  return (user as { offlineOnly?: boolean }).offlineOnly === true;
}
