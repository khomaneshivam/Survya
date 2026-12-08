import { db } from "../../../../shared/index.js";
import { getOrCreateStore } from "../../../ecommerce/index.js";
import { ecomCatalogService as catalogService } from "../../../ecommerce/index.js";
import { ecomPricingEngine as pricingEngine } from "../../../ecommerce/index.js";
import { ecomCartCheckoutService as cartCheckoutService } from "../../../ecommerce/index.js";
import { ecomOrderFulfillmentService as fulfillmentService } from "../../../ecommerce/index.js";

const ECOM_NODES = [
  {
    type: "ECOM_LOOKUP_PRODUCT",
    label: "Store: Lookup Product & Variants",
    category: "ECOMMERCE",
    inputs: ["main"],
    outputs: ["main", "empty", "error"],
    propertiesSchema: [
      { name: "searchQuery", type: "string", label: "Search Query / SKU" },
      { name: "categoryId", type: "number", label: "Category ID" },
      { name: "storeId", type: "number", label: "Store ID" }
    ],
    async execute(ctx = {}, inputData = {}, nodeConfig = {}) {
      const tenantId = Number(ctx.tenantId || 1);
      const query = nodeConfig.searchQuery ?? inputData.query ?? ctx.envelope?.$trigger?.text ?? "";
      const products = catalogService.listProducts(tenantId, nodeConfig.storeId || null, {
        search: query,
        categoryId: nodeConfig.categoryId || null,
        activeOnly: true
      });
      if (products.length === 0) {
        return { outputPort: "empty", data: { products: [], count: 0 }, varsPatch: { ecom_products_count: 0 } };
      }
      return {
        outputPort: "main",
        data: { products: products.slice(0, 10), count: products.length },
        varsPatch: { ecom_products_count: products.length, first_product_id: products[0].id }
      };
    }
  },
  {
    type: "ECOM_APPLY_COUPON",
    label: "Store: Validate & Price Cart/Quote",
    category: "ECOMMERCE",
    inputs: ["main"],
    outputs: ["main", "invalid", "error"],
    propertiesSchema: [
      { name: "couponCode", type: "string", label: "Coupon Code" },
      { name: "paymentMethod", type: "string", label: "Payment Method (ONLINE/COD)" }
    ],
    async execute(ctx = {}, inputData = {}, nodeConfig = {}) {
      const tenantId = Number(ctx.tenantId || 1);
      const items = nodeConfig.items || inputData.items || [];
      const couponCode = nodeConfig.couponCode ?? inputData.couponCode ?? null;
      const quote = pricingEngine.calculateStoreQuote(tenantId, {
        storeId: nodeConfig.storeId || null,
        items,
        couponCode,
        paymentMethod: nodeConfig.paymentMethod || inputData.paymentMethod || "ONLINE",
        buyerStateCode: nodeConfig.buyerStateCode || inputData.buyerStateCode || null,
        customerPhone: nodeConfig.customerPhone || ctx.envelope?.$trigger?.phone || null
      });
      if (couponCode && quote.couponError) {
        return { outputPort: "invalid", data: { quote, couponError: quote.couponError }, varsPatch: { coupon_error: quote.couponError } };
      }
      return {
        outputPort: "main",
        data: { quote },
        varsPatch: { quote_total: quote.grandTotal, quote_discount: quote.discountTotal, quote_tax: quote.taxTotal }
      };
    }
  },
  {
    type: "ECOM_CREATE_ORDER",
    label: "Store: Create Authoritative Order",
    category: "ECOMMERCE",
    inputs: ["main"],
    outputs: ["main", "out_of_stock", "error"],
    propertiesSchema: [
      { name: "paymentMethod", type: "string", label: "Payment Method" },
      { name: "deliveryType", type: "string", label: "Delivery Type (SHIPPING/STORE_PICKUP)" }
    ],
    async execute(ctx = {}, inputData = {}, nodeConfig = {}) {
      const tenantId = Number(ctx.tenantId || 1);
      try {
        const res = await cartCheckoutService.checkoutOrder(tenantId, nodeConfig.storeId || null, {
          customerName: nodeConfig.customerName || inputData.customerName || ctx.envelope?.$trigger?.name || "WhatsApp Customer",
          customerPhone: nodeConfig.customerPhone || inputData.customerPhone || ctx.envelope?.$trigger?.phone,
          items: nodeConfig.items || inputData.items || [],
          cartToken: nodeConfig.cartToken || inputData.cartToken || null,
          couponCode: nodeConfig.couponCode || inputData.couponCode || null,
          paymentMethod: nodeConfig.paymentMethod || inputData.paymentMethod || "COD",
          deliveryType: nodeConfig.deliveryType || inputData.deliveryType || "STORE_PICKUP",
          shippingAddress: nodeConfig.shippingAddress || inputData.shippingAddress || {},
          sourceChannel: "WORKFLOW_DAG",
          orderSource: "WHATSAPP_FLOW"
        }, "workflow");
        return {
          outputPort: "main",
          data: {
            orderId: res.order.id,
            referenceCode: res.order.reference_code,
            grandTotal: res.order.grand_total,
            paymentLinkUrl: res.payment?.paymentLinkUrl || null
          },
          varsPatch: {
            order_id: res.order.id,
            order_reference: res.order.reference_code,
            order_total: res.order.grand_total
          }
        };
      } catch (err) {
        if (err.code === "INSUFFICIENT_STOCK") {
          return { outputPort: "out_of_stock", data: { error: err.message } };
        }
        throw err;
      }
    }
  },
  {
    type: "ECOM_GET_ORDER_STATUS",
    label: "Store: Track Order & Shipment Status",
    category: "ECOMMERCE",
    inputs: ["main"],
    outputs: ["main", "not_found", "error"],
    propertiesSchema: [
      { name: "referenceCode", type: "string", label: "Order Reference Code" }
    ],
    async execute(ctx = {}, inputData = {}, nodeConfig = {}) {
      const tenantId = Number(ctx.tenantId || 1);
      const ref = nodeConfig.referenceCode || inputData.referenceCode || ctx.envelope?.$vars?.order_reference;
      if (!ref) return { outputPort: "not_found", data: { found: false } };
      try {
        const order = fulfillmentService.getOrderDetail(tenantId, ref);
        return {
          outputPort: "main",
          data: {
            found: true,
            referenceCode: order.reference_code,
            fulfillmentStage: order.fulfillment_stage,
            paymentStatus: order.payment_status,
            latestShipment: order.shipments?.[0] || null
          },
          varsPatch: {
            order_stage: order.fulfillment_stage,
            awb_number: order.shipments?.[0]?.awb_number || ""
          }
        };
      } catch (_) {
        return { outputPort: "not_found", data: { found: false } };
      }
    }
  },
  {
    type: "ECOM_STOREFRONT_LINK",
    label: "Store: Build Attributed Storefront URL",
    category: "ECOMMERCE",
    inputs: ["main"],
    outputs: ["main"],
    propertiesSchema: [
      { name: "utmSource", type: "string", label: "UTM Source" },
      { name: "utmCampaign", type: "string", label: "UTM Campaign" }
    ],
    async execute(ctx = {}, inputData = {}, nodeConfig = {}) {
      const tenantId = Number(ctx.tenantId || 1);
      const store = getOrCreateStore(tenantId, { storeId: nodeConfig.storeId || null });
      const exp = db.prepare(`
        SELECT slug FROM inapp_experiences
        WHERE tenant_id = ? AND delete_status = 0 AND UPPER(domain_type) IN ('RETAIL_ECOM', 'B2B_WHOLESALE')
        ORDER BY (status = 'PUBLISHED') DESC, id ASC LIMIT 1
      `).get(tenantId);
      const slug = exp?.slug || store.store_slug;
      const utmSource = encodeURIComponent(nodeConfig.utmSource || "whatsapp");
      const utmCampaign = encodeURIComponent(nodeConfig.utmCampaign || "store_flow");
      const url = `/x/${slug}?utm_source=${utmSource}&utm_campaign=${utmCampaign}`;
      return {
        outputPort: "main",
        data: { storefrontUrl: url, slug },
        varsPatch: { storefront_url: url }
      };
    }
  }
];

export {
  ECOM_NODES
};

export default {
  ECOM_NODES
};