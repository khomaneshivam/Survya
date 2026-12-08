import { EventEmitter } from "node:events";

/**
 * Lightweight internal EventEmitter decoupling cross-module side effects
 * (e.g., booking.confirmed, order.created, negotiation.pending, payment.captured).
 * Modules emit domain events cleanly and listeners in workflows/whatsapp/crm-inbox react without tight imports.
 */
class InternalEventBus extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(50);
  }

  emitDomainEvent(eventName, payload = {}) {
    const envelope = {
      eventName: String(eventName || "").trim(),
      tenantId: Number(payload?.tenantId || 1),
      timestamp: new Date().toISOString(),
      payload
    };
    this.emit(envelope.eventName, envelope);
    this.emit("*", envelope);
    return envelope;
  }

  async emitDomainEventAsync(eventName, payload = {}) {
    const envelope = {
      eventName: String(eventName || "").trim(),
      tenantId: Number(payload?.tenantId || 1),
      timestamp: new Date().toISOString(),
      async: true,
      payload
    };
    const handlers = [
      ...this.listeners(envelope.eventName),
      ...this.listeners("*")
    ];
    for (const fn of handlers) {
      await fn(envelope);
    }
    return envelope;
  }
}

export const internalEventBus = new InternalEventBus();

export const DOMAIN_EVENTS = {
  BOOKING_CONFIRMED: "booking.confirmed",
  ORDER_CREATED: "order.created",
  NEGOTIATION_PENDING: "negotiation.pending",
  NEGOTIATION_APPROVED: "negotiation.approved",
  PAYMENT_CAPTURED: "payment.captured",
  INVENTORY_LOW_STOCK: "inventory.low_stock",
  CART_ABANDONED: "cart.abandoned"
};

export default internalEventBus;
