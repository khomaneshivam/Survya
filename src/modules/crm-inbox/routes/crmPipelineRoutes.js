import express from "express";
const router = express.Router();
import crmController from "../controllers/crmPipelineController.js";
import { authenticateToken, requireTenantAccess, authorize, db } from "../../../shared/index.js";

router.use(authenticateToken, requireTenantAccess);

const loadRecordCtx = (req) => {
  const id = Number(req.params?.id);
  if (!Number.isFinite(id) || id <= 0) return null;
  try {
    const row = db.prepare("SELECT id, tenant_id, assigned_user_id, created_by FROM crm_records WHERE id = ? LIMIT 1").get(id);
    if (!row) return null;
    return {
      id: row.id,
      tenant_id: row.tenant_id,
      assigned_to: row.assigned_user_id || null,
      created_by: row.created_by || null
    };
  } catch {
    return null;
  }
};

// Pipelines
router.get('/pipelines', authorize('read', 'enquiry'), (req, res, next) => crmController.listPipelines(req, res, next));
router.post('/pipelines', authorize('manage', 'settings'), (req, res, next) => crmController.createPipeline(req, res, next));
router.get('/pipelines/:id', authorize('read', 'enquiry'), (req, res, next) => crmController.getPipeline(req, res, next));
router.put('/pipelines/:id', authorize('manage', 'settings'), (req, res, next) => crmController.updatePipeline(req, res, next));

// Records
router.get('/records', authorize('read', 'enquiry'), (req, res, next) => crmController.listRecords(req, res, next));
router.post('/records', authorize('create', 'enquiry'), (req, res, next) => crmController.createRecord(req, res, next));
router.get('/records/:id', authorize('read', 'enquiry', loadRecordCtx), (req, res, next) => crmController.getRecord(req, res, next));
router.patch('/records/:id', authorize('update', 'enquiry', loadRecordCtx), (req, res, next) => crmController.updateRecord(req, res, next));
router.post('/records/:id/stage', authorize('update', 'enquiry', loadRecordCtx), (req, res, next) => crmController.updateStage(req, res, next));
router.delete('/records/:id', authorize('delete', 'enquiry', loadRecordCtx), (req, res, next) => crmController.deleteRecord(req, res, next));

// Contacts, Tags, Attributes, Consents & Activity Timeline
router.get('/contacts', authorize('read', 'contact'), (req, res, next) => crmController.listCrmContacts(req, res, next));
router.post('/contacts', authorize('create', 'contact'), (req, res, next) => crmController.upsertCrmContact(req, res, next));
router.get('/contacts/by-phone/:phone', authorize('read', 'contact'), (req, res, next) => crmController.getCrmContactByPhone(req, res, next));
router.get('/contacts/by-phone/:phone/timeline', authorize('read', 'contact'), (req, res, next) => crmController.getContactTimeline(req, res, next));
router.get('/contacts/:id', authorize('read', 'contact'), (req, res, next) => crmController.getCrmContact(req, res, next));
router.patch('/contacts/:id', authorize('update', 'contact'), (req, res, next) => crmController.updateCrmContact(req, res, next));
router.get('/contacts/:id/consents', authorize('read', 'contact'), (req, res, next) => crmController.listContactConsents(req, res, next));
router.post('/contacts/:id/consents', authorize('update', 'contact'), (req, res, next) => crmController.createContactConsent(req, res, next));
router.get('/contacts/:id/timeline', authorize('read', 'contact'), (req, res, next) => crmController.getContactTimeline(req, res, next));

// CRM Tasks & Team Notifications
router.get('/tasks', authorize('read', 'task'), (req, res, next) => crmController.listTasks(req, res, next));
router.post('/tasks', authorize('create', 'task'), (req, res, next) => crmController.createTask(req, res, next));
router.patch('/tasks/:id', authorize('update', 'task'), (req, res, next) => crmController.updateTask(req, res, next));

router.get('/notifications', authorize('read', 'enquiry'), (req, res, next) => crmController.listNotifications(req, res, next));
router.post('/notifications/:id/read', authorize('update', 'enquiry'), (req, res, next) => crmController.markNotificationRead(req, res, next));

export default router;