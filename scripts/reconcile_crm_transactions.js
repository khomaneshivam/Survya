#!/usr/bin/env node
/**
 * scripts/reconcile_crm_transactions.js
 *
 * Reconciles CRM won/confirmed enquiries with Orders & Bookings (universal_transactions).
 * Default mode is DRY-RUN (read-only audit).
 * Pass --apply to perform idempotent synchronization.
 *
 * Usage:
 *   node scripts/reconcile_crm_transactions.js [--tenant=1] [--apply]
 */

const { db } = require('../src/config/database');
const enquiryService = require('../src/services/enquiryService');

function parseArgs() {
  const args = process.argv.slice(2);
  let tenantId = 1;
  let apply = false;

  for (const arg of args) {
    if (arg.startsWith('--tenant=')) {
      tenantId = parseInt(arg.split('=')[1], 10) || 1;
    } else if (arg === '--apply') {
      apply = true;
    }
  }

  return { tenantId, apply };
}

async function main() {
  const { tenantId, apply } = parseArgs();
  console.log(`\n======================================================`);
  console.log(`  SARVYA CRM & TRANSACTION RECONCILIATION ENGINE`);
  console.log(`  Mode: ${apply ? 'APPLY (Live Updates)' : 'DRY RUN (Read-Only Inspection)'}`);
  console.log(`  Target Tenant: ${tenantId}`);
  console.log(`======================================================\n`);

  // 1. Fetch won & confirmed enquiries
  const wonEnquiries = db.prepare(`
    SELECT e.*, 
           (SELECT COUNT(*) FROM quotes q WHERE q.enquiry_id = e.id) as quote_count,
           (SELECT q.total FROM quotes q WHERE q.enquiry_id = e.id ORDER BY q.id DESC LIMIT 1) as latest_quote_total,
           (SELECT q.status FROM quotes q WHERE q.enquiry_id = e.id ORDER BY q.id DESC LIMIT 1) as latest_quote_status
    FROM booking_enquiries e
    WHERE e.tenant_id = ? AND e.status IN ('WON', 'CONFIRMED') AND COALESCE(e.delete_status, 0) = 0
    ORDER BY e.id ASC
  `).all(tenantId);

  console.log(`Found ${wonEnquiries.length} WON/CONFIRMED enquiries for tenant ${tenantId}.`);

  let missingTxnCount = 0;
  let draftQuoteCount = 0;
  let alreadySyncedCount = 0;

  for (const enq of wonEnquiries) {
    const refCode = `TXN-ENQ-${enq.id}`;
    const txn = db.prepare('SELECT id, reference_code, grand_total, fulfillment_status FROM universal_transactions WHERE reference_code = ?').get(refCode);

    const isMissingTxn = !txn;
    const isDraftQuote = enq.latest_quote_status === 'DRAFT';

    if (isMissingTxn) missingTxnCount++;
    if (isDraftQuote) draftQuoteCount++;
    if (!isMissingTxn && !isDraftQuote) alreadySyncedCount++;

    console.log(`\n- Enquiry #${enq.id} (${enq.guest_name}, ${enq.phone_e164}):`);
    console.log(`    Status: ${enq.status} | Dates: ${enq.check_in} -> ${enq.check_out}`);
    console.log(`    Quote Total: ₹${enq.latest_quote_total || 0} (${enq.latest_quote_status || 'NO_QUOTE'})`);
    console.log(`    Orders & Bookings Ref: ${txn ? `EXISTS (ID: ${txn.id}, Status: ${txn.fulfillment_status})` : 'MISSING'}`);

    if (apply && (isMissingTxn || isDraftQuote)) {
      try {
        enquiryService.syncWonEnquiryToFulfillmentAndCrm(tenantId, enq.id);
        console.log(`    -> [APPLIED] Synchronized enquiry #${enq.id} to universal_transactions.`);
      } catch (err) {
        console.error(`    -> [ERROR] Failed to synchronize enquiry #${enq.id}:`, err.message);
      }
    }
  }

  console.log(`\n------------------------------------------------------`);
  console.log(`Summary:`);
  console.log(`  Total Won/Confirmed Enquiries: ${wonEnquiries.length}`);
  console.log(`  Already Synchronized:          ${alreadySyncedCount}`);
  console.log(`  Missing in universal_txns:     ${missingTxnCount}`);
  console.log(`  Draft Quotes Requiring Accept: ${draftQuoteCount}`);
  console.log(`------------------------------------------------------`);

  if (!apply && (missingTxnCount > 0 || draftQuoteCount > 0)) {
    console.log(`\nTo synchronize missing transactions and update quotes, re-run with --apply:`);
    console.log(`  node scripts/reconcile_crm_transactions.js --tenant=${tenantId} --apply\n`);
  } else {
    console.log(`\nReconciliation check complete.\n`);
  }
}

main().catch(err => {
  console.error('[Reconciliation Error]', err);
  process.exit(1);
});
