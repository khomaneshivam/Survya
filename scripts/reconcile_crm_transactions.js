#!/usr/bin/env node
/**
 * scripts/reconcile_crm_transactions.js
 *
 * Reconciles CRM won/confirmed enquiries with Orders & Bookings (universal_transactions).
 * Default mode is DRY-RUN (read-only audit).
 * Pass --apply to perform idempotent synchronization.
 *
 * Usage:
 *   node scripts/reconcile_crm_transactions.js [--tenant=1] [--apply] [--dry-run]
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
    } else if (arg === '--dry-run') {
      apply = false;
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
           (SELECT q.subtotal FROM quotes q WHERE q.enquiry_id = e.id ORDER BY q.id DESC LIMIT 1) as latest_quote_subtotal,
           (SELECT q.tax_total FROM quotes q WHERE q.enquiry_id = e.id ORDER BY q.id DESC LIMIT 1) as latest_quote_tax,
           (SELECT q.status FROM quotes q WHERE q.enquiry_id = e.id ORDER BY q.id DESC LIMIT 1) as latest_quote_status
    FROM booking_enquiries e
    WHERE e.tenant_id = ? AND e.status IN ('WON', 'CONFIRMED') AND COALESCE(e.delete_status, 0) = 0
    ORDER BY e.id ASC
  `).all(tenantId);

  console.log(`Found ${wonEnquiries.length} WON/CONFIRMED enquiries for tenant ${tenantId}.`);

  let missingTxnCount = 0;
  let draftQuoteCount = 0;
  let alreadySyncedCount = 0;
  let potentialDuplicateCount = 0;

  for (const enq of wonEnquiries) {
    const refCode = `TXN-ENQ-${enq.id}`;
    const txn = db.prepare('SELECT id, reference_code, grand_total, fulfillment_status, payment_status FROM universal_transactions WHERE reference_code = ?').get(refCode);

    const isMissingTxn = !txn;
    const isDraftQuote = enq.latest_quote_status === 'DRAFT' || enq.latest_quote_status === 'SENT';

    const serviceDate = enq.check_in ? String(enq.check_in).split('T')[0] : null;
    const serviceEndDate = enq.check_out ? String(enq.check_out).split('T')[0] : null;

    // Cross-reference duplicate detection
    let potentialDuplicates = [];
    if (serviceDate && enq.phone_e164) {
      potentialDuplicates = db.prepare(`
        SELECT id, reference_code, transaction_type, customer_phone, service_date, service_end_date, grand_total, fulfillment_status, payment_status
        FROM universal_transactions
        WHERE tenant_id = ? 
          AND customer_phone = ? 
          AND service_date = ? 
          AND (service_end_date = ? OR (? IS NULL AND service_end_date IS NULL))
          AND reference_code != ?
          AND COALESCE(delete_status, 0) = 0
      `).all(tenantId, enq.phone_e164, serviceDate, serviceEndDate, serviceEndDate, refCode);
    }

    if (potentialDuplicates.length > 0) {
      potentialDuplicateCount++;
    }

    if (isMissingTxn) missingTxnCount++;
    if (enq.latest_quote_status === 'DRAFT') draftQuoteCount++;
    if (!isMissingTxn && !isDraftQuote) alreadySyncedCount++;

    const grandTotal = Number(enq.latest_quote_total || 0);
    const subtotal = Number(enq.latest_quote_subtotal || grandTotal);

    console.log(`\n- Enquiry #${enq.id} (${enq.guest_name}, ${enq.phone_e164}):`);
    console.log(`    Status: ${enq.status} | Dates: ${enq.check_in} -> ${enq.check_out}`);
    console.log(`    Quote Total: ₹${grandTotal} (${enq.latest_quote_status || 'NO_QUOTE'})`);
    console.log(`    Orders & Bookings Ref: ${txn ? `EXISTS (ID: ${txn.id}, Status: ${txn.fulfillment_status}, Payment: ${txn.payment_status})` : 'MISSING'}`);

    if (potentialDuplicates.length > 0) {
      console.log(`    [WARNING] Potential cross-reference duplicate detected in universal_transactions:`);
      for (const dup of potentialDuplicates) {
        console.log(`      -> Txn #${dup.id} [${dup.reference_code}]: ${dup.service_date} -> ${dup.service_end_date}, Total: ₹${dup.grand_total}, Fulfillment: ${dup.fulfillment_status}`);
      }
    }

    // Print proposed schema mapping in dry-run mode or when missing
    if (!apply || isMissingTxn) {
      console.log(`    Proposed Schema Mapping:`);
      console.log(`      reference_code:     ${refCode}`);
      console.log(`      transaction_type:   HOSPITALITY_STAY`);
      console.log(`      customer_phone:     ${enq.phone_e164}`);
      console.log(`      customer_name:      ${enq.guest_name || 'Guest'}`);
      console.log(`      service_date:       ${serviceDate || 'N/A'}`);
      console.log(`      service_end_date:   ${serviceEndDate || 'N/A'}`);
      console.log(`      subtotal_amount:    ₹${subtotal}`);
      console.log(`      grand_total:        ₹${grandTotal}`);
      console.log(`      fulfillment_status: CONFIRMED`);
      console.log(`      payment_status:     PAID`);
    }

    if (apply && (isMissingTxn || isDraftQuote)) {
      if (potentialDuplicates.length > 0 && isMissingTxn) {
        console.log(`    -> [SKIPPED WRITE] Refusing to automatically create duplicate transaction for enquiry #${enq.id} due to existing cross-reference match.`);
      } else {
        try {
          enquiryService.syncWonEnquiryToFulfillmentAndCrm(tenantId, enq.id);
          console.log(`    -> [APPLIED] Synchronized enquiry #${enq.id} to universal_transactions.`);
        } catch (err) {
          console.error(`    -> [ERROR] Failed to synchronize enquiry #${enq.id}:`, err.message);
        }
      }
    }
  }

  console.log(`\n------------------------------------------------------`);
  console.log(`Summary:`);
  console.log(`  Total Won/Confirmed Enquiries: ${wonEnquiries.length}`);
  console.log(`  Already Synchronized:          ${alreadySyncedCount}`);
  console.log(`  Missing in universal_txns:     ${missingTxnCount}`);
  console.log(`  Draft Quotes Requiring Accept: ${draftQuoteCount}`);
  console.log(`  Potential Duplicates Detected: ${potentialDuplicateCount}`);
  console.log(`------------------------------------------------------`);

  if (!apply && (missingTxnCount > 0 || draftQuoteCount > 0)) {
    console.log(`\nTo synchronize missing transactions and update quotes safely, re-run with --apply:`);
    console.log(`  node scripts/reconcile_crm_transactions.js --tenant=${tenantId} --apply\n`);
  } else {
    console.log(`\nReconciliation check complete.\n`);
  }
}

main().catch(err => {
  console.error('[Reconciliation Error]', err);
  process.exit(1);
});
