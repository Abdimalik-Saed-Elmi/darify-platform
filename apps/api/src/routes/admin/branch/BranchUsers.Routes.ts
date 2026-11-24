import { Router } from "express";
import {
  getBranchUsers,
  getBranchUserById,
  createBranchUser,
  updateBranchUser,
  deleteBranchUser,
} from "@/controller/admin/branch/BranchUsers.Controller";

const router = Router({ mergeParams: true });

/**
 * Branch User Management Routes
 * Base path: /branches/:branchId/users
 */

// Get all users in branch
router.get("/", getBranchUsers);

// Get specific user
router.get("/:userId", getBranchUserById);

// Create new user for branch
router.post("/", createBranchUser);

// Update branch user
router.put("/:userId", updateBranchUser);

// Delete branch user
router.delete("/:userId", deleteBranchUser);

export default router;
