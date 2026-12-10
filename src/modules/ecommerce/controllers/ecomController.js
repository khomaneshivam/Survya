import storeService from "../services/ecomStoreService.js";
import catalogService from "../services/ecomCatalogService.js";
import inventoryService from "../services/ecomInventoryService.js";
import pricingEngine from "../services/ecomPricingEngine.js";
import procurementService from "../services/ecomProcurementService.js";
import cartCheckoutService from "../services/ecomCartCheckoutService.js";
import fulfillmentService from "../services/ecomOrderFulfillmentService.js";
import paymentService from "../services/ecomPaymentService.js";
import returnsService from "../services/ecomReturnsService.js";
import invoiceService from "../services/ecomInvoiceService.js";
import analyticsService from "../services/ecomAnalyticsService.js";
import blueprintService from "../services/ecomBlueprintService.js";
import { db, isPlatformAdmin, entitlementService, listBusinessTypeCapabilities } from "../../../shared/index.js";

function tenantIdFromReq(req) {
  return Number(req.user?.tenant_id || 1);
}

function actorFromReq(req) {
  return String(req.user?.id || "system");
}

function handleErr(res, err) {
  const status = err.statusCode || 500;
  return res.status(status).json({
    success: false,
    code: err.code || undefined,
    message: err.message || "Operation failed"
  });
}

// =========================================================================
// CAPABILITIES, ENTITLEMENTS & STORE CONFIG
// =========================================================================
async function getCapabilitiesAndEntitlements(req, res) {
  try {
    const tenantId = tenantIdFromReq(req);
    const entitlements = entitlementService.getTenantEntitlements(tenantId, {
      isPlatformAdmin: Boolean(req.user?.is_platform_admin)
    });
    return res.status(200).json({
      success: true,
      data: {
        capabilities: listBusinessTypeCapabilities(),
        entitlements
      }
    });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function updateEntitlement(req, res) {
  try {
    const tenantId = Number(req.body?.tenantId || tenantIdFromReq(req));
    const { moduleCode, isEnabled, quotaLimit, config } = req.body || {};
    const updated = entitlementService.setTenantModuleEntitlement(tenantId, moduleCode, {
      isEnabled,
      quotaLimit,
      config,
      updatedBy: actorFromReq(req)
    });
    return res.status(200).json({ success: true, data: updated });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function getStore(req, res) {
  try {
    const store = storeService.getOrCreateStore(tenantIdFromReq(req), {
      storeId: req.query?.storeId || null,
      entityId: req.query?.entityId || null,
      actorUserId: actorFromReq(req)
    });
    return res.status(200).json({ success: true, data: store });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function updateStore(req, res) {
  try {
    const storeId = req.params?.storeId || req.body?.storeId || null;
    const updated = storeService.updateStore(tenantIdFromReq(req), storeId, req.body || {}, actorFromReq(req));
    return res.status(200).json({ success: true, data: updated });
  } catch (err) {
    return handleErr(res, err);
  }
}

// =========================================================================
// WAREHOUSES, BINS & ATTRIBUTES
// =========================================================================
async function listWarehouses(req, res) {
  try {
    const data = storeService.listWarehouses(tenantIdFromReq(req), req.query?.storeId || null);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function createWarehouse(req, res) {
  try {
    const data = storeService.createWarehouse(tenantIdFromReq(req), req.body?.storeId || null, req.body || {}, {
      isPlatformAdmin: Boolean(req.user?.is_platform_admin)
    });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function createBin(req, res) {
  try {
    const data = storeService.createStockLocationBin(tenantIdFromReq(req), req.params.warehouseId, req.body || {});
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function listAttributes(req, res) {
  try {
    const data = storeService.listAttributes(tenantIdFromReq(req), req.query?.storeId || null);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function upsertAttribute(req, res) {
  try {
    const data = storeService.upsertAttribute(tenantIdFromReq(req), req.body?.storeId || null, req.body || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

// =========================================================================
// PRODUCTS & VARIANTS
// =========================================================================
async function listProducts(req, res) {
  try {
    const data = catalogService.listProducts(tenantIdFromReq(req), req.query?.storeId || null, req.query || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function createProduct(req, res) {
  try {
    const data = catalogService.createProduct(tenantIdFromReq(req), req.body?.storeId || null, req.body || {}, {
      actorUserId: actorFromReq(req),
      isPlatformAdmin: Boolean(req.user?.is_platform_admin)
    });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function getProduct(req, res) {
  try {
    const data = catalogService.getProductById(tenantIdFromReq(req), req.params.id, req.query?.storeId || null);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function updateProduct(req, res) {
  try {
    const data = catalogService.updateProduct(tenantIdFromReq(req), req.body?.storeId || null, req.params.id, req.body || {}, actorFromReq(req));
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function deleteProduct(req, res) {
  try {
    const data = catalogService.softDeleteProduct(tenantIdFromReq(req), req.params.id, actorFromReq(req));
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function createVariant(req, res) {
  try {
    const data = catalogService.createVariant(tenantIdFromReq(req), req.body?.storeId || null, req.params.id, req.body || {}, actorFromReq(req));
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function updateVariant(req, res) {
  try {
    const data = catalogService.updateVariant(tenantIdFromReq(req), req.params.variantId, req.body || {}, actorFromReq(req));
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function importProductsCsv(req, res) {
  try {
    const csvText = req.body?.csvText || req.file?.buffer?.toString("utf8") || "";
    const data = catalogService.importProductsCsv(tenantIdFromReq(req), req.body?.storeId || null, csvText, actorFromReq(req));
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function exportProductsCsv(req, res) {
  try {
    const csv = catalogService.exportProductsCsv(tenantIdFromReq(req), req.query?.storeId || null);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="store-products.csv"');
    return res.status(200).send(csv);
  } catch (err) {
    return handleErr(res, err);
  }
}

// =========================================================================
// INVENTORY LEDGER & MOVEMENTS
// =========================================================================
async function getInventoryBalances(req, res) {
  try {
    const data = inventoryService.getInventoryBalances(tenantIdFromReq(req), req.query?.storeId || null, {
      warehouseId: req.query?.warehouseId || null,
      lowStockOnly: req.query?.lowStockOnly === "true" || req.query?.lowStockOnly === "1",
      search: req.query?.search || ""
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function getInventoryLedger(req, res) {
  try {
    const data = inventoryService.getInventoryLedger(tenantIdFromReq(req), req.query?.storeId || null, req.query || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function adjustInventory(req, res) {
  try {
    const b = req.body || {};
    const data = await inventoryService.postStockMovement(tenantIdFromReq(req), {
      storeId: b.storeId || null,
      warehouseId: b.warehouseId || null,
      variantId: b.variantId,
      movementType: b.movementType || (Number(b.delta || b.quantity) >= 0 ? "ADJUSTMENT_IN" : "ADJUSTMENT_OUT"),
      quantity: Math.abs(Number(b.quantity ?? b.delta ?? 0)),
      unitCost: b.unitCost ?? null,
      referenceType: b.referenceType || "MANUAL_ADJUSTMENT",
      referenceId: b.referenceId || null,
      reason: b.reason || "Manual stock adjustment",
      idempotencyKey: b.idempotencyKey || null,
      actorUserId: actorFromReq(req)
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function transferInventory(req, res) {
  try {
    const data = await inventoryService.transferStock(tenantIdFromReq(req), {
      ...(req.body || {}),
      actorUserId: actorFromReq(req)
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

// =========================================================================
// SUPPLIERS & PROCUREMENT
// =========================================================================
async function listSuppliers(req, res) {
  try {
    const data = procurementService.listSuppliers(tenantIdFromReq(req), req.query?.storeId || null, req.query || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function createSupplier(req, res) {
  try {
    const data = procurementService.createSupplier(tenantIdFromReq(req), req.body?.storeId || null, req.body || {}, actorFromReq(req));
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function updateSupplier(req, res) {
  try {
    const data = procurementService.updateSupplier(tenantIdFromReq(req), req.params.id, req.body || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function listPurchaseOrders(req, res) {
  try {
    const data = procurementService.listPurchaseOrders(tenantIdFromReq(req), req.query?.storeId || null, req.query || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function createPurchaseOrder(req, res) {
  try {
    const data = procurementService.createPurchaseOrder(tenantIdFromReq(req), req.body?.storeId || null, req.body || {}, actorFromReq(req));
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function receivePurchaseOrder(req, res) {
  try {
    const data = await procurementService.receiveGoodsAgainstPo(tenantIdFromReq(req), req.params.id, req.body || {}, actorFromReq(req));
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function createPurchaseInvoice(req, res) {
  try {
    const data = procurementService.createPurchaseInvoice(tenantIdFromReq(req), req.body?.storeId || null, req.body || {}, actorFromReq(req));
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function recordSupplierPayment(req, res) {
  try {
    const data = procurementService.recordSupplierPayment(tenantIdFromReq(req), req.body?.storeId || null, req.body || {}, actorFromReq(req));
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function createPurchaseReturn(req, res) {
  try {
    const data = await procurementService.createPurchaseReturn(tenantIdFromReq(req), req.body?.storeId || null, req.body || {}, actorFromReq(req));
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function getSupplierPayables(req, res) {
  try {
    const data = procurementService.getSupplierPayablesSummary(tenantIdFromReq(req), req.query?.storeId || null);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

// =========================================================================
// ORDERS, SHIPMENTS, PAYMENTS & RETURNS
// =========================================================================
async function listOrders(req, res) {
  try {
    const data = fulfillmentService.listOrders(tenantIdFromReq(req), req.query?.storeId || null, req.query || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function createManualOrder(req, res) {
  try {
    const data = await cartCheckoutService.checkoutOrder(
      tenantIdFromReq(req),
      req.body?.storeId || null,
      { ...(req.body || {}), orderSource: "MANUAL_POS", sourceChannel: "ADMIN_POS" },
      actorFromReq(req)
    );
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function getOrder(req, res) {
  try {
    const data = fulfillmentService.getOrderDetail(tenantIdFromReq(req), req.params.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function updateOrderStage(req, res) {
  try {
    const data = await fulfillmentService.transitionOrderStage(tenantIdFromReq(req), req.params.id, req.body?.stage, {
      notes: req.body?.notes || null,
      actorUserId: actorFromReq(req)
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function createShipment(req, res) {
  try {
    const data = await fulfillmentService.createShipment(tenantIdFromReq(req), req.params.id, req.body || {}, actorFromReq(req));
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function updateShipment(req, res) {
  try {
    const data = await fulfillmentService.updateShipmentStatus(tenantIdFromReq(req), req.params.shipmentId, req.body || {}, actorFromReq(req));
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function captureOrderPayment(req, res) {
  try {
    const data = await paymentService.captureOrderPayment(tenantIdFromReq(req), req.params.id, {
      ...(req.body || {}),
      actorUserId: actorFromReq(req)
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function getOrderInvoice(req, res) {
  try {
    const data = invoiceService.getSalesInvoiceByOrder(tenantIdFromReq(req), req.params.id);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function getOrderInvoiceHtml(req, res) {
  try {
    const html = invoiceService.renderSalesInvoiceHtml(tenantIdFromReq(req), req.params.id);
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(200).send(html);
  } catch (err) {
    return handleErr(res, err);
  }
}

async function listReturns(req, res) {
  try {
    const data = returnsService.listReturns(tenantIdFromReq(req), req.query?.storeId || null, req.query || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function createReturn(req, res) {
  try {
    const data = await returnsService.createReturnRequest(tenantIdFromReq(req), req.params.id, {
      ...(req.body || {}),
      actorUserId: actorFromReq(req)
    });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function inspectReturn(req, res) {
  try {
    const data = await returnsService.inspectReturnAndFinalize(tenantIdFromReq(req), req.params.returnId, {
      ...(req.body || {}),
      actorUserId: actorFromReq(req)
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

// =========================================================================
// PROMOTIONS, EXPENSES & BI ANALYTICS
// =========================================================================
async function listPromotions(req, res) {
  try {
    const data = pricingEngine.listPromotions(tenantIdFromReq(req), req.query?.storeId || null, req.query || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function createPromotion(req, res) {
  try {
    const data = pricingEngine.createPromotion(tenantIdFromReq(req), req.body?.storeId || null, req.body || {});
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function updatePromotion(req, res) {
  try {
    const data = pricingEngine.updatePromotion(tenantIdFromReq(req), req.params.promoId, req.body || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function listExpenses(req, res) {
  try {
    const data = analyticsService.listExpenses(tenantIdFromReq(req), req.query?.storeId || null, req.query || {});
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function createExpense(req, res) {
  try {
    const data = analyticsService.createExpense(tenantIdFromReq(req), req.body?.storeId || null, req.body || {}, actorFromReq(req));
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function deleteExpense(req, res) {
  try {
    const data = analyticsService.deleteExpense(tenantIdFromReq(req), req.params.expenseId);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function listCreditNotes(req, res) {
  try {
    const data = invoiceService.listCreditNotes(tenantIdFromReq(req), req.query?.storeId || null);
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function getAnalyticsDashboard(req, res) {
  try {
    const tenantId = tenantIdFromReq(req);
    const storeId = req.query?.storeId || null;
    const range = { startDate: req.query?.startDate || null, endDate: req.query?.endDate || null };
    return res.status(200).json({
      success: true,
      data: {
        profitSummary: analyticsService.getSalesAndProfitReport(tenantId, storeId, range),
        topProducts: analyticsService.getProductPerformanceReport(tenantId, storeId),
        inventorySummary: analyticsService.getInventoryValuationReport(tenantId, storeId),
        gstSummary: analyticsService.getGstTaxReport(tenantId, storeId, range),
        attributionFunnel: analyticsService.getAttributionFunnelReport(tenantId, storeId)
      }
    });
  } catch (err) {
    return handleErr(res, err);
  }
}

async function seedDemoStore(req, res) {
  try {
    const tenantId = tenantIdFromReq(req);
    const tenantRow = db.prepare("SELECT is_sandbox FROM tenants WHERE id = ? LIMIT 1").get(tenantId);
    const isSandbox = Number(tenantRow?.is_sandbox || 0) === 1;
    if (!isPlatformAdmin(req.user) && !isSandbox) {
      return res.status(403).json({
        success: false,
        message: "Demo store seeding is restricted to sandbox environments or platform administrators."
      });
    }
    const data = await blueprintService.seedDemoEcommerceSuite(tenantId, req.body || {}, actorFromReq(req));
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleErr(res, err);
  }
}

export {
  getCapabilitiesAndEntitlements,
  updateEntitlement,
  getStore,
  updateStore,
  listWarehouses,
  createWarehouse,
  createBin,
  listAttributes,
  upsertAttribute,
  listProducts,
  createProduct,
  getProduct,
  updateProduct,
  deleteProduct,
  createVariant,
  updateVariant,
  importProductsCsv,
  exportProductsCsv,
  getInventoryBalances,
  getInventoryLedger,
  adjustInventory,
  transferInventory,
  listSuppliers,
  createSupplier,
  updateSupplier,
  listPurchaseOrders,
  createPurchaseOrder,
  receivePurchaseOrder,
  createPurchaseInvoice,
  recordSupplierPayment,
  createPurchaseReturn,
  getSupplierPayables,
  listOrders,
  createManualOrder,
  getOrder,
  updateOrderStage,
  createShipment,
  updateShipment,
  captureOrderPayment,
  getOrderInvoice,
  getOrderInvoiceHtml,
  listReturns,
  createReturn,
  inspectReturn,
  listPromotions,
  createPromotion,
  updatePromotion,
  listExpenses,
  createExpense,
  deleteExpense,
  listCreditNotes,
  getAnalyticsDashboard,
  seedDemoStore
};

export default {
  getCapabilitiesAndEntitlements,
  updateEntitlement,
  getStore,
  updateStore,
  listWarehouses,
  createWarehouse,
  createBin,
  listAttributes,
  upsertAttribute,
  listProducts,
  createProduct,
  getProduct,
  updateProduct,
  deleteProduct,
  createVariant,
  updateVariant,
  importProductsCsv,
  exportProductsCsv,
  getInventoryBalances,
  getInventoryLedger,
  adjustInventory,
  transferInventory,
  listSuppliers,
  createSupplier,
  updateSupplier,
  listPurchaseOrders,
  createPurchaseOrder,
  receivePurchaseOrder,
  createPurchaseInvoice,
  recordSupplierPayment,
  createPurchaseReturn,
  getSupplierPayables,
  listOrders,
  createManualOrder,
  getOrder,
  updateOrderStage,
  createShipment,
  updateShipment,
  captureOrderPayment,
  getOrderInvoice,
  getOrderInvoiceHtml,
  listReturns,
  createReturn,
  inspectReturn,
  listPromotions,
  createPromotion,
  updatePromotion,
  listExpenses,
  createExpense,
  deleteExpense,
  listCreditNotes,
  getAnalyticsDashboard,
  seedDemoStore
};