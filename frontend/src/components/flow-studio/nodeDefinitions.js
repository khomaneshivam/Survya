import {
  Play,
  Zap,
  MessageSquare,
  FileSpreadsheet,
  Sliders,
  CheckCircle2,
  Clock,
  PhoneCall,
  Globe,
  Building,
  FileText,
  UserCheck,
  Layers,
  Hash,
  Database,
  Bot,
  Sparkles,
  ExternalLink,
  GitBranch,
  Webhook,
  Mail,
  Send,
  Calculator,
  Workflow
} from 'lucide-react';

export const NODE_CATEGORIES = {
  TRIGGERS: { id: 'TRIGGERS', label: 'Triggers', color: '#16A34A', bg: '#DCFCE7' },
  MESSAGING: { id: 'MESSAGING', label: 'Messaging & Content', color: '#2563EB', bg: '#DBEAFE' },
  INTAKE: { id: 'INTAKE', label: 'Data Intake & Forms', color: '#D97706', bg: '#FEF3C7' },
  LOGIC: { id: 'LOGIC', label: 'Logic & Routing', color: '#7C3AED', bg: '#EDE9FE' },
  TIMING: { id: 'TIMING', label: 'Timing & Delays', color: '#0284C7', bg: '#E0F2FE' },
  ACTIONS: { id: 'ACTIONS', label: 'CRM & Integrations', color: '#0D9488', bg: '#CCFBF1' }
};

export const NODE_DEFINITIONS = [
  // 1. TRIGGERS
  {
    type: 'TRIGGER_WHATSAPP',
    label: 'WhatsApp Trigger',
    category: 'TRIGGERS',
    icon: Play,
    color: '#16A34A',
    bg: '#DCFCE7',
    badge: 'Trigger',
    desc: 'Starts flow on inbound message, keyword match, regex, or CTWA ad',
    defaultConfig: {
      triggerType: 'KEYWORD_MATCH', // KEYWORD_MATCH | REGEX | FIRST_MESSAGE | CTWA_AD | INBOUND_ANY
      keywords: ['hi', 'hello', 'enquiry', 'book', 'info'],
      regexPattern: '',
      caseSensitive: false
    },
    getOutputHandles: () => [
      { id: 'default', label: 'Start Flow', type: 'source' }
    ]
  },
  {
    type: 'TRIGGER_EVENT',
    label: 'Lifecycle Event Trigger',
    category: 'TRIGGERS',
    icon: Zap,
    color: '#15803D',
    bg: '#DCFCE7',
    badge: 'Trigger',
    desc: 'Triggers on external webhook, CRM stage change, chat link click, or Meta Flow submission',
    defaultConfig: {
      eventType: 'WEBHOOK', // WEBHOOK | CRM_STAGE_CHANGE | CHAT_LINK_CLICK | META_FLOW_SUBMISSION
      eventName: 'lead.created',
      filterCriteria: {}
    },
    getOutputHandles: () => [
      { id: 'default', label: 'On Event', type: 'source' }
    ]
  },
  {
    type: 'FORM_SUBMITTED',
    label: 'Form Submitted Trigger',
    category: 'TRIGGERS',
    icon: FileSpreadsheet,
    color: '#0D9488',
    bg: '#CCFBF1',
    badge: 'Form Trigger',
    desc: 'Starts workflow when a hosted or embedded /f/:tenant/:slug form is submitted',
    defaultConfig: {
      formId: '*'
    },
    configFields: [
      { key: 'formId', label: 'Form ID, Slug, or * for Any Form', type: 'text', placeholder: '* or 12 or resort-enquiry' }
    ],
    getOutputHandles: () => [
      { id: 'main', label: 'On Submit', type: 'source', color: '#0D9488' }
    ]
  },

  // 2. MESSAGING
  {
    type: 'SEND_MESSAGE',
    label: 'Send WhatsApp Message',
    category: 'MESSAGING',
    icon: MessageSquare,
    color: '#2563EB',
    bg: '#DBEAFE',
    badge: 'Message',
    desc: 'Send rich text, media, interactive buttons (up to 3), or interactive list (up to 10)',
    defaultConfig: {
      messageType: 'BUTTONS', // TEXT | MEDIA | BUTTONS | LIST
      text: 'Hello {{contact.name}}! Welcome to {{property.name}}. How may we assist you today?',
      mediaUrl: '',
      mediaType: 'IMAGE', // IMAGE | DOCUMENT | VIDEO | AUDIO
      caption: '',
      options: [
        { id: 'opt_1', title: 'Check Availability 🏨', value: 'AVAILABILITY' },
        { id: 'opt_2', title: 'View Pricing 💵', value: 'PRICING' },
        { id: 'opt_3', title: 'Talk to Staff 💬', value: 'STAFF' }
      ],
      listButtonText: 'Choose an Option',
      listTitle: 'Main Menu'
    },
    getOutputHandles: (node) => {
      const opts = node?.config?.options || [];
      if (opts.length > 0) {
        const optionHandles = opts.map((opt, i) => ({
          id: opt.id || `opt_${i + 1}`,
          label: opt.title || `Option ${i + 1}`,
          type: 'source',
          color: '#2563EB'
        }));
        return [
          ...optionHandles,
          { id: 'default', label: 'Fallback / Other Reply', type: 'source', color: '#94A3B8' }
        ];
      }
      return [{ id: 'default', label: 'Next Step', type: 'source' }];
    }
  },
  {
    type: 'CTA_URL',
    label: 'CTA URL Button (CTA_URL)',
    category: 'MESSAGING',
    icon: ExternalLink,
    color: '#0D9488',
    bg: '#CCFBF1',
    badge: 'CTA URL',
    desc: 'Dispatches native Meta interactive CTA URL card opening inside WhatsApp WebView',
    defaultConfig: {
      headerImageUrl: '',
      bodyText: 'Tap the button below to view inside WhatsApp:',
      footerText: '',
      buttonLabel: 'Open Link',
      url: 'https://'
    },
    getOutputHandles: () => [
      { id: 'default', label: 'Next Step', type: 'source' }
    ]
  },
  {
    type: 'SEND_TEMPLATE',
    label: 'Send Meta Template',
    category: 'MESSAGING',
    icon: FileText,
    color: '#1D4ED8',
    bg: '#DBEAFE',
    badge: 'Template',
    desc: 'Dispatches pre-approved Meta Cloud API template with dynamic body parameters',
    defaultConfig: {
      templateName: 'booking_confirmation_v1',
      templateLanguage: 'en_US',
      parameters: [
        { param: '1', mapToVariable: 'contact.name' },
        { param: '2', mapToVariable: 'booking.reference' }
      ]
    },
    getOutputHandles: () => [
      { id: 'delivered', label: 'On Sent', type: 'source' }
    ]
  },
  {
    type: 'SEND_WHATSAPP_FLOW',
    label: 'Meta Flow Screen',
    category: 'MESSAGING',
    icon: Layers,
    color: '#4338CA',
    bg: '#EDE9FE',
    badge: 'Meta Flow',
    desc: 'Dispatches native in-chat Meta Flow multi-screen form for structured intake',
    defaultConfig: {
      metaFlowId: '',
      flowCta: 'Open Booking Form',
      flowTitle: 'Reservation Details',
      initialScreen: 'CHECKIN_DETAILS',
      saveResponseAs: 'flow_submission_data'
    },
    getOutputHandles: () => [
      { id: 'submitted', label: 'On Form Submitted', type: 'source', color: '#16A34A' },
      { id: 'fallback', label: 'Fallback Buttons', type: 'source', color: '#EA580C' }
    ]
  },
  {
    type: 'AI_KNOWLEDGE_REPLY',
    label: 'AI Knowledge Reply',
    category: 'MESSAGING',
    icon: Sparkles,
    color: '#8B5CF6',
    bg: '#F5F3FF',
    badge: 'Task AI',
    desc: 'Grounded RAG responder using tenant knowledge & live catalog. Enforces Meta Jan 2026 AI Policy.',
    defaultConfig: {
      personaPrompt: 'You are SARVYA, an attentive and courteous guest relations assistant.',
      queryVariable: '',
      confidenceThreshold: 0.65,
      saveResponseAs: 'ai_last_reply'
    },
    getOutputHandles: () => [
      { id: 'replied', label: 'AI Replied', type: 'source', color: '#16A34A' },
      { id: 'handoff', label: 'Human Handoff', type: 'source', color: '#DC2626' }
    ]
  },

  // 3. INTAKE
  {
    type: 'COLLECT_INPUT',
    label: 'Collect & Validate Input',
    category: 'INTAKE',
    icon: FileSpreadsheet,
    color: '#D97706',
    bg: '#FEF3C7',
    badge: 'Intake',
    desc: 'Prompts user for structured info (Text, Email, Phone, Date, Guests) with retry logic',
    defaultConfig: {
      prompt: 'Please enter your check-in date (e.g. tomorrow or YYYY-MM-DD):',
      inputType: 'DATE', // TEXT | EMAIL | PHONE | NUMBER | DATE | DATE_RANGE | GUEST_PARSER | REGEX
      saveAs: 'check_in_date',
      minVal: '',
      maxVal: '',
      regexPattern: '',
      maxRetries: 3,
      retryMessage: '⚠️ We couldn’t recognize that date. Please enter a valid date in YYYY-MM-DD format:'
    },
    getOutputHandles: () => [
      { id: 'valid', label: 'Valid Input ✅', type: 'source', color: '#16A34A' },
      { id: 'max_retries', label: 'Max Retries Exceeded ⚠️', type: 'source', color: '#EA580C' }
    ]
  },

  // One executor, unlimited no-code question instances configured by metadata.
  {
    type: 'SCHEMA_INPUT',
    label: 'Configurable Question',
    category: 'INTAKE',
    icon: FileSpreadsheet,
    color: '#B45309',
    bg: '#FEF3C7',
    badge: 'No-code',
    desc: 'Collect and validate customer answers without client-specific code',
    defaultConfig: {
      prompt: 'What information would you like to provide?',
      saveAs: 'customer_response',
      inputType: 'TEXT',
      maxRetries: 3,
      retryMessage: 'Please provide a valid response.'
    },
    configFields: [
      { key: 'prompt', label: 'Question shown to customer', type: 'textarea',
        required: true, maxLength: 1024, placeholder: 'What date would you prefer?' },
      { key: 'saveAs', label: 'Save answer as variable', type: 'text',
        required: true, pattern: '^[A-Za-z_][A-Za-z0-9_.]{0,63}$',
        placeholder: 'appointment_date' },
      { key: 'inputType', label: 'Expected answer', type: 'select',
        required: true, options: [
          { value: 'TEXT', label: 'Text' },
          { value: 'EMAIL', label: 'Email address' },
          { value: 'PHONE', label: 'Phone number' },
          { value: 'NUMBER', label: 'Number' },
          { value: 'DATE', label: 'Date' }
        ] },
      { key: 'maxRetries', label: 'Maximum retry attempts',
        type: 'number', min: 1, max: 10, required: true },
      { key: 'retryMessage', label: 'Invalid answer message',
        type: 'textarea', maxLength: 1024 }
    ],
    getOutputHandles: () => [
      { id: 'valid', label: 'Valid answer', type: 'source', color: '#16A34A' },
      { id: 'max_retries', label: 'Maximum retries', type: 'source', color: '#EA580C' }
    ]
  },

  // 4. LOGIC & ROUTING
  {
    type: 'CONDITION',
    label: 'Condition & Branching',
    category: 'LOGIC',
    icon: Sliders,
    color: '#7C3AED',
    bg: '#EDE9FE',
    badge: 'Logic',
    desc: 'Evaluates rules against conversation variables and routes to True or False branches',
    defaultConfig: {
      matchMode: 'ALL', // ALL | ANY
      rules: [
        { variable: 'lead_score', operator: 'gte', value: '50' }
      ]
    },
    getOutputHandles: () => [
      { id: 'true', label: 'True / Matched ✅', type: 'source', color: '#16A34A' },
      { id: 'false', label: 'False / Otherwise ❌', type: 'source', color: '#E11D48' }
    ]
  },
  {
    type: 'SET_VARIABLE',
    label: 'Set Variable / Score',
    category: 'LOGIC',
    icon: Hash,
    color: '#9333EA',
    bg: '#EDE9FE',
    badge: 'Variable',
    desc: 'Sets, updates, or increments a conversation variable or lead score',
    defaultConfig: {
      operation: 'SET', // SET | INCREMENT | DECREMENT | APPEND | CLEAR
      targetVar: 'lead_score',
      value: '10'
    },
    getOutputHandles: () => [
      { id: 'default', label: 'Next Step', type: 'source' }
    ]
  },
  {
    type: 'CALL_SUBFLOW',
    label: 'Call Sub-Flow',
    category: 'LOGIC',
    icon: Layers,
    color: '#6D28D9',
    bg: '#EDE9FE',
    badge: 'Modular',
    desc: 'Delegate execution to a modular sub-flow journey and return on completion',
    defaultConfig: {
      targetFlowId: '',
      returnHandle: 'completed'
    },
    getOutputHandles: () => [
      { id: 'completed', label: 'Completed ✅', type: 'source', color: '#16A34A' },
      { id: 'error', label: 'On Error ⚠️', type: 'source', color: '#E11D48' }
    ]
  },

  // 5. TIMING
  {
    type: 'WAIT_DELAY',
    label: 'Wait & Delay Timer',
    category: 'TIMING',
    icon: Clock,
    color: '#0284C7',
    bg: '#E0F2FE',
    badge: 'Timing',
    desc: 'Pauses journey for a set duration or until specific time, with early reply branching',
    defaultConfig: {
      delayType: 'DURATION', // DURATION | UNTIL_TIME
      durationValue: 2,
      durationUnit: 'HOURS', // MINUTES | HOURS | DAYS
      untilTime: '10:00',
      cancelOnUserReply: true
    },
    getOutputHandles: (node) => {
      const handles = [{ id: 'after_delay', label: 'After Delay ⏰', type: 'source', color: '#0284C7' }];
      if (node?.config?.cancelOnUserReply) {
        handles.push({ id: 'early_reply', label: 'If Replied Early 💬', type: 'source', color: '#7C3AED' });
      }
      return handles;
    }
  },

  // 6. ACTIONS & CRM
  {
    type: 'CRM_UPSERT',
    label: 'CRM Lead / Deal Upsert',
    category: 'ACTIONS',
    icon: UserCheck,
    color: '#0D9488',
    bg: '#CCFBF1',
    badge: 'CRM',
    desc: 'Creates or updates contact, sets pipeline stage, tags, and assigns account owner',
    defaultConfig: {
      pipeline: 'HOSPITALITY_ENQUIRIES',
      stage: 'QUALIFIED',
      tags: ['whatsapp_lead', 'high_intent'],
      assignee: 'front_desk_duty',
      customFields: {
        enquiry_source: 'whatsapp_flow'
      }
    },
    getOutputHandles: () => [
      { id: 'success', label: 'Record Created', type: 'source', color: '#16A34A' },
      { id: 'failure', label: 'CRM Error', type: 'source', color: '#E11D48' }
    ]
  },
  {
    type: 'CATALOG_BOOKING',
    label: 'Catalog & Booking Hold',
    category: 'ACTIONS',
    icon: Building,
    color: '#0F766E',
    bg: '#CCFBF1',
    badge: 'Booking',
    desc: 'Checks inventory, computes dynamic pricing with GST slabs, and creates temporary hold',
    defaultConfig: {
      entityType: 'ROOM', // ROOM | SEAT | PRODUCT | SERVICE
      action: 'HOSPITALITY_CHECK_AVAILABILITY', // HOSPITALITY_CHECK_AVAILABILITY | HOSPITALITY_CALCULATE_QUOTE | HOSPITALITY_CREATE_ENQUIRY | B2B_CALCULATE_SALES_QUOTE
      checkinVar: 'check_in_date',
      checkoutVar: 'check_out_date',
      guestsVar: 'guest_count',
      saveQuoteAs: 'quote_total',
      saveSubtotalAs: 'quote_subtotal',
      saveTaxAs: 'tax_total'
    },
    getOutputHandles: () => [
      { id: 'available', label: 'Available / Quoted ✅', type: 'source', color: '#16A34A' },
      { id: 'unavailable', label: 'Sold Out / Unavailable 🚫', type: 'source', color: '#E11D48' }
    ]
  },
  {
    type: 'HTTP_WEBHOOK',
    label: 'HTTP Webhook / API Call',
    category: 'ACTIONS',
    icon: Globe,
    color: '#4F46E5',
    bg: '#EEF2FF',
    badge: 'Integration',
    desc: 'Invokes external REST API, parses response, and maps JSON keys into flow variables',
    defaultConfig: {
      method: 'POST',
      url: 'https://api.example.com/v1/enrich-lead',
      headers: {
        'Content-Type': 'application/json'
      },
      body: '{\n  "phone": "{{contact.phone}}",\n  "name": "{{contact.name}}"\n}',
      responseMappings: [
        { jsonPath: 'data.status', mapToVariable: 'api_lead_status' }
      ]
    },
    getOutputHandles: () => [
      { id: 'success', label: '2xx Success', type: 'source', color: '#16A34A' },
      { id: 'failure', label: 'Error / Timeout', type: 'source', color: '#E11D48' }
    ]
  },
  {
    type: 'HUMAN_HANDOFF',
    label: 'Human Staff Handoff',
    category: 'ACTIONS',
    icon: PhoneCall,
    color: '#E11D48',
    bg: '#FFE4E6',
    badge: 'Handoff',
    desc: 'Pauses automated bot responses and routes conversation to on-duty staff inbox',
    defaultConfig: {
      team: 'FRONT_DESK',
      assignedTo: 'Duty Concierge',
      handoffMessage: '🔔 You are now connected with our front desk team. A concierge specialist will assist you shortly.',
      pauseAutomationMinutes: 120
    },
    getOutputHandles: () => [] // Terminal node
  },

  // 7. TERMINAL
  {
    type: 'END',
    label: 'End Conversation',
    category: 'ACTIONS',
    icon: CheckCircle2,
    color: '#475569',
    bg: '#F1F5F9',
    badge: 'Terminal',
    desc: 'Gracefully concludes conversation journey with optional farewell message',
    defaultConfig: {
      farewellMessage: 'Thank you for connecting with us! Have a wonderful day.'
    },
    getOutputHandles: () => [] // Terminal node
  },

  // 7. UNIVERSAL COMMERCE & HYBRID AI NODES
  {
    type: 'CATALOG_BROWSER',
    label: 'Universal Catalog Browser',
    category: 'MESSAGING',
    icon: Layers,
    color: '#0284C7',
    bg: '#E0F2FE',
    badge: 'Catalog',
    desc: 'Displays interactive WhatsApp lists/buttons of products, rooms, services, or dishes',
    defaultConfig: {
      title: '🛍️ Explore Our Offerings',
      pageSize: 6,
      categoryName: '',
      inventoryMode: 'UNIT_STOCK'
    },
    configFields: [
      { key: 'title', label: 'Catalog Prompt Header', type: 'text', placeholder: 'Explore Our Offerings' },
      {
        key: 'inventoryMode',
        label: 'Availability Mode',
        type: 'select',
        options: [
          { value: 'UNIT_STOCK', label: 'Unit Stock (Retail / Food / B2B)' },
          { value: 'DATE_RANGE', label: 'Date Range (Hospitality / Villas)' },
          { value: 'TIME_SLOT', label: 'Time Slots (Clinic / Salon / Coaching)' },
          { value: 'QUOTE_SERVICE', label: 'Custom Quote / Enquiry' }
        ]
      },
      { key: 'pageSize', label: 'Items per WhatsApp Menu', type: 'number', min: 1, max: 10 }
    ],
    getOutputHandles: () => [
      { id: 'item_selected', label: 'Item Selected', type: 'source' },
      { id: 'empty', label: 'Catalog Empty', type: 'source' },
      { id: 'default', label: 'Fallback', type: 'source' }
    ]
  },
  {
    type: 'ADDON_UPSELL_AND_QUOTE',
    label: 'Add-Ons & Dynamic Quote',
    category: 'ACTIONS',
    icon: Sparkles,
    color: '#D97706',
    bg: '#FEF3C7',
    badge: 'Pricing & Add-ons',
    desc: 'Offers extras/upsells, applies promo codes, and calculates itemized GST quotation',
    defaultConfig: {
      allowAddons: true,
      allowPromoCode: true
    },
    configFields: [
      { key: 'title', label: 'Summary Header', type: 'text', placeholder: 'Customize & Summary' },
      { key: 'allowAddons', label: 'Enable Add-On Upsells', type: 'boolean' },
      { key: 'allowPromoCode', label: 'Allow Promo Codes', type: 'boolean' }
    ],
    getOutputHandles: () => [
      { id: 'confirmed', label: 'Quote Confirmed', type: 'source' },
      { id: 'default', label: 'Continue', type: 'source' }
    ]
  },
  {
    type: 'AI_HYBRID_ASSIST',
    label: 'AI Hybrid Assist',
    category: 'MESSAGING',
    icon: Bot,
    color: '#7C3AED',
    bg: '#EDE9FE',
    badge: 'Hybrid AI',
    desc: 'Answers off-script customer questions grounded in live DB inventory without breaking active session',
    defaultConfig: {
      resumePrompt: "👉 Let's continue where we left off:"
    },
    getOutputHandles: () => [
      { id: 'default', label: 'Next Step', type: 'source' }
    ]
  },
  {
    type: 'MASTER_PICKER',
    label: 'Master Data Picker',
    category: 'MESSAGING',
    icon: Database,
    color: '#059669',
    bg: '#D1FAE5',
    badge: 'Master ERP',
    desc: 'Dynamic WhatsApp buttons (2-3) or list menu (4-10) resolving live categories, branches, staff, or payment modes',
    defaultConfig: {
      masterType: 'master_categories',
      promptText: 'Please select an option:',
      outputVariable: 'selected_category',
      autoAdvanceOnSingle: true,
      maxButtons: 3,
      listButtonTitle: 'Choose Option'
    },
    getOutputHandles: () => [
      { id: 'default', label: 'Option Selected', type: 'source' },
      { id: 'empty', label: 'No Options Found', type: 'source' }
    ]
  },
  {
    type: 'OPEN_INAPP_EXPERIENCE',
    label: 'Interactive Web App (/x/)',
    category: 'ACTIONS',
    icon: Globe,
    color: '#0284C7',
    bg: '#E0F2FE',
    badge: 'In-App /x/',
    desc: 'Transitions WhatsApp customer into a personalized In-App Experience with pre-populated variables, then resumes on completion',
    defaultConfig: {
      experienceSlug: '',
      messageText: 'Tap the button below to view all options, compare features & complete your request in SARVYA:',
      buttonLabel: 'Continue in SARVYA 📱',
      waitForCompletion: true,
      carrySessionVars: ['selected_location_id', 'selected_category_id', 'guest_name', 'phone']
    },
    configFields: [
      { key: 'experienceSlug', label: 'Target SARVYA Experience Slug (blank = auto-detect published)', type: 'text', placeholder: 'e.g. hospitality-resort-assistant' },
      { key: 'buttonLabel', label: 'WhatsApp CTA Label', type: 'text', placeholder: 'Continue in SARVYA' },
      { key: 'messageText', label: 'WhatsApp Invitation Message', type: 'textarea', maxLength: 1024 },
      { key: 'waitForCompletion', label: 'Pause WhatsApp flow until SARVYA submission completes', type: 'boolean' }
    ],
    getOutputHandles: () => [
      { id: 'completed', label: 'In-App Completed', type: 'source' },
      { id: 'cancelled', label: 'User Cancelled', type: 'source' },
      { id: 'default', label: 'Default / Continue', type: 'source' }
    ]
  },

  // --- UNIVERSAL n8n DAG CORE NODE PACK ---
  {
    type: 'TRIGGER_WEBHOOK',
    label: 'Webhook Trigger (Universal)',
    category: 'TRIGGERS',
    icon: Webhook,
    color: '#059669',
    bg: '#D1FAE5',
    badge: 'Webhook',
    desc: 'Starts flow via POST /api/v1/hooks/:tenantSlug/:hookKey with optional HMAC or Bearer auth',
    defaultConfig: {
      hookKey: 'incoming-webhook',
      authMode: 'NONE',
      webhookSecret: ''
    },
    configFields: [
      { key: 'hookKey', label: 'Hook Key', type: 'text', placeholder: 'booking-created', expressionEnabled: false },
      {
        key: 'authMode',
        label: 'Auth / Signature Mode',
        type: 'select',
        options: [
          { label: 'None (Public)', value: 'NONE' },
          { label: 'HMAC-SHA256 Signature', value: 'HMAC_SHA256' },
          { label: 'Bearer / X-Webhook-Secret', value: 'BEARER_SECRET' }
        ]
      },
      { key: 'webhookSecret', label: 'Secret Key / Signing Secret', type: 'text', placeholder: 'Optional secret', expressionEnabled: false }
    ],
    getOutputHandles: () => [{ id: 'main', label: 'Payload Received', type: 'source', color: '#059669' }]
  },
  {
    type: 'TRIGGER_CRON',
    label: 'Schedule (Cron) Trigger',
    category: 'TRIGGERS',
    icon: Clock,
    color: '#0D9488',
    bg: '#CCFBF1',
    badge: 'Cron',
    desc: 'Runs automatically on recurring schedule (e.g., daily 09:00 reminders)',
    defaultConfig: {
      cronExpression: '0 9 * * *',
      timezone: 'Asia/Kolkata'
    },
    configFields: [
      { key: 'cronExpression', label: '5-Field Cron Expression', type: 'text', placeholder: '0 9 * * *', expressionEnabled: false },
      { key: 'timezone', label: 'Timezone (IANA)', type: 'text', placeholder: 'Asia/Kolkata', expressionEnabled: false }
    ],
    getOutputHandles: () => [{ id: 'main', label: 'On Schedule', type: 'source', color: '#0D9488' }]
  },
  {
    type: 'IF',
    label: 'IF (AND/OR Branch)',
    category: 'LOGIC',
    icon: GitBranch,
    color: '#7C3AED',
    bg: '#EDE9FE',
    badge: 'IF',
    desc: 'Evaluates AND/OR rules (eq, neq, contains, gt, lt, regex, isEmpty) into True / False ports',
    defaultConfig: {
      combinator: 'AND',
      rules: [{ left: '{{ $trigger.body.amount }}', operator: 'gt', right: '1000' }]
    },
    configFields: [
      {
        key: 'combinator',
        label: 'Combinator',
        type: 'select',
        options: [
          { label: 'AND (All rules match)', value: 'AND' },
          { label: 'OR (Any rule matches)', value: 'OR' }
        ]
      },
      { key: 'rules', label: 'Condition Rules', type: 'ruleList', expressionEnabled: true },
      { key: 'expression', label: 'Or Raw Jexl Boolean Expression', type: 'text', placeholder: '$node.Quote.totalAmount > 5000', expressionEnabled: true }
    ],
    getOutputHandles: () => [
      { id: 'true', label: 'True', type: 'source', color: '#16A34A' },
      { id: 'false', label: 'False', type: 'source', color: '#DC2626' },
      { id: 'error', label: 'Error', type: 'source', color: '#EA580C' }
    ]
  },
  {
    type: 'SWITCH',
    label: 'Switch Router',
    category: 'LOGIC',
    icon: Sliders,
    color: '#6D28D9',
    bg: '#EDE9FE',
    badge: 'Switch',
    desc: 'Routes dynamically to named branches or Default fallback',
    defaultConfig: {
      valueExpression: '{{ $trigger.body.category }}',
      branches: [
        { id: 'branch_0', label: 'Branch 0', operator: 'eq', right: 'VIP' },
        { id: 'branch_1', label: 'Branch 1', operator: 'eq', right: 'STANDARD' }
      ]
    },
    configFields: [
      { key: 'valueExpression', label: 'Subject Expression', type: 'text', placeholder: '{{ $trigger.body.category }}', expressionEnabled: true },
      { key: 'branches', label: 'Named Branches', type: 'switchBranches', expressionEnabled: true }
    ],
    getOutputHandles: (node) => {
      const branches = node?.config?.branches || node?.data?.branches || [
        { id: 'branch_0', label: 'Branch 0' },
        { id: 'branch_1', label: 'Branch 1' }
      ];
      return [
        ...branches.map((b, idx) => ({
          id: b.port || b.id || `branch_${idx}`,
          label: b.label || `Branch ${idx}`,
          type: 'source',
          color: '#7C3AED'
        })),
        { id: 'default', label: 'Default', type: 'source', color: '#64748B' },
        { id: 'error', label: 'Error', type: 'source', color: '#EA580C' }
      ];
    }
  },
  {
    type: 'SET_TRANSFORM',
    label: 'Set / Transform JSON',
    category: 'LOGIC',
    icon: Hash,
    color: '#4F46E5',
    bg: '#E0E7FF',
    badge: 'Transform',
    desc: 'Create, rename, or compute JSON fields with safe Jexl expressions',
    defaultConfig: {
      assignments: [{ key: 'customerName', value: '{{ $trigger.body.name | trim }}' }],
      keepOnlySet: false,
      writeToVars: true
    },
    configFields: [
      { key: 'assignments', label: 'Field Mappings', type: 'keyValue', expressionEnabled: true },
      { key: 'jsonTemplate', label: 'JSON Template (Optional)', type: 'json', placeholder: '{"totalWithFee": "{{ $node.Quote.totalAmount + 100 }}"}', expressionEnabled: true },
      { key: 'keepOnlySet', label: 'Keep Only Set Fields', type: 'boolean' },
      { key: 'writeToVars', label: 'Sync Fields to $vars', type: 'boolean' }
    ],
    getOutputHandles: () => [
      { id: 'main', label: 'Next', type: 'source', color: '#4F46E5' },
      { id: 'error', label: 'Error', type: 'source', color: '#EA580C' }
    ]
  },
  {
    type: 'SUB_FLOW',
    label: 'Sub-Flow Subroutine',
    category: 'LOGIC',
    icon: Workflow,
    color: '#7C3AED',
    bg: '#EDE9FE',
    badge: 'Sub-Flow',
    desc: 'Invokes another published flow as a reusable subroutine',
    defaultConfig: {
      targetFlowId: '',
      inputVars: '{}'
    },
    configFields: [
      { key: 'targetFlowId', label: 'Target Published Flow ID', type: 'number', placeholder: 'e.g. 28', expressionEnabled: false },
      { key: 'inputVars', label: 'Input Parameters JSON', type: 'json', placeholder: '{"phone": "{{ $trigger.body.phone }}"}', expressionEnabled: true }
    ],
    getOutputHandles: () => [
      { id: 'main', label: 'Completed', type: 'source', color: '#7C3AED' },
      { id: 'error', label: 'Error', type: 'source', color: '#EA580C' }
    ]
  },
  {
    type: 'HTTP_REQUEST',
    label: 'HTTP Request (SSRF Safe)',
    category: 'ACTIONS',
    icon: Globe,
    color: '#0284C7',
    bg: '#E0F2FE',
    badge: 'HTTP',
    desc: 'Calls external REST APIs (GET/POST/PUT/PATCH) with 5s timeout & SSRF IP block',
    defaultConfig: {
      method: 'POST',
      url: 'https://api.example.com/webhook',
      queryParams: [],
      headers: [{ key: 'Content-Type', value: 'application/json' }],
      bodyJson: '{}',
      timeoutMs: 5000
    },
    configFields: [
      {
        key: 'method',
        label: 'HTTP Method',
        type: 'select',
        options: [
          { label: 'GET', value: 'GET' },
          { label: 'POST', value: 'POST' },
          { label: 'PUT', value: 'PUT' },
          { label: 'PATCH', value: 'PATCH' }
        ]
      },
      { key: 'url', label: 'Request URL (https://)', type: 'text', placeholder: 'https://api.example.com/orders', expressionEnabled: true },
      { key: 'queryParams', label: 'Query Parameters', type: 'keyValue', expressionEnabled: true },
      { key: 'headers', label: 'Headers', type: 'keyValue', expressionEnabled: true },
      { key: 'bodyJson', label: 'JSON Request Body', type: 'json', placeholder: '{"orderId": "{{ $trigger.body.id }}"}', expressionEnabled: true },
      { key: 'timeoutMs', label: 'Timeout (ms, max 15000)', type: 'number' }
    ],
    getOutputHandles: () => [
      { id: 'main', label: 'Success (2xx)', type: 'source', color: '#0284C7' },
      { id: 'error', label: 'On Error', type: 'source', color: '#EA580C' }
    ]
  },
  {
    type: 'UNIFIED_QUOTE',
    label: 'Unified Price Quote',
    category: 'ACTIONS',
    icon: Calculator,
    color: '#0D9488',
    bg: '#CCFBF1',
    badge: 'Quote',
    desc: 'Calculates itemized tariff + GST using Unified Catalog pricing modes',
    defaultConfig: {
      offeringId: '',
      checkIn: '',
      checkOut: '',
      quantity: '1',
      adults: '2'
    },
    configFields: [
      { key: 'offeringId', label: 'Offering / Room ID', type: 'text', placeholder: '{{ $trigger.body.offeringId }}', expressionEnabled: true },
      { key: 'checkIn', label: 'Check-In / Date', type: 'text', placeholder: '{{ $trigger.body.checkIn }}', expressionEnabled: true },
      { key: 'checkOut', label: 'Check-Out Date', type: 'text', placeholder: '{{ $trigger.body.checkOut }}', expressionEnabled: true },
      { key: 'quantity', label: 'Quantity / Units / Rooms', type: 'text', placeholder: '1', expressionEnabled: true },
      { key: 'adults', label: 'Adults / Guests', type: 'text', placeholder: '2', expressionEnabled: true }
    ],
    getOutputHandles: () => [
      { id: 'main', label: 'Quote Ready', type: 'source', color: '#0D9488' },
      { id: 'error', label: 'Error', type: 'source', color: '#EA580C' }
    ]
  },
  {
    type: 'SEND_EMAIL',
    label: 'Send Email (SMTP)',
    category: 'MESSAGING',
    icon: Mail,
    color: '#2563EB',
    bg: '#DBEAFE',
    badge: 'Email',
    desc: 'Dispatches templated transactional email via configured SMTP',
    defaultConfig: {
      to: '{{ $trigger.body.email }}',
      subject: 'Update from {{ $tenant.name }}',
      text: 'Hello {{ $trigger.body.name }}, thank you for reaching out!'
    },
    configFields: [
      { key: 'to', label: 'Recipient Email', type: 'text', placeholder: '{{ $trigger.body.email }}', expressionEnabled: true },
      { key: 'subject', label: 'Subject Line', type: 'text', placeholder: 'Booking Confirmation', expressionEnabled: true },
      { key: 'text', label: 'Message Body', type: 'textarea', placeholder: 'Plain text email body...', expressionEnabled: true },
      { key: 'html', label: 'Optional HTML Body', type: 'textarea', placeholder: '<p>HTML content...</p>', expressionEnabled: true }
    ],
    getOutputHandles: () => [
      { id: 'main', label: 'Sent', type: 'source', color: '#2563EB' },
      { id: 'error', label: 'Error', type: 'source', color: '#EA580C' }
    ]
  },
  {
    type: 'SEND_WHATSAPP',
    label: 'Send WhatsApp (DAG)',
    category: 'MESSAGING',
    icon: Send,
    color: '#16A34A',
    bg: '#DCFCE7',
    badge: 'WhatsApp',
    desc: 'Dispatches dynamic WhatsApp message using Jexl expressions from upstream nodes',
    defaultConfig: {
      to: '{{ $trigger.phone || $trigger.body.phone }}',
      text: 'Hi {{ $trigger.body.name }}, your update is ready!',
      mediaUrl: ''
    },
    configFields: [
      { key: 'to', label: 'Recipient Phone (E.164)', type: 'text', placeholder: '{{ $trigger.body.phone }}', expressionEnabled: true },
      { key: 'text', label: 'WhatsApp Message Text', type: 'textarea', maxLength: 4096, placeholder: 'Hello {{ $trigger.body.name }}...', expressionEnabled: true },
      { key: 'mediaUrl', label: 'Media URL (Optional)', type: 'text', placeholder: 'https://...', expressionEnabled: true }
    ],
    getOutputHandles: () => [
      { id: 'main', label: 'Dispatched', type: 'source', color: '#16A34A' },
      { id: 'error', label: 'Error', type: 'source', color: '#EA580C' }
    ]
  },
  {
    type: 'CREATE_LEAD_OR_ENQUIRY',
    label: 'Create Lead / Enquiry',
    category: 'ACTIONS',
    icon: Building,
    color: '#0D9488',
    bg: '#CCFBF1',
    badge: 'Lead / Enquiry',
    desc: 'Creates a Hospitality Enquiry or CRM Record from form submission or trigger data',
    defaultConfig: {
      entityMode: 'ENQUIRY',
      status: 'NEW',
      notes: 'Captured via {{ $trigger.formName || "Workflow" }}'
    },
    configFields: [
      { key: 'entityMode', label: 'Record Type', type: 'select', options: [{ label: 'Enquiry', value: 'ENQUIRY' }, { label: 'CRM Deal', value: 'CRM_RECORD' }, { label: 'Both', value: 'BOTH' }] },
      { key: 'status', label: 'Initial Status', type: 'select', options: ['NEW', 'CONTACTED', 'QUALIFIED', 'QUOTED'] },
      { key: 'notes', label: 'Notes', type: 'textarea', expressionEnabled: true }
    ],
    getOutputHandles: () => [
      { id: 'main', label: 'Created', type: 'source', color: '#0D9488' },
      { id: 'error', label: 'Error', type: 'source', color: '#EA580C' }
    ]
  },
  {
    type: 'CREATE_TASK',
    label: 'Create Team Task',
    category: 'ACTIONS',
    icon: CheckCircle2,
    color: '#2563EB',
    bg: '#DBEAFE',
    badge: 'Task',
    desc: 'Creates a follow-up task linked to the customer contact and enquiry',
    defaultConfig: {
      title: 'Follow up with {{ $trigger.contact.name || "Lead" }}',
      priority: 'HIGH',
      dueInMinutes: 60
    },
    configFields: [
      { key: 'title', label: 'Task Title', type: 'text', expressionEnabled: true },
      { key: 'description', label: 'Description', type: 'textarea', expressionEnabled: true },
      { key: 'priority', label: 'Priority', type: 'select', options: ['LOW', 'NORMAL', 'HIGH', 'URGENT'] },
      { key: 'dueInMinutes', label: 'Due In Minutes', type: 'number' }
    ],
    getOutputHandles: () => [
      { id: 'main', label: 'Created', type: 'source', color: '#2563EB' },
      { id: 'error', label: 'Error', type: 'source', color: '#EA580C' }
    ]
  },
  {
    type: 'ASSIGN_OWNER',
    label: 'Assign Owner (Specific / Round-Robin)',
    category: 'ACTIONS',
    icon: UserCheck,
    color: '#7C3AED',
    bg: '#EDE9FE',
    badge: 'Assign',
    desc: 'Assigns enquiry/task/deal to a specific staff member or round-robin across AGENT/MANAGER roles',
    defaultConfig: {
      mode: 'ROUND_ROBIN',
      userId: '',
      roles: 'AGENT,MANAGER'
    },
    configFields: [
      { key: 'mode', label: 'Mode', type: 'select', options: [{ label: 'Round-Robin', value: 'ROUND_ROBIN' }, { label: 'Specific User', value: 'SPECIFIC' }] },
      { key: 'userId', label: 'User ID (for Specific)', type: 'text', expressionEnabled: true },
      { key: 'roles', label: 'Eligible Roles (Round-Robin)', type: 'text', placeholder: 'AGENT,MANAGER' }
    ],
    getOutputHandles: () => [
      { id: 'main', label: 'Assigned', type: 'source', color: '#7C3AED' },
      { id: 'error', label: 'Error', type: 'source', color: '#EA580C' }
    ]
  },
  {
    type: 'NOTIFY_TEAM',
    label: 'Notify Team',
    category: 'ACTIONS',
    icon: Zap,
    color: '#D97706',
    bg: '#FEF3C7',
    badge: 'Notify',
    desc: 'Creates an in-app notification alert and optional email notice for assigned staff',
    defaultConfig: {
      title: 'New Lead Ready',
      message: 'New submission from {{ $trigger.contact.name || $trigger.phone }}',
      sendEmail: false
    },
    configFields: [
      { key: 'title', label: 'Alert Title', type: 'text', expressionEnabled: true },
      { key: 'message', label: 'Alert Message', type: 'textarea', expressionEnabled: true },
      { key: 'userId', label: 'Target User ID (Optional)', type: 'text', expressionEnabled: true }
    ],
    getOutputHandles: () => [
      { id: 'main', label: 'Notified', type: 'source', color: '#D97706' },
      { id: 'error', label: 'Error', type: 'source', color: '#EA580C' }
    ]
  },
  {
    type: 'SCHEDULE_FOLLOWUP',
    label: 'Schedule Follow-Up',
    category: 'TIMING',
    icon: Clock,
    color: '#0284C7',
    bg: '#E0F2FE',
    badge: 'Follow-Up',
    desc: 'Queues delayed WhatsApp follow-up in sarvya-worker checking opt-in consent & 24h window',
    defaultConfig: {
      delayMinutes: 60,
      to: '{{ $trigger.phone || $trigger.contact.phone_e164 }}',
      templateName: '',
      messageBody: 'Hi! Checking in regarding your enquiry.'
    },
    configFields: [
      { key: 'delayMinutes', label: 'Delay (Minutes)', type: 'number' },
      { key: 'to', label: 'Recipient Phone', type: 'text', expressionEnabled: true },
      { key: 'templateName', label: 'Approved Template Name (if >24h)', type: 'text', expressionEnabled: true },
      { key: 'messageBody', label: 'Message Body (within 24h)', type: 'textarea', expressionEnabled: true }
    ],
    getOutputHandles: () => [
      { id: 'main', label: 'Scheduled', type: 'source', color: '#0284C7' },
      { id: 'error', label: 'Error', type: 'source', color: '#EA580C' }
    ]
  }
];

// Fallback & mapping dictionary for legacy node types
export const LEGACY_NODE_TYPE_MAP = {
  START: 'TRIGGER_WHATSAPP',
  MESSAGE: 'SEND_MESSAGE',
  BUTTON_MENU: 'SEND_MESSAGE',
  INTERACTIVE_MENU: 'SEND_MESSAGE',
  ASK_INPUT: 'COLLECT_INPUT',
  INPUT_COLLECTION: 'COLLECT_INPUT',
  QUESTION: 'COLLECT_INPUT',
  BUSINESS_ACTION: 'CATALOG_BOOKING',
  CONFIRMATION: 'SEND_MESSAGE',
  PAYMENT: 'SEND_MESSAGE',
  QUOTATION: 'CATALOG_BOOKING',
  API_INTEGRATION: 'HTTP_WEBHOOK',
  ACTION_API: 'HTTP_WEBHOOK',
  API_ACTION: 'HTTP_WEBHOOK',
  DELAY: 'WAIT_DELAY',
  HANDOFF: 'HUMAN_HANDOFF',
  END: 'END',
  INAPP_BRIDGE: 'OPEN_INAPP_EXPERIENCE',
  INTERACTIVE_APP: 'OPEN_INAPP_EXPERIENCE',
  SEND_CTA_URL: 'CTA_URL',
  CALL_SUBFLOW: 'SUB_FLOW',
  SUBFLOW: 'SUB_FLOW'
};

/**
 * Resolves full node metadata by node type, with fallback for legacy types
 */
export function getNodeDefinition(type) {
  if (!type) return NODE_DEFINITIONS[0];
  const direct = NODE_DEFINITIONS.find(d => d.type === type);
  if (direct) return direct;

  const mappedType = LEGACY_NODE_TYPE_MAP[type];
  if (mappedType) {
    const mapped = NODE_DEFINITIONS.find(d => d.type === mappedType);
    if (mapped) return { ...mapped, type, canonicalType: mappedType };
  }

  // Generic fallback
  return {
    type,
    label: type.replace(/_/g, ' '),
    category: 'ACTIONS',
    icon: Database,
    color: '#64748B',
    bg: '#F1F5F9',
    badge: 'Node',
    desc: 'Custom workflow step',
    defaultConfig: {},
    getOutputHandles: () => [{ id: 'default', label: 'Next Step', type: 'source' }]
  };
}
