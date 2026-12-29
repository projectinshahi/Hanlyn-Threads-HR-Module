/** AuditLog document -> AuditEntry */
export const auditEntry = (a) => ({ id: String(a._id), user: a.user, role: a.role, action: a.action, module: a.module, description: a.description, at: a.at, ip: a.ip });
