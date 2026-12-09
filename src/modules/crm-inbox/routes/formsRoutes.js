import express from "express";
import formsController from "../controllers/formsController.js";
import { authenticateToken, requireTenantAccess, requirePermission, PERMISSIONS } from "../../../shared/index.js";

const router = express.Router();

router.use(authenticateToken, requireTenantAccess);

router.get("/", (req, res, next) => formsController.listForms(req, res, next));
router.get("/submissions", (req, res, next) => formsController.listSubmissions(req, res, next));
router.get("/:id", (req, res, next) => formsController.getForm(req, res, next));
router.get("/:id/submissions", (req, res, next) => formsController.listSubmissions(req, res, next));
router.post("/", requirePermission(PERMISSIONS.MANAGE_FORMS), (req, res, next) => formsController.createForm(req, res, next));
router.put("/:id", requirePermission(PERMISSIONS.MANAGE_FORMS), (req, res, next) => formsController.updateForm(req, res, next));
router.patch("/:id", requirePermission(PERMISSIONS.MANAGE_FORMS), (req, res, next) => formsController.updateForm(req, res, next));
router.delete("/:id", requirePermission(PERMISSIONS.MANAGE_FORMS), (req, res, next) => formsController.deleteForm(req, res, next));

export default router;
