/**
 * Zero-dependency Canonical ABAC Roles & System Default Policies
 * Shared safely between schema seeding (`src/shared/db/schema.js`), backend PDP (`abacEngine.js`),
 * and permission summary payloads without circular dependencies.
 */

export const CANONICAL_ROLES = Object.freeze([
  "SUPER_ADMIN",
  "TENANT_ADMIN",
  "MANAGER",
  "AGENT",
  "VIEWER"
]);

export function getSystemDefaultPolicies() {
  return [
    {
      id: -1,
      policy_key: "default_super_admin_allow",
      tenant_id: null,
      name: "System: Super Admin Full Access",
      description: "Platform administrators retain unrestricted system-wide access.",
      priority: 1,
      effect: "ALLOW",
      resource: "*",
      action: "*",
      is_active: 1,
      conditions_json: {
        all: [{ op: "eq", path: "subject.role", value: "SUPER_ADMIN" }]
      }
    },
    {
      id: -2,
      policy_key: "default_tenant_admin_allow",
      tenant_id: null,
      name: "System: Tenant Admin Full Workspace Access",
      description: "Tenant administrators manage all resources inside their workspace.",
      priority: 10,
      effect: "ALLOW",
      resource: "*",
      action: "*",
      is_active: 1,
      conditions_json: {
        all: [{ op: "eq", path: "subject.role", value: "TENANT_ADMIN" }]
      }
    },
    {
      id: -3,
      policy_key: "default_manager_deny_tenant_delete",
      tenant_id: null,
      name: "System: Manager Cannot Delete Tenant",
      description: "Managers cannot delete workspace tenants.",
      priority: 20,
      effect: "DENY",
      resource: "tenant",
      action: "delete",
      is_active: 1,
      conditions_json: {
        all: [{ op: "eq", path: "subject.role", value: "MANAGER" }]
      }
    },
    {
      id: -4,
      policy_key: "default_manager_deny_billing_write",
      tenant_id: null,
      name: "System: Manager Cannot Edit Billing Plans",
      description: "Managers cannot mutate billing subscriptions or payment plans.",
      priority: 21,
      effect: "DENY",
      resource: "billing",
      action: "*",
      is_active: 1,
      conditions_json: {
        all: [
          { op: "eq", path: "subject.role", value: "MANAGER" },
          { op: "neq", path: "environment.action", value: "read" }
        ]
      }
    },
    {
      id: -5,
      policy_key: "default_manager_deny_secrets",
      tenant_id: null,
      name: "System: Manager Cannot Edit API Secrets",
      description: "Managers cannot inspect or mutate platform API keys/secrets.",
      priority: 22,
      effect: "DENY",
      resource: "secret",
      action: "*",
      is_active: 1,
      conditions_json: {
        all: [{ op: "eq", path: "subject.role", value: "MANAGER" }]
      }
    },
    {
      id: -6,
      policy_key: "default_manager_deny_abac",
      tenant_id: null,
      name: "System: Manager Cannot Edit ABAC Policies",
      description: "Only Tenant Admins can modify security policies.",
      priority: 23,
      effect: "DENY",
      resource: "abac_policy",
      action: "*",
      is_active: 1,
      conditions_json: {
        all: [
          { op: "eq", path: "subject.role", value: "MANAGER" },
          { op: "neq", path: "environment.action", value: "read" }
        ]
      }
    },
    {
      id: -7,
      policy_key: "default_manager_deny_team_manage",
      tenant_id: null,
      name: "System: Manager Cannot Edit Workspace Team Roles Without Explicit Override",
      description: "Managers cannot manage team access unless explicitly granted manage_team.",
      priority: 24,
      effect: "DENY",
      resource: "team",
      action: "*",
      is_active: 1,
      conditions_json: {
        all: [
          { op: "eq", path: "subject.role", value: "MANAGER" },
          { op: "neq", path: "environment.action", value: "read" },
          { op: "not_in", path: "subject.permissions", value: "manage_team" }
        ]
      }
    },
    {
      id: -8,
      policy_key: "default_manager_allow_scoped",
      tenant_id: null,
      name: "System: Manager Operations Within Assigned Entities",
      description: "Managers operate on assigned properties/stores (or all when unrestricted).",
      priority: 50,
      effect: "ALLOW",
      resource: "*",
      action: "*",
      is_active: 1,
      conditions_json: {
        all: [
          { op: "eq", path: "subject.role", value: "MANAGER" },
          {
            any: [
              { op: "eq", path: "subject.has_assigned_entities", value: false },
              { op: "exists", path: "resource.entity_id", value: false },
              { op: "in", path: "resource.entity_id", valueFrom: "subject.assigned_entity_ids" }
            ]
          }
        ]
      }
    },
    {
      id: -9,
      policy_key: "default_agent_deny_delete",
      tenant_id: null,
      name: "System: Agent Cannot Delete Records",
      description: "Agents are strictly barred from destructive delete actions.",
      priority: 30,
      effect: "DENY",
      resource: "*",
      action: "delete",
      is_active: 1,
      conditions_json: {
        all: [{ op: "eq", path: "subject.role", value: "AGENT" }]
      }
    },
    {
      id: -10,
      policy_key: "default_agent_deny_export",
      tenant_id: null,
      name: "System: Agent Export Requires Export Flag",
      description: "Agents can export CSV/Excel data only when can_export_data is true.",
      priority: 31,
      effect: "DENY",
      resource: "*",
      action: "export",
      is_active: 1,
      conditions_json: {
        all: [
          { op: "eq", path: "subject.role", value: "AGENT" },
          { op: "neq", path: "subject.can_export_data", value: true }
        ]
      }
    },
    {
      id: -11,
      policy_key: "default_agent_deny_restricted_modules",
      tenant_id: null,
      name: "System: Agent Denied Flows, Campaigns, Settings & Policies",
      description: "Agents cannot configure workflows, campaigns, settings, or security.",
      priority: 32,
      effect: "DENY",
      resource: "*",
      action: "*",
      is_active: 1,
      conditions_json: {
        all: [
          { op: "eq", path: "subject.role", value: "AGENT" },
          {
            op: "in",
            path: "resource.type",
            value: ["flow", "campaign", "settings", "abac_policy", "team", "billing", "secret", "tenant", "audit_log"]
          },
          {
            any: [
              { op: "neq", path: "resource.type", value: "campaign" },
              { op: "neq", path: "subject.can_send_broadcast", value: true }
            ]
          }
        ]
      }
    },
    {
      id: -12,
      policy_key: "default_agent_approve_discount",
      tenant_id: null,
      name: "System: Agent Discount Approval Within Max Discount Cap",
      description: "Agents may approve discounts only up to subject.max_discount_pct.",
      priority: 40,
      effect: "ALLOW",
      resource: "discount",
      action: "approve_discount",
      is_active: 1,
      conditions_json: {
        all: [
          { op: "eq", path: "subject.role", value: "AGENT" },
          { op: "exists", path: "resource.discount_pct", value: true },
          { op: "lte", path: "resource.discount_pct", valueFrom: "subject.max_discount_pct" }
        ]
      }
    },
    {
      id: -13,
      policy_key: "default_agent_allow_assigned_crm",
      tenant_id: null,
      name: "System: Agent Assigned or Unassigned Enquiry & Inbox Access",
      description: "Agents can read and update enquiries/inbox items assigned to them or unassigned.",
      priority: 60,
      effect: "ALLOW",
      resource: "*",
      action: "*",
      is_active: 1,
      conditions_json: {
        all: [
          { op: "eq", path: "subject.role", value: "AGENT" },
          {
            op: "in",
            path: "resource.type",
            value: ["enquiry", "inbox", "contact", "task", "quote"]
          },
          { op: "in", path: "environment.action", value: ["read", "create", "update"] },
          {
            any: [
              { op: "exists", path: "resource.id", value: false },
              { op: "exists", path: "resource.assigned_to", value: false },
              { op: "eq", path: "resource.assigned_to", value: "" },
              { op: "eq", path: "resource.assigned_to", valueFrom: "subject.user_id" },
              { op: "eq", path: "resource.created_by", valueFrom: "subject.user_id" }
            ]
          }
        ]
      }
    },
    {
      id: -14,
      policy_key: "default_agent_allow_operational_reads",
      tenant_id: null,
      name: "System: Agent Read & Order Operations Access",
      description: "Agents can read catalog/dashboard/booking/order views and process bookings/orders.",
      priority: 65,
      effect: "ALLOW",
      resource: "*",
      action: "*",
      is_active: 1,
      conditions_json: {
        all: [
          { op: "eq", path: "subject.role", value: "AGENT" },
          {
            any: [
              {
                all: [
                  { op: "eq", path: "environment.action", value: "read" },
                  {
                    op: "in",
                    path: "resource.type",
                    value: ["dashboard", "booking", "order", "product", "room", "catalog", "hospitality", "report", "form", "ai"]
                  }
                ]
              },
              {
                all: [
                  { op: "eq", path: "environment.action", value: "create" },
                  { op: "in", path: "resource.type", value: ["booking", "order"] }
                ]
              },
              {
                all: [
                  { op: "eq", path: "environment.action", value: "update" },
                  { op: "in", path: "resource.type", value: ["booking", "order"] }
                ]
              }
            ]
          }
        ]
      }
    },
    {
      id: -15,
      policy_key: "default_viewer_read_only",
      tenant_id: null,
      name: "System: Viewer Read-Only Access",
      description: "Viewers have read-only access to operational dashboards and records.",
      priority: 70,
      effect: "ALLOW",
      resource: "*",
      action: "read",
      is_active: 1,
      conditions_json: {
        all: [
          { op: "eq", path: "subject.role", value: "VIEWER" },
          { op: "eq", path: "environment.action", value: "read" },
          {
            op: "in",
            path: "resource.type",
            value: ["dashboard", "enquiry", "booking", "order", "contact", "product", "room", "report", "catalog", "hospitality"]
          }
        ]
      }
    },
    {
      id: -16,
      policy_key: "default_legacy_standalone_allow",
      tenant_id: null,
      name: "System: Legacy Standalone Workspace Account Compatibility",
      description: "Preserves standalone non-team operator routes while restricting tenant security administration.",
      priority: 90,
      effect: "ALLOW",
      resource: "*",
      action: "*",
      is_active: 1,
      conditions_json: {
        all: [
          { op: "eq", path: "subject.role", value: "LEGACY_STANDALONE" },
          { op: "not_in", path: "resource.type", value: ["abac_policy", "team", "secret", "tenant"] }
        ]
      }
    }
  ];
}
