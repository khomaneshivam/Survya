import express from "express";
const router = express.Router();
import crmController from "../controllers/crmPipelineController.js";
import { authenticateToken } from "../../../shared/index.js";

router.use(authenticateToken);

// Pipelines
router.get('/pipelines', (req, res, next) => crmController.listPipelines(req, res, next));
router.post('/pipelines', (req, res, next) => crmController.createPipeline(req, res, next));
router.get('/pipelines/:id', (req, res, next) => crmController.getPipeline(req, res, next));
router.put('/pipelines/:id', (req, res, next) => crmController.updatePipeline(req, res, next));

// Records
router.get('/records', (req, res, next) => crmController.listRecords(req, res, next));
router.post('/records', (req, res, next) => crmController.createRecord(req, res, next));
router.get('/records/:id', (req, res, next) => crmController.getRecord(req, res, next));
router.patch('/records/:id', (req, res, next) => crmController.updateRecord(req, res, next));
router.post('/records/:id/stage', (req, res, next) => crmController.updateStage(req, res, next));
router.delete('/records/:id', (req, res, next) => crmController.deleteRecord(req, res, next));

export default router;