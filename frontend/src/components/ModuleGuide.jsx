import React, { useState } from 'react';
import { CircleHelp, ChevronDown } from 'lucide-react';

// Contextual onboarding strip copied from UI UX redesign & synced with Forms module.
const GUIDE = {
  dashboard: ['See what’s happening across your workspace.', 'Review messaging and pipeline totals, or open the inbox to follow up with a customer. The date filter applies to the campaign views, not the workspace totals.'],
  inbox: ['Read and respond to customer conversations in one place.', 'Choose a thread to see its history, reply, and review linked contacts, bookings, or orders.'],
  enquiries: ['Keep track of leads from first contact to confirmed business.', 'Find contacts, review enquiry details, update the pipeline stage, and follow up on quotes.'],
  forms: ['Build hosted intake forms, embed scripts, and tracked CTA links.', 'Capture submissions with UTM attribution, contact deduplication, and automated workflow triggers.'],
  broadcast: ['Plan and track a WhatsApp campaign.', 'Choose an approved template and an opted-in audience, preview the message, then use the existing schedule and delivery tracking controls.'],
  links: ['Give customers a direct way to start a chat.', 'Create a shareable link or QR code and preview the customer-facing entry page.'],
  flows: ['Build the steps a customer sees in a WhatsApp conversation.', 'Use the visual editor to configure triggers and responses. Preview or simulate before publishing.'],
  automation: ['Configure rules and templates for routine conversations.', 'Start from a template or build a workflow. Test the branches before enabling it.'],
  autoreply: ['Manage the rules behind automatic replies.', 'Choose a template, configure triggers and responses, and test the workflow before enabling it.'],
  flowStudio: ['Review and manage the workflows used across a workspace.', 'Check triggers and how flows interact before activating a workflow.'],
  ai: ['Set up AI-assisted replies and define their limits.', 'Review workspace prompts, knowledge, and safety controls before using suggested replies.'],
  reports: ['See how your messages and operations are performing.', 'Review delivery and read rates, compare activity, and export reports when needed.'],
  domain_hub: ['Find the business tools available for your industry.', 'Open the relevant catalog, inventory, booking, or workflow module from this workspace.'],
  masters: ['Manage the reusable lists that other modules rely on.', 'Edit shared reference records such as categories, resources, or other business options.'],
  catalog: ['Manage what customers can browse or book.', 'Review offerings, descriptions, prices, and availability. Use the e-commerce module for SKU-level stock and warehouses.'],
  transactions: ['Track bookings and orders created through your workspace.', 'Open a record to review customer information, fulfilment, or payment details.'],
  inventory: ['Manage room availability and rates by date.', 'Choose a property and adjust room inventory or pricing in the calendar.'],
  ecom_dashboard: ['See how your store is performing.', 'Review sales, margin, stock alerts, and order activity before opening a detailed module.'],
  ecom_catalog: ['Set up products, variants, and selling prices.', 'Create SKUs, assign tax categories, and use the available CSV tools for bulk updates.'],
  ecom_inventory: ['Track available and reserved stock across warehouses.', 'Review the stock ledger and record authorised transfers or adjustments.'],
  ecom_procurement: ['Manage suppliers, purchase orders, and incoming goods.', 'Open a purchase order to review quantities, receipts, and supplier balances.'],
  ecom_orders: ['Manage customer orders from packing to delivery.', 'Review payments, shipments, tracking, and invoices for each order.'],
  ecom_returns: ['Record returns and decide what happens to returned stock.', 'Review inspections, restock eligible items, and track refunds or credit notes.'],
  ecom_promotions: ['Create customer discounts and define when they apply.', 'Set up coupons, redemption limits, and shipping promotions.'],
  ecom_finance: ['Review store expenses, GST, and profit and loss.', 'Check invoices, GST registers, expenses, and credit notes before reporting.'],
  ecom_settings: ['Set the rules that apply to store checkout and fulfilment.', 'Review seller tax details, shipping thresholds, COD, and stock deduction rules.'],
  inapp_studio: ['Build and preview a customer-facing experience.', 'Configure screens, forms, branding, and publishing settings, then preview on mobile.'],
  connect: ['Connect the services your workspace uses.', 'Manage WhatsApp lines, webhooks, and supported integrations from this screen.'],
  settings: ['Manage your account and the settings available to your role.', 'Workspace admins can also manage team access and workspace-level preferences.'],
  admin: ['Oversee platform users, workspaces, and system operations.', 'Review access, connected services, compliance records, and queue activity.'],
  payouts: ['Reconcile merchant payments and settlement records.', 'Compare payment details and statuses before taking any action.'],
  pricing: ['Compare plans and available modules.', 'Review what each plan includes before choosing a workspace setup.']
};

function getHidden() {
  try { return localStorage.getItem('survya_redesign_hide_guides') === 'true'; }
  catch { return false; }
}

export default function ModuleGuide({ page }) {
  const [hidden, setHidden] = useState(getHidden);
  const [expandedFor, setExpandedFor] = useState(null);
  const [lead, detail] = GUIDE[page.id] || [page.description, ''];
  const expanded = expandedFor === page.id && !hidden;
  function toggleGuides() {
    const next = !hidden;
    setHidden(next);
    setExpandedFor(null);
    try { localStorage.setItem('survya_redesign_hide_guides', String(next)); } catch {}
  }
  return (
    <aside className="module-guide" aria-label="Page guide">
      <div className="module-guide-context">
        <span>{page.module}</span><span aria-hidden="true">/</span><strong>{page.title}</strong>
      </div>
      {!hidden && <div className="module-guide-copy">{lead}</div>}
      <div className="module-guide-actions">
        {!hidden && detail && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls="module-guide-detail"
            onClick={() => setExpandedFor(expanded ? null : page.id)}
          >
            <CircleHelp size={15} aria-hidden="true" /> <span>Quick guide</span>
            <ChevronDown size={12} aria-hidden="true" />
          </button>
        )}
        <button className="module-guide-toggle" type="button" onClick={toggleGuides}>
          {hidden ? 'Show page guides' : 'Hide guides'}
        </button>
      </div>
      <p id="module-guide-detail" className="module-guide-detail" hidden={!expanded}>{detail}</p>
    </aside>
  );
}
