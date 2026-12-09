import crmService from "../services/crmPipelineService.js";
import contactCrmService from "../services/contactCrmService.js";

async function listPipelines(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const pipelines = crmService.listPipelines(tenantId);
    return res.json({ success: true, pipelines, data: pipelines });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function getPipeline(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const pipeline = crmService.getPipelineById(req.params.id, tenantId);
    if (!pipeline) return res.status(404).json({ success: false, error: 'Pipeline not found.' });
    return res.json({ success: true, pipeline, data: pipeline });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function createPipeline(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const pipeline = crmService.createPipeline({
      ...req.body,
      tenantId,
      userId: req.user?.id
    });
    return res.status(201).json({ success: true, pipeline, data: pipeline });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function updatePipeline(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const pipeline = crmService.updatePipeline(req.params.id, {
      ...req.body,
      userId: req.user?.id
    }, tenantId);
    return res.json({ success: true, pipeline, data: pipeline });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function listRecords(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const { pipeline_id, pipelineId, stage, search, limit, offset } = req.query;
    const targetPipelineId = pipeline_id || pipelineId;
    const result = crmService.listRecords({
      tenantId,
      pipelineId: targetPipelineId ? Number(targetPipelineId) : null,
      stage: stage || null,
      search: search || '',
      limit: limit ? Number(limit) : 100,
      offset: offset ? Number(offset) : 0
    });
    return res.json({ success: true, ...result, data: result.records });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function getRecord(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const record = crmService.getRecordById(req.params.id, tenantId);
    if (!record) return res.status(404).json({ success: false, error: 'Record not found.' });
    return res.json({ success: true, record, data: record });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function createRecord(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const record = crmService.createRecord({
      ...req.body,
      tenantId,
      userId: req.user?.id
    });
    return res.status(201).json({ success: true, record, data: record });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function updateRecord(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const record = crmService.updateRecord(req.params.id, {
      ...req.body,
      userId: req.user?.id
    }, tenantId);
    return res.json({ success: true, record, data: record });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function updateStage(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    const { stage_id, stage_key, stageKey, stage_name, status } = req.body || {};
    const resolvedStageKey = stage_key || stageKey || stage_id || stage_name;
    const record = crmService.updateRecord(req.params.id, {
      stageKey: resolvedStageKey,
      stageId: stage_id || resolvedStageKey,
      stageName: stage_name,
      status: status,
      userId: req.user?.id
    }, tenantId);
    return res.json({ success: true, record, data: record });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function deleteRecord(req, res) {
  try {
    const tenantId = req.user?.tenant_id || 1;
    crmService.deleteRecord(req.params.id, tenantId);
    return res.json({ success: true, message: 'Record deleted.' });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function listCrmContacts(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const result = contactCrmService.listContacts(tenantId, req.query || {});
    return res.json({ success: true, data: result.contacts, ...result });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function upsertCrmContact(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const result = contactCrmService.upsertAndEnrichContact(tenantId, req.body || {});
    return res.status(result.created ? 201 : 200).json({ success: true, ...result, data: result.contact });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

async function getCrmContact(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const contact = contactCrmService.getContactById(tenantId, req.params.id);
    if (!contact) return res.status(404).json({ success: false, message: "Contact not found." });
    return res.json({ success: true, data: contact });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function getCrmContactByPhone(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const contact = contactCrmService.getContactByPhone(tenantId, req.params.phone);
    if (!contact) return res.status(404).json({ success: false, message: "Contact not found." });
    return res.json({ success: true, data: contact });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function updateCrmContact(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const contact = contactCrmService.updateContact(tenantId, req.params.id, req.body || {}, req.user?.id, req.ip || null);
    return res.json({ success: true, data: contact });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

async function listContactConsents(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const data = contactCrmService.listConsentEvents(tenantId, {
      contactId: req.params.id,
      phone: req.query?.phone,
      limit: req.query?.limit
    });
    return res.json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function createContactConsent(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const contact = contactCrmService.getContactById(tenantId, req.params.id);
    if (!contact) return res.status(404).json({ success: false, message: "Contact not found." });
    const row = contactCrmService.recordConsentEvent(tenantId, {
      contactId: contact.id,
      phone: contact.phone_e164,
      channel: req.body?.channel || "WHATSAPP",
      status: req.body?.status || "OPTED_IN",
      source: req.body?.source || "MANUAL_STAFF",
      ipOrWamid: req.ip || null,
      notes: req.body?.notes || null
    });
    return res.status(201).json({ success: true, data: row });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

async function getContactTimeline(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const result = contactCrmService.getContactActivityTimeline(tenantId, {
      contactId: req.params.id || null,
      phone: req.params.phone || req.query?.phone || null,
      enquiryId: req.query?.enquiryId || null,
      limit: req.query?.limit || 100
    });
    return res.json({ success: true, ...result, data: result.timeline });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function listTasks(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const data = contactCrmService.listTasks(tenantId, req.query || {});
    return res.json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function createTask(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const data = contactCrmService.createTask(tenantId, req.body || {}, req.user?.id || "staff");
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

async function updateTask(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const data = contactCrmService.updateTask(tenantId, req.params.id, req.body || {});
    return res.json({ success: true, data });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

async function listNotifications(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const data = contactCrmService.listNotifications(tenantId, {
      userId: req.user?.id || null,
      unreadOnly: req.query?.unreadOnly === "true",
      limit: req.query?.limit
    });
    return res.json({ success: true, data });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function markNotificationRead(req, res) {
  try {
    const tenantId = Number(req.user?.tenant_id || 1);
    const data = contactCrmService.markNotificationRead(tenantId, req.params.id, req.user?.id || null);
    return res.json({ success: true, data });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

export {
  listPipelines,
  getPipeline,
  createPipeline,
  updatePipeline,
  listRecords,
  getRecord,
  createRecord,
  updateRecord,
  updateStage,
  deleteRecord,
  listCrmContacts,
  upsertCrmContact,
  getCrmContact,
  getCrmContactByPhone,
  updateCrmContact,
  listContactConsents,
  createContactConsent,
  getContactTimeline,
  listTasks,
  createTask,
  updateTask,
  listNotifications,
  markNotificationRead
};

export default {
  listPipelines,
  getPipeline,
  createPipeline,
  updatePipeline,
  listRecords,
  getRecord,
  createRecord,
  updateRecord,
  updateStage,
  deleteRecord,
  listCrmContacts,
  upsertCrmContact,
  getCrmContact,
  getCrmContactByPhone,
  updateCrmContact,
  listContactConsents,
  createContactConsent,
  getContactTimeline,
  listTasks,
  createTask,
  updateTask,
  listNotifications,
  markNotificationRead
};