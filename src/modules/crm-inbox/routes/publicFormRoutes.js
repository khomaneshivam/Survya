import express from "express";
import formsController from "../controllers/formsController.js";

const router = express.Router();

router.get("/:tenantSlug/:formSlug", (req, res, next) => formsController.getPublicForm(req, res, next));
router.get("/:formIdOrSlug", (req, res, next) => formsController.getPublicForm(req, res, next));
router.post("/:tenantSlug/:formSlug/submit", (req, res, next) => formsController.submitPublicForm(req, res, next));
router.post("/:formIdOrSlug/submit", (req, res, next) => formsController.submitPublicForm(req, res, next));

export default router;
