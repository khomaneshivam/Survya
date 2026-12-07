const test = require("node:test");
const assert = require("node:assert/strict");
const { createEcomTestEnvironment } = require("./helpers/ecomMockDb");

const env = createEcomTestEnvironment();
env.install();

const {
  getBusinessTypeProfile,
  listBusinessTypeCapabilities,
  normalizeBusinessTypeCode,
  syncBusinessTypeCapabilitiesToDb
} = require("../src/config/businessTypeRegistry");
const entitlementService = require("../src/services/entitlementService");
const { PERMISSIONS, userHasPermission, requirePermission } = require("../src/middleware/rbacMiddleware");
const storeService = require("../src/services/ecom/ecomStoreService");

test("T01: Business-type capability registry exposes RETAIL_ECOM alongside HOSPITALITY cleanly", () => {
  syncBusinessTypeCapabilitiesToDb();
  const caps = listBusinessTypeCapabilities();
  assert.ok(caps.some((c) => c.code === "HOSPITALITY"));
  assert.ok(caps.some((c) => c.code === "RETAIL_ECOM"));
  const ecom = getBusinessTypeProfile("ECOMMERCE");
  assert.equal(ecom.code, "RETAIL_ECOM");
  assert.equal(ecom.modules.procurement, true);
  assert.equal(ecom.modules.hospitalitySuite, false);
});

test("T02: Business-type alias normalization resolves E_COMMERCE/STORE/HOMESTAY accurately", () => {
  assert.equal(normalizeBusinessTypeCode("store"), "RETAIL_ECOM");
  assert.equal(normalizeBusinessTypeCode("e_commerce"), "RETAIL_ECOM");
  assert.equal(normalizeBusinessTypeCode("homestay"), "HOSPITALITY");
});

test("T03: Entitlement service returns plan limits and respects DB overrides", () => {
  const trialSnap = entitlementService.getTenantEntitlements(2); // tenant 2 is STARTER
  assert.equal(trialSnap.planCode, "STARTER");
  assert.equal(trialSnap.modules.ecom_inventory.quotaLimit, 2);

  entitlementService.setTenantModuleEntitlement(2, "ecom_procurement", { isEnabled: false });
  assert.throws(
    () => entitlementService.assertModuleEntitled(2, "ecom_procurement"),
    (err) => err.code === "MODULE_NOT_ENTITLED" && err.statusCode === 403
  );

  // Restore for downstream tests
  entitlementService.setTenantModuleEntitlement(2, "ecom_procurement", { isEnabled: true });
});

test("T04: Module entitlement middleware blocks disabled modules and passes platform admin", () => {
  entitlementService.setTenantModuleEntitlement(2, "ecom_promotions", { isEnabled: false });
  const mw = entitlementService.requireModuleEntitlement("ecom_promotions");

  let statusOut = 200;
  let bodyOut = null;
  mw(
    { user: { tenant_id: 2, is_platform_admin: false } },
    { status: (s) => { statusOut = s; return { json: (b) => { bodyOut = b; } }; } },
    () => { statusOut = 201; }
  );
  assert.equal(statusOut, 403);
  assert.equal(bodyOut.code, "MODULE_NOT_ENTITLED");

  let nextCalled = false;
  mw({ user: { tenant_id: 2, is_platform_admin: true } }, {}, () => { nextCalled = true; });
  assert.equal(nextCalled, true);

  entitlementService.setTenantModuleEntitlement(2, "ecom_promotions", { isEnabled: true });
});

test("T05: Warehouse quota enforced by STARTER plan entitlement", () => {
  const store = storeService.getOrCreateStore(2, { entityId: 20 });
  // WH-MAIN is 1st warehouse; adding 2nd succeeds, adding 3rd fails on STARTER (limit = 2)
  const w2 = storeService.createWarehouse(2, store.id, { code: "WH-EAST", name: "East Hub", state_code: "WB" });
  assert.equal(w2.code, "WH-EAST");
  assert.throws(
    () => storeService.createWarehouse(2, store.id, { code: "WH-SOUTH", name: "South Hub", state_code: "KA" }),
    (err) => err.code === "WAREHOUSE_QUOTA_REACHED" && err.statusCode === 403
  );
});

test("T06: RBAC OWNER vs STORE_MANAGER separates payment settlement secrets & team governance", () => {
  const owner = { role: "USER", workspace_role: "OWNER" };
  const manager = { role: "USER", workspace_role: "STORE_MANAGER" };
  assert.equal(userHasPermission(owner, PERMISSIONS.PAYMENTS_MANAGE), true);
  assert.equal(userHasPermission(owner, PERMISSIONS.TEAM_MANAGE), true);
  assert.equal(userHasPermission(manager, PERMISSIONS.ORDERS_FULFILL), true);
  assert.equal(userHasPermission(manager, PERMISSIONS.PAYMENTS_MANAGE), false);
  assert.equal(userHasPermission(manager, PERMISSIONS.TEAM_MANAGE), false);
});

test("T07: RBAC INVENTORY_MANAGER & PURCHASING_MANAGER scope isolation", () => {
  const invMgr = { role: "USER", workspace_role: "INVENTORY_MANAGER" };
  const poMgr = { role: "USER", workspace_role: "PURCHASING_MANAGER" };
  assert.equal(userHasPermission(invMgr, PERMISSIONS.INVENTORY_WRITE), true);
  assert.equal(userHasPermission(invMgr, PERMISSIONS.RETURNS_REFUND), false);
  assert.equal(userHasPermission(poMgr, PERMISSIONS.PROCUREMENT_WRITE), true);
  assert.equal(userHasPermission(poMgr, PERMISSIONS.INVENTORY_WRITE), false);
});

test("T08: RBAC FULFILLMENT_OPERATOR, CUSTOMER_SUPPORT, ACCOUNTANT & READ_ONLY_VIEWER enforcement", () => {
  const fulf = { role: "USER", workspace_role: "FULFILLMENT_OPERATOR" };
  const supp = { role: "USER", workspace_role: "CUSTOMER_SUPPORT" };
  const acct = { role: "USER", workspace_role: "ACCOUNTANT" };
  const viewer = { role: "USER", workspace_role: "READ_ONLY_VIEWER" };

  assert.equal(userHasPermission(fulf, PERMISSIONS.ORDERS_FULFILL), true);
  assert.equal(userHasPermission(fulf, PERMISSIONS.FINANCE_WRITE), false);
  assert.equal(userHasPermission(supp, PERMISSIONS.RETURNS_WRITE), true);
  assert.equal(userHasPermission(supp, PERMISSIONS.RETURNS_REFUND), false);
  assert.equal(userHasPermission(acct, PERMISSIONS.FINANCE_WRITE), true);
  assert.equal(userHasPermission(acct, PERMISSIONS.CATALOG_WRITE), false);
  assert.equal(userHasPermission(viewer, PERMISSIONS.REPORTS_READ), true);
  assert.equal(userHasPermission(viewer, PERMISSIONS.ORDERS_WRITE), false);
});

test("T09: requirePermission middleware returns HTTP 403 FORBIDDEN_PERMISSION on unauthorized roles", () => {
  const mw = requirePermission(PERMISSIONS.FINANCE_WRITE);
  let status = 200;
  let jsonBody = null;
  mw(
    { user: { role: "USER", workspace_role: "READ_ONLY_VIEWER" } },
    { status: (s) => { status = s; return { json: (b) => { jsonBody = b; } }; } },
    () => { status = 200; }
  );
  assert.equal(status, 403);
  assert.equal(jsonBody.code, "FORBIDDEN_PERMISSION");
});

test("T10: Hospitality capabilities remain completely isolated when RETAIL_ECOM is active on another tenant", () => {
  const hospCap = getBusinessTypeProfile(env.tables.tenants[0].primary_domain);
  const ecomCap = getBusinessTypeProfile(env.tables.tenants[1].primary_domain);
  assert.equal(hospCap.modules.hospitalitySuite, true);
  assert.equal(ecomCap.modules.hospitalitySuite, false);
  assert.equal(hospCap.terminology.itemPlural, "Rooms");
  assert.equal(ecomCap.terminology.itemPlural, "Products");
});
