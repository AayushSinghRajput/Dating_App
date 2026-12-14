export const protectAdmin = (req, res, next) => {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ message: "Admin access required" });
  }
  next();
};

export const requireAdminRole = (...allowedRoles) => (req, res, next) => {
  if (!req.user?.isAdmin) {
    return res.status(403).json({ message: "Admin access required" });
  }
  // Legacy admins with isAdmin=true and adminRole="none"/unset are treated as superadmin
  const effectiveRole =
    req.user.adminRole && req.user.adminRole !== "none"
      ? req.user.adminRole
      : "superadmin";

  if (!allowedRoles.includes(effectiveRole)) {
    return res.status(403).json({ message: "Insufficient admin privileges for this action" });
  }
  next();
};
