import { interpolateTemplate } from "../expressionEvaluator.js";

/**
 * Resolves and normalizes config fields for native Meta CTA URL buttons
 * (supports both standalone CTA_URL nodes and SEND_MESSAGE with messageType = "CTA_URL").
 */
function buildCtaUrlPayload(config = {}, variableContext = {}) {
  const render = (val) => interpolateTemplate(String(val || ""), variableContext).trim();

  const rawBody = config.bodyText || config.text || config.messageText || config.prompt || "Tap the button below to open:";
  const bodyText = render(rawBody).substring(0, 1024);
  const rawButtonLabel = config.buttonLabel || config.displayText || config.display_text || "Open Link";
  const buttonLabel = render(rawButtonLabel).substring(0, 20) || "Open Link";
  const url = render(config.url || config.ctaUrl || "");
  const headerImageUrl = render(config.headerImageUrl || config.headerMediaUrl || config.mediaUrl || "");
  const footerText = render(config.footerText || "").substring(0, 60);

  return {
    bodyText,
    buttonLabel,
    url,
    headerImageUrl,
    footerText
  };
}

/**
 * Native Meta Interactive CTA URL Button Executor (CTA_URL)
 * Dispatches Meta Cloud API `interactive.type = "cta_url"` opening inside WhatsApp WebView.
 */
async function execute(node, context = {}) {
  const { session = {}, dryRun = false, isSimulation = false } = context;
  const config = { ...(node.data || {}), ...(node.config || {}) };
  const variableContext = context.variableContext || session;

  const { bodyText, buttonLabel, url, headerImageUrl, footerText } = buildCtaUrlPayload(config, variableContext);

  if (!/^https:\/\//i.test(url)) {
    const fallbackUrl = url ? `\n\n${url}` : "";
    return {
      action: "CONTINUE",
      nextHandle: "default",
      replyMessages: [`${bodyText}${fallbackUrl}`],
      traceNote: `CTA_URL fallback text: invalid or missing https:// URL ('${url || "empty"}')`
    };
  }

  return {
    action: "CONTINUE",
    nextHandle: "default",
    replyMessages: [bodyText],
    replyInteractive: {
      type: "CTA_URL",
      displayText: buttonLabel,
      url,
      headerMediaUrl: headerImageUrl,
      footerText,
      bodyText
    },
    traceNote: `${dryRun || isSimulation ? "[Simulated] " : ""}Prepared Meta CTA URL card ("${buttonLabel}" -> ${url}).`
  };
}

const __exported = {
  type: "CTA_URL",
  buildCtaUrlPayload,
  execute
};
export default __exported;