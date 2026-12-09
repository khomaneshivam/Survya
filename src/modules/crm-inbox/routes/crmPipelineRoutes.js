import express from "express";
const router = express.Router();
import crmController from "../controllers/crmPipelineController.js";
import { authenticateToken, requireTenantAccess } from "../../../shared/index.js";

router.use(authenticateToken, requireTenantAccess);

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

// Contacts, Tags, Attributes, Consents & Activity Timeline
router.get('/contacts', (req, res, next) => crmController.listCrmContacts(req, res, next));
router.post('/contacts', (req, res, next) => crmController.upsertCrmContact(req, res, next));
router.get('/contacts/by-phone/:phone', (req, res, next) => crmController.getCrmContactByPhone(req, res, next));
router.get('/contacts/by-phone/:phone/timeline', (req, res, next) => crmController.getContactTimeline(req, res, next));
router.get('/contacts/:id', (req, res, next) => crmController.getCrmContact(req, res, next));
router.patch('/contacts/:id', (req, res, next) => crmController.updateCrmContact(req, res, next));
router.get('/contacts/:id/consents', (req, res, next) => crmController.listContactConsents(req, res, next));
router.post('/contacts/:id/consents', (req, res, next) => crmController.createContactConsent(req, res, next));
router.get('/contacts/:id/timeline', (req, res, next) => crmController.getContactTimeline(req, res, next));

// CRM Tasks & Team Notifications
router.get('/tasks', (req, res, next) => crmController.listTasks(req, res, next));
router.post('/tasks', (req, res, next) => crmController.createTask(req, res, next));
router.patch('/tasks/:id', (req, res, next) => crmController.updateTask(req, res, next));

router.get('/notifications', (req, res, next) => crmController.listNotifications(req, res, next));
router.post('/notifications/:id/read', (req, res, next) => crmController.markNotificationRead(req, res, next));

export default router;