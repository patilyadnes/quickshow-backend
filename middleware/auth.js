import { clerkClient } from "@clerk/express";

export const protectAdmin = async (req, res, next) => {
  try {
    // Guard when Clerk middleware is not enabled
    if (!req.auth || typeof req.auth !== "function") {
      return res.json({ success: false, message: "not authorized" });
    }

    const { userId } = req.auth();

    if (!userId) {
      return res.json({ success: false, message: "not authorized" });
    }

    const user = await clerkClient.users.getUser(userId);

    if (user.privateMetadata.role !== "admin") {
      return res.json({ success: false, message: "not authorized" });
    }

    next();
  } catch (error) {
    return res.json({ success: false, message: "not authorized" });
  }
};
