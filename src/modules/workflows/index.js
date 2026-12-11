/**
 * Public entrypoint for the `workflows` domain module.
 * All external modules and routes MUST import from this barrel rather than deep internal files.
 */
import conversationFlowRoutes from "./routes/conversationFlowRoutes.js";
import flowPreviewRoutes from "./routes/flowPreviewRoutes.js";

import aiFlowBuilderConfigController from "./controllers/aiFlowBuilderConfigController.js";
import automationController from "./controllers/automationController.js";
import conversationFlowController from "./controllers/conversationFlowController.js";
import flowApprovalController from "./controllers/flowApprovalController.js";
import flowController from "./controllers/flowController.js";
import flowPreviewController from "./controllers/flowPreviewController.js";

import cronParser from "./engine/cronParser.js";
import dagEngine from "./engine/dagEngine.js";
import eventBus from "./engine/eventBus.js";
import expressionEngine from "./engine/expressionEngine.js";
import nodeRegistry, { getNodeDefinition } from "./engine/nodeRegistry.js";
import coreNodes from "./engine/nodes/coreNodes.js";
import ecomNodes from "./engine/nodes/ecomNodes.js";

import nodeExecutors from "./services/workflow/nodeExecutors/index.js";
import aiFlowContextBuilder, { buildSystemCapabilitiesContext } from "./services/workflow/aiFlowContextBuilder.js";
import aiFlowGeneratorService from "./services/workflow/aiFlowGeneratorService.js";
import conversationContextResolver, { resolveWhatsAppContext } from "./services/workflow/conversationContextResolver.js";
import expressionEvaluator, { getPath, interpolateTemplate } from "./services/workflow/expressionEvaluator.js";
import flowAnalyticsService from "./services/workflow/flowAnalyticsService.js";
import runtimeCache from "./services/workflow/runtimeCache.js";
import workflowTriggerService, { WorkflowTriggerService } from "./services/workflow/workflowTriggerService.js";

import conversationFlowEngine, { processTurn, interpolateVariables } from "./services/conversationFlowEngine.js";
import conversationFlowSeeds, { seedFlowsAndTemplates } from "./services/conversationFlowSeeds.js";
import conversationFlowService from "./services/conversationFlowService.js";
import flowApprovalService from "./services/flowApprovalService.js";
import flowCryptoService, { FlowCryptoService } from "./services/flowCryptoService.js";
import flowGlobalSettingsService from "./services/flowGlobalSettingsService.js";
import flowPreviewSandbox from "./services/flowPreviewSandbox.js";
import flowPreviewService from "./services/flowPreviewService.js";
import flowService, { FlowService } from "./services/flowService.js";
import flowStarterTemplates, { STARTER_TEMPLATES } from "./services/flowStarterTemplates.js";
import reviewBoosterService, { registerReviewBoosterListeners } from "./services/reviewBoosterService.js";

export { STARTER_TEMPLATES };

export {
  conversationFlowRoutes,
  flowPreviewRoutes,
  aiFlowBuilderConfigController,
  automationController,
  conversationFlowController,
  flowApprovalController,
  flowController,
  flowPreviewController,
  cronParser,
  dagEngine,
  eventBus,
  expressionEngine,
  nodeRegistry,
  getNodeDefinition,
  coreNodes,
  ecomNodes,
  nodeExecutors,
  aiFlowContextBuilder,
  buildSystemCapabilitiesContext,
  aiFlowGeneratorService,
  conversationContextResolver,
  resolveWhatsAppContext,
  expressionEvaluator,
  getPath,
  interpolateTemplate,
  flowAnalyticsService,
  runtimeCache,
  workflowTriggerService,
  WorkflowTriggerService,
  conversationFlowEngine,
  processTurn,
  interpolateVariables,
  conversationFlowSeeds,
  seedFlowsAndTemplates,
  conversationFlowService,
  flowApprovalService,
  flowCryptoService,
  FlowCryptoService,
  flowGlobalSettingsService,
  flowPreviewSandbox,
  flowPreviewService,
  flowService,
  FlowService,
  flowStarterTemplates,
  reviewBoosterService,
  registerReviewBoosterListeners
};
