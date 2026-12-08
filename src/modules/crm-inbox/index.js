/**
 * Public entrypoint for the `crm-inbox` domain module.
 * All external modules and routes MUST import from this barrel rather than deep internal files.
 */
import aiAssistantRoutes from "./routes/aiAssistantRoutes.js";
import crmPipelineRoutes from "./routes/crmPipelineRoutes.js";
import publicUniversalFulfillmentRoutes from "./routes/publicUniversalFulfillmentRoutes.js";

import aiAssistantController, { AiAssistantController } from "./controllers/aiAssistantController.js";
import crmPipelineController from "./controllers/crmPipelineController.js";

import crmPipelineService from "./services/crmPipelineService.js";
import enquiryService, { upsertContact, cleanPhoneNumber } from "./services/enquiryService.js";
import inboxCopilotService, { InboxCopilotService } from "./services/ai/inboxCopilotService.js";
import knowledgeRetrievalService, { KnowledgeRetrievalService } from "./services/ai/knowledgeRetrievalService.js";
import taskScopedAiAgentService, { TaskScopedAiAgentService } from "./services/ai/taskScopedAiAgentService.js";
import voiceTranscriptionService, { VoiceTranscriptionService } from "./services/ai/voiceTranscriptionService.js";

export {
  aiAssistantRoutes,
  crmPipelineRoutes,
  publicUniversalFulfillmentRoutes,
  aiAssistantController,
  AiAssistantController,
  crmPipelineController,
  crmPipelineService,
  enquiryService,
  upsertContact,
  cleanPhoneNumber,
  inboxCopilotService,
  InboxCopilotService,
  knowledgeRetrievalService,
  KnowledgeRetrievalService,
  taskScopedAiAgentService,
  TaskScopedAiAgentService,
  voiceTranscriptionService,
  VoiceTranscriptionService
};
