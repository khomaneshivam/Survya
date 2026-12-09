/**
 * Public entrypoint for the `crm-inbox` domain module.
 * All external modules and routes MUST import from this barrel rather than deep internal files.
 */
import aiAssistantRoutes from "./routes/aiAssistantRoutes.js";
import crmPipelineRoutes from "./routes/crmPipelineRoutes.js";
import formsRoutes from "./routes/formsRoutes.js";
import publicFormRoutes from "./routes/publicFormRoutes.js";
import publicUniversalFulfillmentRoutes from "./routes/publicUniversalFulfillmentRoutes.js";

import aiAssistantController, { AiAssistantController } from "./controllers/aiAssistantController.js";
import crmPipelineController from "./controllers/crmPipelineController.js";
import formsController from "./controllers/formsController.js";

import crmPipelineService from "./services/crmPipelineService.js";
import contactCrmService from "./services/contactCrmService.js";
import formsService from "./services/formsService.js";
import enquiryService, { upsertContact, cleanPhoneNumber } from "./services/enquiryService.js";
import inboxCopilotService, { InboxCopilotService } from "./services/ai/inboxCopilotService.js";
import knowledgeRetrievalService, { KnowledgeRetrievalService } from "./services/ai/knowledgeRetrievalService.js";
import taskScopedAiAgentService, { TaskScopedAiAgentService } from "./services/ai/taskScopedAiAgentService.js";
import voiceTranscriptionService, { VoiceTranscriptionService } from "./services/ai/voiceTranscriptionService.js";

export {
  aiAssistantRoutes,
  crmPipelineRoutes,
  formsRoutes,
  publicFormRoutes,
  publicUniversalFulfillmentRoutes,
  aiAssistantController,
  AiAssistantController,
  crmPipelineController,
  formsController,
  crmPipelineService,
  contactCrmService,
  formsService,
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
