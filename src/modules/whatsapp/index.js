/**
 * Public entrypoint for the `whatsapp` domain module.
 * All external modules and routes MUST import from this barrel rather than deep internal files.
 */
import chatLinkRoutes from "./routes/chatLinkRoutes.js";
import embeddedSignupRoutes from "./routes/embeddedSignupRoutes.js";
import templateRoutes from "./routes/templateRoutes.js";
import templateLibraryRoutes from "./templateLibrary/templateRoutes.js";
import templateInstallationRoutes from "./templateLibrary/templateInstallationRoutes.js";

import broadcastController from "./controllers/broadcastController.js";
import campaignController from "./controllers/campaignController.js";
import chatLinkController from "./controllers/chatLinkController.js";
import templateController from "./controllers/templateController.js";
import webhookController from "./controllers/webhookController.js";
import whatsappCommandController from "./controllers/whatsappCommandController.js";
import whatsappLineController from "./controllers/whatsappLineController.js";
import templateLibraryController from "./templateLibrary/templateController.js";

import broadcastEngine from "./services/broadcastEngine.js";
import chatLinkService, { interpolateMessage } from "./services/chatLinkService.js";
import metaEmbeddedSignupService from "./services/metaEmbeddedSignupService.js";
import metaFlowCompilerService from "./services/metaFlowCompilerService.js";
import metaFlowEndpointService from "./services/metaFlowEndpointService.js";
import metaWhatsAppService, {
  cleanPhone,
  sendTemplateMessage,
  sendTextMessage,
  getTemplateDetails,
  testConnection,
  registerPhoneNumberWithMeta,
  deregisterPhoneNumberWithMeta,
  resolveMetaAppSecret,
  downloadAndSaveInboundMedia,
  uploadMedia,
  resolveCredentials,
  resolveWorkspaceWabaState,
  resolveWabaId,
  getMetaBaseUrl,
  getMetaGraphVersion
} from "./services/metaWhatsAppService.js";
import webhookService, { WebhookService } from "./services/webhookService.js";
import whatsappCommandService from "./services/whatsappCommandService.js";
import whatsappLineLifecycleService, { removeLineSafely } from "./services/whatsappLineLifecycleService.js";
import whatsappMessagingService from "./services/whatsappMessagingService.js";

import templateBindingService from "./templateLibrary/templateBindingService.js";
import templateCatalogService from "./templateLibrary/templateCatalogService.js";
import templateConfigValidator from "./templateLibrary/templateConfigValidator.js";
import templateInstallService from "./templateLibrary/templateInstallService.js";
import templateRepository from "./templateLibrary/templateRepository.js";
import templateUpgradeService from "./templateLibrary/templateUpgradeService.js";

export {
  chatLinkRoutes,
  embeddedSignupRoutes,
  templateRoutes,
  templateLibraryRoutes,
  templateInstallationRoutes,
  broadcastController,
  campaignController,
  chatLinkController,
  templateController,
  webhookController,
  whatsappCommandController,
  whatsappLineController,
  templateLibraryController,
  broadcastEngine,
  chatLinkService,
  interpolateMessage,
  metaEmbeddedSignupService,
  metaFlowCompilerService,
  metaFlowEndpointService,
  metaWhatsAppService,
  cleanPhone,
  sendTemplateMessage,
  sendTextMessage,
  getTemplateDetails,
  testConnection,
  registerPhoneNumberWithMeta,
  deregisterPhoneNumberWithMeta,
  resolveMetaAppSecret,
  downloadAndSaveInboundMedia,
  uploadMedia,
  resolveCredentials,
  resolveWorkspaceWabaState,
  resolveWabaId,
  getMetaBaseUrl,
  getMetaGraphVersion,
  webhookService,
  WebhookService,
  whatsappCommandService,
  whatsappLineLifecycleService,
  removeLineSafely,
  whatsappMessagingService,
  templateBindingService,
  templateCatalogService,
  templateConfigValidator,
  templateInstallService,
  templateRepository,
  templateUpgradeService
};
