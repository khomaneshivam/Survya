const whatsappCommandService = require("../services/whatsappCommandService");

async function listCommands(req, res) {
  try {
    const tenantId = req.tenantId || req.user?.tenant_id || 1;
    const includeInactive = req.query.includeInactive === "true" || req.query.includeInactive === "1";
    const commands = whatsappCommandService.listCommands(tenantId, { includeInactive });
    return res.status(200).json({ success: true, commands });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

async function createOrUpdateCommand(req, res) {
  try {
    const tenantId = req.tenantId || req.user?.tenant_id || 1;
    const userId = req.user?.id || "admin";
    const payload = { ...req.body, ...(req.params.id ? { id: req.params.id } : {}) };
    const command = whatsappCommandService.upsertCommand(tenantId, payload, userId);
    return res.status(req.params.id ? 200 : 201).json({ success: true, command });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

async function deleteCommand(req, res) {
  try {
    const tenantId = req.tenantId || req.user?.tenant_id || 1;
    const userId = req.user?.id || "admin";
    const result = whatsappCommandService.deleteCommand(tenantId, req.params.id, userId);
    return res.status(200).json(result);
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
}

module.exports = {
  listCommands,
  createOrUpdateCommand,
  deleteCommand
};
