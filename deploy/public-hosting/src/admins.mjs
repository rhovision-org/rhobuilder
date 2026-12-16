// Server-owner admin identity for public hosting. Admin rights come only from the
// root-owned public config; they are never stored on accounts or editable in-app.

export function isAdmin(config, account) {
  if (!account) return false;
  const email = String(account.email || "").trim().toLowerCase();
  if (email && (config.adminEmails || []).includes(email)) return true;
  if (account.provider && account.subject) {
    const subject = `${String(account.provider).toLowerCase()}:${account.subject}`;
    return (config.adminSubjects || []).includes(subject);
  }
  return false;
}
