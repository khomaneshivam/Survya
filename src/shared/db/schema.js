/**
 * Canonical Database Schema & Deployment-Ready Initializer
 * Auto-creates all schema tables, indexes, column migrations, and baseline seed data on startup.
 */
import crypto from "node:crypto";
import { getSystemDefaultPolicies } from "../security/abacDefaults.js";

const seedHooks = new Set();

export function registerSchemaSeedHook(hookFn) {
  if (typeof hookFn === "function") {
    seedHooks.add(hookFn);
  }
}

const TABLE_SCHEMAS = {
  "abac_policies": "CREATE TABLE IF NOT EXISTS `abac_policies` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint DEFAULT NULL,\n  `policy_key` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `name` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `description` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `priority` int NOT NULL DEFAULT '100',\n  `effect` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ALLOW',\n  `resource` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `action` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `conditions_json` json DEFAULT NULL,\n  `is_active` tinyint(1) NOT NULL DEFAULT '1',\n  `created_by` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_by` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_abac_lookup` (`tenant_id`, `resource`, `action`, `is_active`),\n  KEY `idx_abac_priority` (`priority`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "audit_logs": "CREATE TABLE IF NOT EXISTS `audit_logs` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `user_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `action` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `target_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `details` longtext COLLATE utf8mb4_unicode_ci,\n  `ip_address` longtext COLLATE utf8mb4_unicode_ci,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `tenant_id` bigint DEFAULT '1',\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "automated_booking_contacts": "CREATE TABLE IF NOT EXISTS `automated_booking_contacts` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `booking_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `guest_name` longtext COLLATE utf8mb4_unicode_ci,\n  `phone_number` longtext COLLATE utf8mb4_unicode_ci,\n  `clean_phone` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `property_name` longtext COLLATE utf8mb4_unicode_ci,\n  `checkin_date` longtext COLLATE utf8mb4_unicode_ci,\n  `checkout_date` longtext COLLATE utf8mb4_unicode_ci,\n  `raw_data` longtext COLLATE utf8mb4_unicode_ci,\n  `source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'UPLOAD',\n  `user_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "automated_booking_dispatches": "CREATE TABLE IF NOT EXISTS `automated_booking_dispatches` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `booking_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `guest_name` longtext COLLATE utf8mb4_unicode_ci,\n  `phone_number` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `clean_phone` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `property_name` longtext COLLATE utf8mb4_unicode_ci,\n  `checkin_date` longtext COLLATE utf8mb4_unicode_ci,\n  `checkout_date` longtext COLLATE utf8mb4_unicode_ci,\n  `trigger_type` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `template_name` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `meta_message_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'SENT',\n  `error_message` longtext COLLATE utf8mb4_unicode_ci,\n  `dispatched_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `user_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  PRIMARY KEY (`id`),\n  KEY `idx_auto_booking_user` (`user_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "booking_enquiries": "CREATE TABLE IF NOT EXISTS `booking_enquiries` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `property_id` bigint NOT NULL DEFAULT '1',\n  `contact_id` bigint NOT NULL,\n  `conversation_id` bigint DEFAULT NULL,\n  `flow_session_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `guest_name` longtext COLLATE utf8mb4_unicode_ci,\n  `phone_e164` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `check_in` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `check_out` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `adults` bigint DEFAULT '2',\n  `children` bigint DEFAULT '0',\n  `rooms_requested` bigint DEFAULT '1',\n  `room_type_id` bigint DEFAULT NULL,\n  `room_preference` longtext COLLATE utf8mb4_unicode_ci,\n  `preferences_json` longtext COLLATE utf8mb4_unicode_ci,\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'NEW',\n  `assigned_to` longtext COLLATE utf8mb4_unicode_ci,\n  `follow_up_at` datetime DEFAULT NULL,\n  `notes` longtext COLLATE utf8mb4_unicode_ci,\n  `lost_reason` longtext COLLATE utf8mb4_unicode_ci,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "business_entities": "CREATE TABLE IF NOT EXISTS `business_entities` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `domain` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `name` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `legal_name` longtext COLLATE utf8mb4_unicode_ci,\n  `slug` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `tagline` longtext COLLATE utf8mb4_unicode_ci,\n  `description` longtext COLLATE utf8mb4_unicode_ci,\n  `logo_url` longtext COLLATE utf8mb4_unicode_ci,\n  `banner_url` longtext COLLATE utf8mb4_unicode_ci,\n  `phone_e164` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `email` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `city` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `state` longtext COLLATE utf8mb4_unicode_ci,\n  `country_code` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'IN',\n  `currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'INR',\n  `timezone` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'Asia/Kolkata',\n  `tax_identifier` longtext COLLATE utf8mb4_unicode_ci,\n  `opening_time` longtext COLLATE utf8mb4_unicode_ci,\n  `closing_time` longtext COLLATE utf8mb4_unicode_ci,\n  `checkin_time` longtext COLLATE utf8mb4_unicode_ci,\n  `checkout_time` longtext COLLATE utf8mb4_unicode_ci,\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'ACTIVE',\n  `settings_json` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT '{}',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `user_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "campaign_recipients": "CREATE TABLE IF NOT EXISTS `campaign_recipients` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `campaign_id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `phone_number` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `clean_phone` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `contact_name` longtext COLLATE utf8mb4_unicode_ci,\n  `raw_data` longtext COLLATE utf8mb4_unicode_ci,\n  `rendered_message` longtext COLLATE utf8mb4_unicode_ci,\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'PENDING',\n  `meta_message_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `error_message` longtext COLLATE utf8mb4_unicode_ci,\n  `sent_at` datetime DEFAULT NULL,\n  `delivered_at` datetime DEFAULT NULL,\n  `read_at` datetime DEFAULT NULL,\n  `failed_at` datetime DEFAULT NULL,\n  `error_code` longtext COLLATE utf8mb4_unicode_ci,\n  PRIMARY KEY (`id`),\n  KEY `idx_recipients_campaign` (`campaign_id`),\n  KEY `idx_recipients_status` (`campaign_id`,`status`),\n  KEY `idx_recipients_meta_msg_id` (`meta_message_id`),\n  KEY `idx_recipients_pending_batch` (`campaign_id`,`status`,`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "campaigns": "CREATE TABLE IF NOT EXISTS `campaigns` (\n  `id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `name` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `file_name` longtext COLLATE utf8mb4_unicode_ci,\n  `total_contacts` bigint DEFAULT '0',\n  `valid_contacts` bigint DEFAULT '0',\n  `invalid_contacts` bigint DEFAULT '0',\n  `sent_count` bigint DEFAULT '0',\n  `failed_count` bigint DEFAULT '0',\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'DRAFT',\n  `message_type` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'TEMPLATE',\n  `template_name` longtext COLLATE utf8mb4_unicode_ci,\n  `template_language` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'en_US',\n  `message_body` longtext COLLATE utf8mb4_unicode_ci,\n  `mapping_config` longtext COLLATE utf8mb4_unicode_ci,\n  `delay_ms` bigint DEFAULT '250',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `started_at` datetime DEFAULT NULL,\n  `completed_at` datetime DEFAULT NULL,\n  `scheduled_at` datetime DEFAULT NULL,\n  `user_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `phone_number_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `delivered_count` bigint DEFAULT '0',\n  `read_count` bigint DEFAULT '0',\n  `unknown_count` bigint DEFAULT '0',\n  `estimated_cost` double DEFAULT '0',\n  PRIMARY KEY (`id`),\n  KEY `idx_campaigns_status_scheduled` (`status`,`scheduled_at`),\n  KEY `idx_campaigns_user` (`user_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "catalog_categories": "CREATE TABLE IF NOT EXISTS `catalog_categories` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `entity_id` bigint NOT NULL,\n  `name` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `slug` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `description` longtext COLLATE utf8mb4_unicode_ci,\n  `icon` longtext COLLATE utf8mb4_unicode_ci,\n  `sort_order` bigint DEFAULT '0',\n  `is_active` bigint DEFAULT '1',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "catalog_item_variants": "CREATE TABLE IF NOT EXISTS `catalog_item_variants` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `item_id` bigint NOT NULL,\n  `title` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `sku` longtext COLLATE utf8mb4_unicode_ci,\n  `price_delta` double DEFAULT '0',\n  `override_base_price` double DEFAULT NULL,\n  `stock_quantity` bigint DEFAULT '0',\n  `is_active` bigint DEFAULT '1',\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "catalog_items": "CREATE TABLE IF NOT EXISTS `catalog_items` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `entity_id` bigint NOT NULL,\n  `category_id` bigint DEFAULT NULL,\n  `item_type` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `title` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `slug` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `sku` longtext COLLATE utf8mb4_unicode_ci,\n  `short_description` longtext COLLATE utf8mb4_unicode_ci,\n  `description` longtext COLLATE utf8mb4_unicode_ci,\n  `image_url` longtext COLLATE utf8mb4_unicode_ci,\n  `gallery_json` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT '[]',\n  `base_price` double NOT NULL DEFAULT '0',\n  `tax_rate` double DEFAULT '0',\n  `gst_percent` double NOT NULL DEFAULT '0',\n  `is_tax_inclusive` tinyint(1) DEFAULT '0',\n  `hsn_sac_code` longtext COLLATE utf8mb4_unicode_ci,\n  `max_adults` bigint DEFAULT '2',\n  `max_children` bigint DEFAULT '1',\n  `bed_type` longtext COLLATE utf8mb4_unicode_ci,\n  `carpet_area_sqft` bigint DEFAULT NULL,\n  `dietary_flag` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'NONE',\n  `spice_level` bigint DEFAULT '0',\n  `prep_time_minutes` bigint DEFAULT '15',\n  `is_sold_out_today` bigint DEFAULT '0',\n  `inventory_tracking` bigint DEFAULT '1',\n  `stock_quantity` bigint DEFAULT '0',\n  `low_stock_threshold` bigint DEFAULT '5',\n  `weight_grams` double DEFAULT '0',\n  `duration_minutes` bigint DEFAULT '30',\n  `buffer_minutes` bigint DEFAULT '10',\n  `is_active` bigint DEFAULT '1',\n  `sort_order` bigint DEFAULT '0',\n  `attributes_json` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT '{}',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "chat_links": "CREATE TABLE IF NOT EXISTS `chat_links` (\n  `id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `tenant_id` bigint DEFAULT '1',\n  `user_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `phone_number_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `phone_number` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `title` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `slug` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `default_message` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `welcome_title` longtext COLLATE utf8mb4_unicode_ci,\n  `welcome_description` longtext COLLATE utf8mb4_unicode_ci,\n  `auto_reply_enabled` bigint DEFAULT '1',\n  `auto_reply_message` longtext COLLATE utf8mb4_unicode_ci,\n  `flow_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `category` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'GENERAL',\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'ACTIVE',\n  `clicks_count` bigint DEFAULT '0',\n  `conversations_count` bigint DEFAULT '0',\n  `last_clicked_at` datetime DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `custom_fields` text COLLATE utf8mb4_unicode_ci,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "chat_link_events": "CREATE TABLE IF NOT EXISTS `chat_link_events` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `link_id` varchar(64) NOT NULL,\n  `event_type` varchar(32) NOT NULL,\n  `visitor_ip` varchar(64) DEFAULT NULL,\n  `session_token` varchar(128) DEFAULT NULL,\n  `contact_phone` varchar(32) DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "contact_consents": "CREATE TABLE IF NOT EXISTS `contact_consents` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `contact_id` bigint NOT NULL,\n  `purpose` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'BOOKING',\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'GRANTED',\n  `source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'WHATSAPP_INBOUND',\n  `captured_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `revoked_at` datetime DEFAULT NULL,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "contact_suppressions": "CREATE TABLE IF NOT EXISTS `contact_suppressions` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `clean_phone` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `reason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'USER_OPT_OUT',\n  `user_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "contacts": "CREATE TABLE IF NOT EXISTS `contacts` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `phone_e164` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `name` longtext COLLATE utf8mb4_unicode_ci,\n  `email` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'WHATSAPP',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "customer_replies": "CREATE TABLE IF NOT EXISTS `customer_replies` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `wa_message_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `from_phone` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `customer_name` longtext COLLATE utf8mb4_unicode_ci,\n  `message_type` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'text',\n  `message_body` longtext COLLATE utf8mb4_unicode_ci,\n  `raw_payload` longtext COLLATE utf8mb4_unicode_ci,\n  `context_message_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `campaign_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `is_read` bigint DEFAULT '0',\n  `received_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `reply_text` longtext COLLATE utf8mb4_unicode_ci,\n  `reply_sent_at` datetime DEFAULT NULL,\n  `reply_status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `user_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `media_url` longtext COLLATE utf8mb4_unicode_ci,\n  `media_type` longtext COLLATE utf8mb4_unicode_ci,\n  `media_caption` longtext COLLATE utf8mb4_unicode_ci,\n  `flow_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `flow_response_id` bigint DEFAULT NULL,\n  `link_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'WHATSAPP',\n  PRIMARY KEY (`id`),\n  KEY `idx_customer_replies_user` (`user_id`),\n  KEY `idx_customer_replies_flow` (`flow_id`),\n  KEY `idx_customer_replies_link` (`link_id`),\n  KEY `idx_replies_context_msg` (`context_message_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "dpdp_consent_ledger": "CREATE TABLE IF NOT EXISTS `dpdp_consent_ledger` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `phone_e164` varchar(32) NOT NULL,\n  `wa_bsuid` varchar(128) DEFAULT NULL,\n  `purpose` varchar(32) NOT NULL DEFAULT 'MARKETING',\n  `status` varchar(24) NOT NULL DEFAULT 'GRANTED',\n  `source` varchar(64) NOT NULL DEFAULT 'WHATSAPP_CHAT',\n  `notice_version` varchar(32) NOT NULL DEFAULT 'v1.0',\n  `ip_address` varchar(64) DEFAULT NULL,\n  `granted_at` datetime DEFAULT NULL,\n  `withdrawn_at` datetime DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "dpdp_data_requests": "CREATE TABLE IF NOT EXISTS `dpdp_data_requests` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `phone_e164` varchar(32) NOT NULL,\n  `request_type` varchar(32) NOT NULL,\n  `status` varchar(32) NOT NULL DEFAULT 'OPEN',\n  `details` json DEFAULT NULL,\n  `erasure_scheduled_at` datetime DEFAULT NULL,\n  `resolved_by` varchar(64) DEFAULT NULL,\n  `resolved_at` datetime DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "enquiries": "CREATE TABLE IF NOT EXISTS `enquiries` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `contact_id` bigint DEFAULT NULL,\n  `phone_e164` varchar(32) NOT NULL,\n  `guest_name` varchar(255) DEFAULT NULL,\n  `message` text DEFAULT NULL,\n  `status` varchar(32) NOT NULL DEFAULT 'NEW',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `deleted_at` datetime DEFAULT NULL,\n  `deleted_by` varchar(64) DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "daily_inventory_matrix": "CREATE TABLE IF NOT EXISTS `daily_inventory_matrix` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `entity_id` bigint NOT NULL,\n  `item_id` bigint NOT NULL,\n  `inventory_date` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `available_qty` bigint NOT NULL DEFAULT '1',\n  `booked_qty` bigint DEFAULT '0',\n  `rate_override` double DEFAULT NULL,\n  `min_stay_nights` bigint DEFAULT '1',\n  `is_closed` bigint DEFAULT '0',\n  `notes` longtext COLLATE utf8mb4_unicode_ci,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "flow_responses": "CREATE TABLE IF NOT EXISTS `flow_responses` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `flow_id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `flow_token` longtext COLLATE utf8mb4_unicode_ci,\n  `wa_message_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `from_phone` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `clean_phone` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `customer_name` longtext COLLATE utf8mb4_unicode_ci,\n  `response_json` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `parsed_data` longtext COLLATE utf8mb4_unicode_ci,\n  `user_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `campaign_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `sender_phone` longtext COLLATE utf8mb4_unicode_ci,\n  `response_data` longtext COLLATE utf8mb4_unicode_ci,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "flow_tokens": "CREATE TABLE IF NOT EXISTS `flow_tokens` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `token` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `flow_id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `meta_flow_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `recipient_phone` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `clean_phone` longtext COLLATE utf8mb4_unicode_ci,\n  `meta_message_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `context_message_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `campaign_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `user_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'system',\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'ACTIVE',\n  `expires_at` datetime DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "hospitality_chat_sessions": "CREATE TABLE IF NOT EXISTS `hospitality_chat_sessions` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `session_key` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `channel` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'WEB',\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `property_id` int NOT NULL DEFAULT '1',\n  `link_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `phone` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `guest_name` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `current_step` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'IDLE',\n  `session_data` text COLLATE utf8mb4_unicode_ci,\n  `last_interaction_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `session_key` (`session_key`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "hospitality_daily_rates": "CREATE TABLE IF NOT EXISTS `hospitality_daily_rates` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `property_id` int NOT NULL DEFAULT '1',\n  `room_type_id` int NOT NULL,\n  `rate_plan_id` int DEFAULT NULL,\n  `rate_date` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `price` double NOT NULL,\n  `extra_adult_price` double DEFAULT '0',\n  `extra_child_price` double DEFAULT '0',\n  `reason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "hospitality_facilities": "CREATE TABLE IF NOT EXISTS `hospitality_facilities` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `property_id` int NOT NULL DEFAULT '1',\n  `category` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `description` text COLLATE utf8mb4_unicode_ci,\n  `icon` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `is_featured` int DEFAULT '0',\n  `is_active` int DEFAULT '1',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "hospitality_faqs": "CREATE TABLE IF NOT EXISTS `hospitality_faqs` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `property_id` int NOT NULL DEFAULT '1',\n  `category` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT 'GENERAL',\n  `question` text COLLATE utf8mb4_unicode_ci NOT NULL,\n  `answer` text COLLATE utf8mb4_unicode_ci NOT NULL,\n  `display_order` int DEFAULT '0',\n  `is_active` int DEFAULT '1',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "hospitality_inventory_blocks": "CREATE TABLE IF NOT EXISTS `hospitality_inventory_blocks` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `property_id` int NOT NULL DEFAULT '1',\n  `room_type_id` int NOT NULL,\n  `start_date` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `end_date` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `blocked_qty` int NOT NULL DEFAULT '1',\n  `reason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `status` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT 'ACTIVE',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "hospitality_physical_rooms": "CREATE TABLE IF NOT EXISTS `hospitality_physical_rooms` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `property_id` int NOT NULL DEFAULT '1',\n  `room_type_id` int NOT NULL,\n  `room_number` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `floor_or_building` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `operational_status` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT 'AVAILABLE',\n  `notes` text COLLATE utf8mb4_unicode_ci,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "hospitality_policies": "CREATE TABLE IF NOT EXISTS `hospitality_policies` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `property_id` int NOT NULL DEFAULT '1',\n  `policy_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `content` text COLLATE utf8mb4_unicode_ci NOT NULL,\n  `rules_json` text COLLATE utf8mb4_unicode_ci,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "hospitality_rate_plans": "CREATE TABLE IF NOT EXISTS `hospitality_rate_plans` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `property_id` int NOT NULL DEFAULT '1',\n  `name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `meal_plan` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT 'EP',\n  `description` text COLLATE utf8mb4_unicode_ci,\n  `cancellation_policy` text COLLATE utf8mb4_unicode_ci,\n  `is_refundable` int DEFAULT '1',\n  `included_services_json` text COLLATE utf8mb4_unicode_ci,\n  `is_active` int DEFAULT '1',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "hospitality_room_images": "CREATE TABLE IF NOT EXISTS `hospitality_room_images` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `property_id` int NOT NULL DEFAULT '1',\n  `room_type_id` int NOT NULL,\n  `image_url` text COLLATE utf8mb4_unicode_ci NOT NULL,\n  `caption` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `alt_text` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `is_primary` int DEFAULT '0',\n  `display_order` int DEFAULT '0',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "hospitality_seasonal_rates": "CREATE TABLE IF NOT EXISTS `hospitality_seasonal_rates` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `property_id` int NOT NULL DEFAULT '1',\n  `room_type_id` int NOT NULL,\n  `rate_plan_id` int DEFAULT NULL,\n  `season_name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `start_date` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `end_date` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `price` double NOT NULL,\n  `extra_adult_price` double DEFAULT '0',\n  `extra_child_price` double DEFAULT '0',\n  `priority` int DEFAULT '1',\n  `active` int DEFAULT '1',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "hospitality_tax_rules": "CREATE TABLE IF NOT EXISTS `hospitality_tax_rules` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `property_id` int NOT NULL DEFAULT '1',\n  `tax_name` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `percentage` double NOT NULL,\n  `min_slab_rate` double DEFAULT '0',\n  `max_slab_rate` double DEFAULT '999999',\n  `is_active` int DEFAULT '1',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "incoming_webhook_events": "CREATE TABLE IF NOT EXISTS `incoming_webhook_events` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `event_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `event_type` longtext COLLATE utf8mb4_unicode_ci,\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'PROCESSED',\n  `error_message` longtext COLLATE utf8mb4_unicode_ci,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "merchant_payment_configs": "CREATE TABLE IF NOT EXISTS `merchant_payment_configs` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `entity_id` bigint NOT NULL,\n  `upi_vpa` longtext COLLATE utf8mb4_unicode_ci,\n  `upi_payee_name` longtext COLLATE utf8mb4_unicode_ci,\n  `gateway_provider` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'RAZORPAY',\n  `api_key` longtext COLLATE utf8mb4_unicode_ci,\n  `api_secret_encrypted` longtext COLLATE utf8mb4_unicode_ci,\n  `merchant_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `webhook_secret` longtext COLLATE utf8mb4_unicode_ci,\n  `is_live_mode` bigint DEFAULT '0',\n  `accept_cod` bigint DEFAULT '1',\n  `auto_capture` bigint DEFAULT '1',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "merchant_payout_beneficiaries": "CREATE TABLE IF NOT EXISTS `merchant_payout_beneficiaries` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `entity_id` bigint NOT NULL,\n  `account_holder_name` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `bank_name` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `account_number` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `ifsc_code` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `account_type` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'CURRENT',\n  `upi_vpa` longtext COLLATE utf8mb4_unicode_ci,\n  `verification_status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'PENDING',\n  `penny_drop_reference` longtext COLLATE utf8mb4_unicode_ci,\n  `registered_legal_name` longtext COLLATE utf8mb4_unicode_ci,\n  `is_primary` bigint DEFAULT '1',\n  `payout_schedule` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'DAILY',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "merchant_payout_ledger": "CREATE TABLE IF NOT EXISTS `merchant_payout_ledger` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `entity_id` bigint NOT NULL,\n  `beneficiary_id` bigint NOT NULL,\n  `payout_batch_id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `gross_amount` double NOT NULL,\n  `platform_fee` double DEFAULT '0',\n  `tax_on_fee` double DEFAULT '0',\n  `net_payout_amount` double NOT NULL,\n  `currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'INR',\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'PENDING',\n  `bank_utr` longtext COLLATE utf8mb4_unicode_ci,\n  `failure_reason` longtext COLLATE utf8mb4_unicode_ci,\n  `dispatched_at` datetime DEFAULT NULL,\n  `settled_at` datetime DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "password_resets": "CREATE TABLE IF NOT EXISTS `password_resets` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `user_id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `token_hash` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `expires_at` datetime NOT NULL,\n  `used` bigint DEFAULT '0',\n  `ip_address` longtext COLLATE utf8mb4_unicode_ci,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "properties": "CREATE TABLE IF NOT EXISTS `properties` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `name` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `city` longtext COLLATE utf8mb4_unicode_ci,\n  `timezone` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'Asia/Kolkata',\n  `inventory_mode` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'MANUAL',\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'ACTIVE',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `description` text COLLATE utf8mb4_unicode_ci,\n  `property_type` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT 'RESORT',\n  `user_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `email` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `phone` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `website` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `social_links_json` text COLLATE utf8mb4_unicode_ci,\n  `address` text COLLATE utf8mb4_unicode_ci,\n  `district` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `state` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `country` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT 'India',\n  `postal_code` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `latitude` double DEFAULT NULL,\n  `longitude` double DEFAULT NULL,\n  `check_in_time` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT '14:00',\n  `check_out_time` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT '11:00',\n  `languages_json` text COLLATE utf8mb4_unicode_ci,\n  `currency` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT 'INR',\n  `logo_url` text COLLATE utf8mb4_unicode_ci,\n  `cover_image_url` text COLLATE utf8mb4_unicode_ci,\n  `primary_image_url` text COLLATE utf8mb4_unicode_ci,\n  `gallery_json` text COLLATE utf8mb4_unicode_ci,\n  `publication_status` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT 'PUBLISHED',\n  `published_at` datetime DEFAULT NULL,\n  `published_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `version` int DEFAULT '1',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `deleted_at` datetime DEFAULT NULL,\n  `deleted_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "quote_items": "CREATE TABLE IF NOT EXISTS `quote_items` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `quote_id` bigint NOT NULL,\n  `room_type_id` bigint DEFAULT NULL,\n  `description` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `quantity` bigint NOT NULL DEFAULT '1',\n  `nights` bigint NOT NULL DEFAULT '1',\n  `unit_rate` double NOT NULL DEFAULT '0',\n  `amount` double NOT NULL DEFAULT '0',\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "quotes": "CREATE TABLE IF NOT EXISTS `quotes` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `enquiry_id` bigint NOT NULL,\n  `quote_number` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'INR',\n  `subtotal` double NOT NULL DEFAULT '0',\n  `tax_total` double NOT NULL DEFAULT '0',\n  `total` double NOT NULL DEFAULT '0',\n  `valid_until` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'DRAFT',\n  `created_by` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `notes` longtext COLLATE utf8mb4_unicode_ci,\n  `sent_at` datetime DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "room_inventory_daily": "CREATE TABLE IF NOT EXISTS `room_inventory_daily` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `room_type_id` bigint NOT NULL,\n  `inventory_date` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `available_qty` bigint DEFAULT '5',\n  `base_rate` double DEFAULT '3500',\n  `is_closed` bigint DEFAULT '0',\n  `updated_by` longtext COLLATE utf8mb4_unicode_ci,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `total_rooms` int DEFAULT '5',\n  `blocked_qty` int DEFAULT '0',\n  `out_of_service_qty` int DEFAULT '0',\n  `allocated_qty` int DEFAULT '0',\n  `notes` text COLLATE utf8mb4_unicode_ci,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "room_types": "CREATE TABLE IF NOT EXISTS `room_types` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `property_id` bigint NOT NULL DEFAULT '1',\n  `name` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `max_adults` bigint DEFAULT '2',\n  `max_children` bigint DEFAULT '2',\n  `base_rate` double DEFAULT '3500',\n  `description` longtext COLLATE utf8mb4_unicode_ci,\n  `active` bigint DEFAULT '1',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `room_code` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `room_size` double DEFAULT '350',\n  `size_unit` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT 'sq_ft',\n  `bed_type` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT '1 King Bed',\n  `bed_count` int DEFAULT '1',\n  `max_occupancy` int DEFAULT '3',\n  `standard_occupancy` int DEFAULT '2',\n  `extra_adult_capacity` int DEFAULT '1',\n  `extra_child_capacity` int DEFAULT '1',\n  `extra_adult_price` double DEFAULT '1200',\n  `extra_child_price` double DEFAULT '600',\n  `bathroom_count` int DEFAULT '1',\n  `view_type` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT 'Garden View',\n  `smoking_policy` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT 'NON_SMOKING',\n  `accessibility_info` text COLLATE utf8mb4_unicode_ci,\n  `amenities_json` text COLLATE utf8mb4_unicode_ci,\n  `primary_image_url` text COLLATE utf8mb4_unicode_ci,\n  `status` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT 'ACTIVE',\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "settings": "CREATE TABLE IF NOT EXISTS `settings` (\n  `key` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `value` longtext COLLATE utf8mb4_unicode_ci,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`key`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "templates": "CREATE TABLE IF NOT EXISTS `templates` (\n  `id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `name` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `meta_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `language` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'en',\n  `category` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'MARKETING',\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'APPROVED',\n  `parameter_format` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'POSITIONAL',\n  `body_text` longtext COLLATE utf8mb4_unicode_ci,\n  `variables` longtext COLLATE utf8mb4_unicode_ci,\n  `components` longtext COLLATE utf8mb4_unicode_ci,\n  `buttons` longtext COLLATE utf8mb4_unicode_ci,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `header_type` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'NONE',\n  `header_text` longtext COLLATE utf8mb4_unicode_ci,\n  `header_media_url` longtext COLLATE utf8mb4_unicode_ci,\n  `footer_text` longtext COLLATE utf8mb4_unicode_ci,\n  `rejection_reason` longtext COLLATE utf8mb4_unicode_ci,\n  `version` bigint DEFAULT '1',\n  `submitted_at` datetime DEFAULT NULL,\n  `approved_at` datetime DEFAULT NULL,\n  `user_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `tenant_id` bigint DEFAULT '1',\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "tenants": "CREATE TABLE IF NOT EXISTS `tenants` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `name` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `slug` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'ACTIVE',\n  `plan_code` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'TRIAL',\n  `subscription_status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'TRIALING',\n  `trial_ends_at` datetime DEFAULT NULL,\n  `parent_agency_tenant_id` bigint DEFAULT NULL,\n  `branding_json` json DEFAULT NULL,\n  `gstin` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `billing_address` text COLLATE utf8mb4_unicode_ci,\n  `quota_monthly_messages` int NOT NULL DEFAULT '10000',\n  `quota_waba_lines` int NOT NULL DEFAULT '1',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `deleted_at` datetime DEFAULT NULL,\n  `deleted_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `timezone` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'Asia/Kolkata',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "tenant_subscriptions": "CREATE TABLE IF NOT EXISTS `tenant_subscriptions` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL,\n  `plan_code` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `billing_cycle` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MONTHLY',\n  `amount_inr` double NOT NULL DEFAULT '0',\n  `gst_inr` double NOT NULL DEFAULT '0',\n  `total_inr` double NOT NULL DEFAULT '0',\n  `razorpay_subscription_id` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `razorpay_payment_id` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `invoice_number` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',\n  `period_start` datetime DEFAULT NULL,\n  `period_end` datetime DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_sub_tenant` (`tenant_id`, `status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "tenant_user_memberships": "CREATE TABLE IF NOT EXISTS `tenant_user_memberships` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `user_id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `tenant_id` bigint NOT NULL,\n  `role` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ADMIN',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_user_tenant_membership` (`user_id`, `tenant_id`),\n  KEY `idx_membership_tenant` (`tenant_id`, `user_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "unified_order_items": "CREATE TABLE IF NOT EXISTS `unified_order_items` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `order_id` bigint NOT NULL,\n  `item_id` bigint NOT NULL,\n  `variant_id` bigint DEFAULT NULL,\n  `item_title` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `variant_title` longtext COLLATE utf8mb4_unicode_ci,\n  `quantity` bigint NOT NULL DEFAULT '1',\n  `unit_price` double NOT NULL,\n  `tax_rate` double DEFAULT '0',\n  `is_tax_inclusive` tinyint(1) DEFAULT '0',\n  `tax_amount` double DEFAULT '0',\n  `total_price` double NOT NULL,\n  `special_instructions` longtext COLLATE utf8mb4_unicode_ci,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "unified_orders": "CREATE TABLE IF NOT EXISTS `unified_orders` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `entity_id` bigint NOT NULL,\n  `order_number` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `domain` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `customer_name` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `customer_phone` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `customer_email` longtext COLLATE utf8mb4_unicode_ci,\n  `source` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'CHAT_LINK',\n  `link_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `check_in_date` longtext COLLATE utf8mb4_unicode_ci,\n  `check_out_date` longtext COLLATE utf8mb4_unicode_ci,\n  `table_number` longtext COLLATE utf8mb4_unicode_ci,\n  `appointment_slot` longtext COLLATE utf8mb4_unicode_ci,\n  `shipping_address_json` longtext COLLATE utf8mb4_unicode_ci,\n  `subtotal` double NOT NULL DEFAULT '0',\n  `tax_total` double NOT NULL DEFAULT '0',\n  `discount_total` double DEFAULT '0',\n  `grand_total` double NOT NULL DEFAULT '0',\n  `currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'INR',\n  `order_status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'PENDING',\n  `payment_status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'UNPAID',\n  `payment_method` longtext COLLATE utf8mb4_unicode_ci,\n  `payment_reference` longtext COLLATE utf8mb4_unicode_ci,\n  `notes` longtext COLLATE utf8mb4_unicode_ci,\n  `metadata_json` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT '{}',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "users": "CREATE TABLE IF NOT EXISTS `users` (\n  `id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `name` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `email` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `phone` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `password_hash` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `role` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'USER',\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'ACTIVE',\n  `assigned_phone_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `last_login_at` datetime DEFAULT NULL,\n  `tenant_id` bigint DEFAULT '1',\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "waba_phone_numbers": "CREATE TABLE IF NOT EXISTS `waba_phone_numbers` (\n  `id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `display_name` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `phone_number` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `phone_number_id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `waba_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `quality_rating` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'GREEN',\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'VERIFIED',\n  `is_default` bigint DEFAULT '0',\n  `registered_by` longtext COLLATE utf8mb4_unicode_ci,\n  `access_token` longtext COLLATE utf8mb4_unicode_ci,\n  `access_token_enc` longtext COLLATE utf8mb4_unicode_ci,\n  `token_type` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'PERMANENT',\n  `coexistence_mode` tinyint(1) NOT NULL DEFAULT '0',\n  `embedded_signup_version` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'v4',\n  `last_verified_at` datetime DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "whatsapp_flows": "CREATE TABLE IF NOT EXISTS `whatsapp_flows` (\n  `id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `user_id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `name` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `description` longtext COLLATE utf8mb4_unicode_ci,\n  `meta_flow_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'DRAFT',\n  `categories` text COLLATE utf8mb4_unicode_ci,\n  `flow_json` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `json_version` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT '3.1',\n  `data_api_version` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT '3.0',\n  `endpoint_uri` longtext COLLATE utf8mb4_unicode_ci,\n  `preview_url` longtext COLLATE utf8mb4_unicode_ci,\n  `validation_errors` longtext COLLATE utf8mb4_unicode_ci,\n  `sync_status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'LOCAL',\n  `last_sync_at` datetime DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "tenant_settings": "CREATE TABLE IF NOT EXISTS `tenant_settings` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL,\n  `setting_key` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `setting_value` longtext COLLATE utf8mb4_unicode_ci,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_tenant_setting_key` (`tenant_id`, `setting_key`),\n  KEY `idx_tenant_settings_tenant` (`tenant_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "whatsapp_messages": "CREATE TABLE IF NOT EXISTS `whatsapp_messages` (\n  `id` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `tenant_id` bigint DEFAULT '1',\n  `user_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `phone_number_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `campaign_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `recipient_phone` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `direction` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'OUTBOUND',\n  `message_type` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `template_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `template_name` longtext COLLATE utf8mb4_unicode_ci,\n  `template_category` longtext COLLATE utf8mb4_unicode_ci,\n  `message_body` longtext COLLATE utf8mb4_unicode_ci,\n  `components_json` longtext COLLATE utf8mb4_unicode_ci,\n  `status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'SENT',\n  `meta_message_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `error_code` longtext COLLATE utf8mb4_unicode_ci,\n  `error_message` longtext COLLATE utf8mb4_unicode_ci,\n  `estimated_cost` double DEFAULT '0',\n  `currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'INR',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `delivered_at` datetime DEFAULT NULL,\n  `read_at` datetime DEFAULT NULL,\n  `failed_at` datetime DEFAULT NULL,\n  PRIMARY KEY (`id`),\n  KEY `idx_wa_messages_meta_id` (`meta_message_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "whatsapp_usage_ledger": "CREATE TABLE IF NOT EXISTS `whatsapp_usage_ledger` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint DEFAULT '1',\n  `user_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `phone_number_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `campaign_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `message_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `meta_message_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `recipient_phone` longtext COLLATE utf8mb4_unicode_ci,\n  `category` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'MARKETING',\n  `unit_cost` double DEFAULT '0',\n  `currency` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'INR',\n  `billing_status` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'ESTIMATED',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "conversation_flows": "CREATE TABLE IF NOT EXISTS `conversation_flows` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `uuid` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `property_id` bigint DEFAULT NULL,\n  `phone_number_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `description` text COLLATE utf8mb4_unicode_ci,\n  `category` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'HOSPITALITY_ENQUIRY',\n  `flow_role` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MAIN',\n  `trigger_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'KEYWORD_MATCH',\n  `trigger_keywords_json` text COLLATE utf8mb4_unicode_ci,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',\n  `approval_required` tinyint NOT NULL DEFAULT '0',\n  `approval_state` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'NOT_REQUIRED',\n  `published_version_id` bigint DEFAULT NULL,\n  `current_draft_version_id` bigint DEFAULT NULL,\n  `is_default` tinyint NOT NULL DEFAULT '0',\n  `is_root_menu` tinyint(1) NOT NULL DEFAULT '0',\n  `installed_from_template_id` bigint DEFAULT NULL,\n  `installed_from_version_id` bigint DEFAULT NULL,\n  `priority` int NOT NULL DEFAULT '10',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `idx_flows_uuid` (`uuid`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "conversation_flow_versions": "CREATE TABLE IF NOT EXISTS `conversation_flow_versions` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `flow_id` bigint NOT NULL,\n  `version_number` int NOT NULL,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',\n  `nodes_json` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `transitions_json` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `variables_json` longtext COLLATE utf8mb4_unicode_ci,\n  `validation_report_json` longtext COLLATE utf8mb4_unicode_ci,\n  `changelog` text COLLATE utf8mb4_unicode_ci,\n  `published_at` datetime DEFAULT NULL,\n  `published_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_flow_version` (`flow_id`, `version_number`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "flow_approval_requests": "CREATE TABLE IF NOT EXISTS `flow_approval_requests` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `flow_id` bigint NOT NULL,\n  `stage` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',\n  `summary` text COLLATE utf8mb4_unicode_ci,\n  `checklist_json` longtext COLLATE utf8mb4_unicode_ci,\n  `requested_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `reviewed_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `decision_note` text COLLATE utf8mb4_unicode_ci,\n  `requested_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `decided_at` datetime DEFAULT NULL,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_flow_approval_lookup` (`tenant_id`, `flow_id`, `stage`, `status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "flow_preview_links": "CREATE TABLE IF NOT EXISTS `flow_preview_links` (\n  `id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `flow_id` bigint NOT NULL,\n  `flow_version_id` bigint NOT NULL,\n  `token_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `token_prefix` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `title` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `graph_json` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',\n  `expires_at` datetime NOT NULL,\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `last_accessed_at` datetime DEFAULT NULL,\n  `revoked_at` datetime DEFAULT NULL,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `idx_flow_preview_token_hash` (`token_hash`),\n  KEY `idx_flow_preview_lookup` (`tenant_id`, `flow_id`, `status`),\n  KEY `idx_flow_preview_expiry` (`status`, `expires_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "conversation_flow_templates": "CREATE TABLE IF NOT EXISTS `conversation_flow_templates` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint DEFAULT NULL,\n  `slug` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `description` text COLLATE utf8mb4_unicode_ci,\n  `industry` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'HOSPITALITY',\n  `category` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'BOOKING',\n  `nodes_json` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `transitions_json` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `variables_json` longtext COLLATE utf8mb4_unicode_ci,\n  `is_system` tinyint NOT NULL DEFAULT '1',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `idx_flow_template_slug` (`slug`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "conversation_flow_sessions": "CREATE TABLE IF NOT EXISTS `conversation_flow_sessions` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `session_key` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `property_id` bigint DEFAULT '1',\n  `channel` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'WHATSAPP',\n  `sender_phone` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `flow_id` bigint NOT NULL,\n  `flow_version_id` bigint NOT NULL,\n  `current_node_id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `session_status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',\n  `collected_data_json` longtext COLLATE utf8mb4_unicode_ci,\n  `navigation_stack_json` json DEFAULT NULL,\n  `call_stack_json` json DEFAULT NULL,\n  `last_interaction_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `expires_at` datetime DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `idx_flow_session_key` (`session_key`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "flow_global_settings": "CREATE TABLE IF NOT EXISTS `flow_global_settings` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `phone_number_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `root_flow_id` bigint DEFAULT NULL,\n  `menu_keywords_json` json DEFAULT NULL,\n  `back_keywords_json` json DEFAULT NULL,\n  `handoff_keywords_json` json DEFAULT NULL,\n  `session_ttl_minutes` int NOT NULL DEFAULT '1440',\n  `fallback_message` text COLLATE utf8mb4_unicode_ci,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uq_fgs` (`tenant_id`, `phone_number_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "conversation_flow_events": "CREATE TABLE IF NOT EXISTS `conversation_flow_events` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `session_id` bigint NOT NULL,\n  `flow_id` bigint NOT NULL,\n  `flow_version_id` bigint NOT NULL,\n  `node_id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `node_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `event_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `payload_json` longtext COLLATE utf8mb4_unicode_ci,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_flow_events_session` (`session_id`),\n  KEY `idx_flow_events_flow` (`flow_id`, `created_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "flow_message_templates": "CREATE TABLE IF NOT EXISTS `flow_message_templates` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `property_id` bigint DEFAULT NULL,\n  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `category` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CONVERSATION',\n  `content` text COLLATE utf8mb4_unicode_ci NOT NULL,\n  `variables_json` text COLLATE utf8mb4_unicode_ci,\n  `buttons_json` text COLLATE utf8mb4_unicode_ci,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_flow_msg_tpl_code` (`tenant_id`, `code`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "crm_pipelines": "CREATE TABLE IF NOT EXISTS `crm_pipelines` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `slug` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `industry_type` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `stages_json` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `custom_fields_schema` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `active_status` tinyint(1) DEFAULT '1',\n  `delete_status` tinyint(1) DEFAULT '0',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_crm_pipelines_tenant` (`tenant_id`, `delete_status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "crm_records": "CREATE TABLE IF NOT EXISTS `crm_records` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `pipeline_id` bigint NOT NULL,\n  `contact_phone` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `contact_name` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `contact_email` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `stage_key` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `lead_score` int DEFAULT '0',\n  `deal_value` double DEFAULT '0',\n  `tags_json` longtext COLLATE utf8mb4_unicode_ci,\n  `assigned_user_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `custom_attributes` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `source_flow_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `source_session_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `active_status` tinyint(1) DEFAULT '1',\n  `delete_status` tinyint(1) DEFAULT '0',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_crm_records_tenant_pipeline_stage` (`tenant_id`, `pipeline_id`, `stage_key`),\n  KEY `idx_crm_records_tenant_phone` (`tenant_id`, `contact_phone`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "workflow_triggers": "CREATE TABLE IF NOT EXISTS `workflow_triggers` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `phone_number_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `flow_id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `trigger_key` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `trigger_type` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `match_config_json` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `secret_token` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `priority` int DEFAULT '100',\n  `active_status` tinyint(1) DEFAULT '1',\n  `delete_status` tinyint(1) DEFAULT '0',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_workflow_triggers_key` (`trigger_key`),\n  KEY `idx_workflow_triggers_lookup` (`tenant_id`, `trigger_type`, `active_status`, `delete_status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "workflow_scheduled_jobs": "CREATE TABLE IF NOT EXISTS `workflow_scheduled_jobs` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `session_id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `flow_id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `resume_node_id` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `resume_handle` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT 'default',\n  `job_type` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT 'DELAY_RESUME',\n  `cancel_on_reply` tinyint(1) DEFAULT '1',\n  `run_at` datetime NOT NULL,\n  `status` varchar(24) COLLATE utf8mb4_unicode_ci DEFAULT 'PENDING',\n  `attempts` int DEFAULT '0',\n  `last_error` longtext COLLATE utf8mb4_unicode_ci,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_workflow_jobs_status_run` (`status`, `run_at`),\n  KEY `idx_workflow_jobs_session` (`session_id`, `status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "inapp_experiences": "CREATE TABLE IF NOT EXISTS `inapp_experiences` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `slug` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `domain_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CUSTOM',\n  `business_entity_id` bigint DEFAULT NULL,\n  `crm_pipeline_id` bigint DEFAULT NULL,\n  `assigned_phone_number_id` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `entry_screen_key` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'welcome',\n  `theme_json` longtext COLLATE utf8mb4_unicode_ci,\n  `features_json` longtext COLLATE utf8mb4_unicode_ci,\n  `business_hours_json` longtext COLLATE utf8mb4_unicode_ci,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_by` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT 'system',\n  `updated_by` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT 'system',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `idx_inapp_exp_slug` (`slug`),\n  KEY `idx_inapp_exp_tenant` (`tenant_id`, `delete_status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "inapp_screens": "CREATE TABLE IF NOT EXISTS `inapp_screens` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `experience_id` bigint NOT NULL,\n  `screen_key` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `subtitle` text COLLATE utf8mb4_unicode_ci,\n  `screen_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `config_json` longtext COLLATE utf8mb4_unicode_ci,\n  `navigation_rules_json` longtext COLLATE utf8mb4_unicode_ci,\n  `display_order` int NOT NULL DEFAULT '0',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_by` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT 'system',\n  `updated_by` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT 'system',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `idx_inapp_screen_key` (`experience_id`, `screen_key`),\n  KEY `idx_inapp_screen_tenant` (`tenant_id`, `experience_id`, `delete_status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "inapp_form_fields": "CREATE TABLE IF NOT EXISTS `inapp_form_fields` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `screen_id` bigint NOT NULL,\n  `field_key` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `label` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `placeholder` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT '',\n  `input_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `options_json` longtext COLLATE utf8mb4_unicode_ci,\n  `validation_rules_json` longtext COLLATE utf8mb4_unicode_ci,\n  `crm_field_mapping` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `display_order` int NOT NULL DEFAULT '0',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_by` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT 'system',\n  `updated_by` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT 'system',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `idx_inapp_field_key` (`screen_id`, `field_key`),\n  KEY `idx_inapp_field_tenant` (`tenant_id`, `screen_id`, `delete_status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "inapp_sessions": "CREATE TABLE IF NOT EXISTS `inapp_sessions` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `experience_id` bigint NOT NULL,\n  `session_token` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `visitor_phone` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `visitor_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `visitor_email` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `current_screen_key` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'welcome',\n  `navigation_stack_json` longtext COLLATE utf8mb4_unicode_ci,\n  `state_data_json` longtext COLLATE utf8mb4_unicode_ci,\n  `crm_record_id` bigint DEFAULT NULL,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',\n  `last_activity_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `expires_at` datetime DEFAULT NULL,\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `idx_inapp_session_token` (`session_token`),\n  KEY `idx_inapp_session_exp` (`tenant_id`, `experience_id`, `status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "inapp_rate_negotiations": "CREATE TABLE IF NOT EXISTS `inapp_rate_negotiations` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `experience_id` bigint NOT NULL,\n  `session_id` bigint DEFAULT NULL,\n  `catalog_item_id` bigint DEFAULT NULL,\n  `item_title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `quantity` int NOT NULL DEFAULT '1',\n  `base_unit_price` decimal(12,2) NOT NULL DEFAULT '0.00',\n  `customer_offer_price` decimal(12,2) NOT NULL DEFAULT '0.00',\n  `agent_counter_price` decimal(12,2) DEFAULT NULL,\n  `approved_final_price` decimal(12,2) DEFAULT NULL,\n  `notes` text COLLATE utf8mb4_unicode_ci,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING_AGENT',\n  `assigned_user_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `valid_until` datetime DEFAULT NULL,\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_by` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT 'system',\n  `updated_by` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT 'system',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_inapp_neg_session` (`session_id`),\n  KEY `idx_inapp_neg_exp` (`tenant_id`, `experience_id`, `status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "inapp_call_requests": "CREATE TABLE IF NOT EXISTS `inapp_call_requests` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `experience_id` bigint NOT NULL,\n  `session_id` bigint DEFAULT NULL,\n  `visitor_phone` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `visitor_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `call_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'INSTANT_CALLBACK',\n  `topic` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT '',\n  `preferred_slot_at` datetime DEFAULT NULL,\n  `sla_deadline_at` datetime DEFAULT NULL,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'QUEUED',\n  `assigned_user_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `call_notes` text COLLATE utf8mb4_unicode_ci,\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_by` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT 'system',\n  `updated_by` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT 'system',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_inapp_call_session` (`session_id`),\n  KEY `idx_inapp_call_exp` (`tenant_id`, `experience_id`, `status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "system_job_queue": "CREATE TABLE IF NOT EXISTS `system_job_queue` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `queue_name` varchar(48) NOT NULL DEFAULT 'default',\n  `job_type` varchar(64) NOT NULL,\n  `idempotency_key` varchar(160) DEFAULT NULL,\n  `payload_json` json NOT NULL,\n  `priority` int NOT NULL DEFAULT '50',\n  `status` varchar(24) NOT NULL DEFAULT 'PENDING',\n  `run_at` datetime NOT NULL,\n  `attempts` int NOT NULL DEFAULT '0',\n  `max_attempts` int NOT NULL DEFAULT '5',\n  `locked_by` varchar(96) DEFAULT NULL,\n  `locked_at` datetime DEFAULT NULL,\n  `last_error` text,\n  `completed_at` datetime DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_system_job_idempotency` (`idempotency_key`),\n  KEY `idx_job_claim` (`queue_name`, `status`, `run_at`, `priority`),\n  KEY `idx_job_stale_lock` (`status`, `locked_at`),\n  KEY `idx_job_tenant_status` (`tenant_id`, `status`, `created_at`),\n  KEY `idx_job_purge` (`status`, `updated_at`),\n  KEY `idx_job_active_type` (`status`, `job_type`, `tenant_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "system_job_schedules": "CREATE TABLE IF NOT EXISTS `system_job_schedules` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `schedule_name` varchar(64) NOT NULL,\n  `job_type` varchar(64) NOT NULL,\n  `queue_name` varchar(48) NOT NULL DEFAULT 'maintenance',\n  `cron_expression` varchar(64) DEFAULT NULL,\n  `interval_seconds` int NOT NULL DEFAULT '60',\n  `payload_json` json DEFAULT NULL,\n  `is_enabled` tinyint(1) NOT NULL DEFAULT '1',\n  `last_enqueued_at` datetime DEFAULT NULL,\n  `next_run_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_system_job_schedule_name` (`schedule_name`),\n  KEY `idx_sched_next` (`is_enabled`, `next_run_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "contact_marketing_cooldowns": "CREATE TABLE IF NOT EXISTS `contact_marketing_cooldowns` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `phone_e164` varchar(32) NOT NULL,\n  `phone_number_id` varchar(64) DEFAULT NULL,\n  `error_code` int NOT NULL DEFAULT '131049',\n  `reason` text DEFAULT NULL,\n  `cooldown_until` datetime NOT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uk_cooldown_tenant_phone` (`tenant_id`, `phone_e164`),\n  KEY `idx_cooldown_until` (`tenant_id`, `cooldown_until`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ai_knowledge_sources": "CREATE TABLE IF NOT EXISTS `ai_knowledge_sources` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `source_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'TEXT_FAQ',\n  `content_text` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `tags_json` json DEFAULT NULL,\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `deleted_at` datetime DEFAULT NULL,\n  `deleted_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_ai_know_tenant` (`tenant_id`, `active_status`, `delete_status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ai_agent_configs": "CREATE TABLE IF NOT EXISTS `ai_agent_configs` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL UNIQUE,\n  `enabled` tinyint(1) NOT NULL DEFAULT '0',\n  `business_persona` text COLLATE utf8mb4_unicode_ci,\n  `allowed_tasks_json` json DEFAULT NULL,\n  `supported_languages_json` json DEFAULT NULL,\n  `handoff_keywords_json` json DEFAULT NULL,\n  `confidence_threshold` double NOT NULL DEFAULT '0.65',\n  `max_ai_turns_before_handoff` int NOT NULL DEFAULT '8',\n  `voice_transcription_enabled` tinyint(1) NOT NULL DEFAULT '1',\n  `auto_sync_catalog` tinyint(1) NOT NULL DEFAULT '1',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `deleted_at` datetime DEFAULT NULL,\n  `deleted_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uk_ai_agent_tenant` (`tenant_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ai_interaction_logs": "CREATE TABLE IF NOT EXISTS `ai_interaction_logs` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `sender_phone` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `input_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'TEXT',\n  `user_input` text COLLATE utf8mb4_unicode_ci NOT NULL,\n  `detected_language` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'en',\n  `matched_sources_json` json DEFAULT NULL,\n  `ai_reply` text COLLATE utf8mb4_unicode_ci NOT NULL,\n  `confidence` double NOT NULL DEFAULT '1.0',\n  `triggered_handoff` tinyint(1) NOT NULL DEFAULT '0',\n  `latency_ms` int NOT NULL DEFAULT '0',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_ai_logs_tenant` (`tenant_id`, `created_at`),\n  KEY `idx_ai_logs_phone` (`sender_phone`(32), `created_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "catalog_item_media": "CREATE TABLE IF NOT EXISTS `catalog_item_media` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `catalog_item_id` bigint NOT NULL,\n  `media_type` varchar(32) NOT NULL DEFAULT 'IMAGE',\n  `media_url` varchar(512) DEFAULT NULL,\n  `image_url` varchar(512) DEFAULT NULL,\n  `thumbnail_url` varchar(512) DEFAULT NULL,\n  `caption` varchar(200) DEFAULT NULL,\n  `is_primary` tinyint(1) DEFAULT '0',\n  `sort_order` int DEFAULT '0',\n  `display_order` int DEFAULT '0',\n  `meta_media_id` varchar(128) DEFAULT NULL,\n  `meta_media_expires_at` datetime DEFAULT NULL,\n  `file_size_kb` int DEFAULT NULL,\n  `active_status` tinyint(1) DEFAULT '1',\n  `delete_status` tinyint(1) DEFAULT '0',\n  `created_by` varchar(64) DEFAULT NULL,\n  `updated_by` varchar(64) DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_media_item` (`catalog_item_id`, `delete_status`, `is_primary`, `display_order`),\n  KEY `idx_cmedia_item` (`catalog_item_id`, `delete_status`, `is_primary`, `display_order`),\n  KEY `idx_media_tenant` (`tenant_id`, `catalog_item_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "catalog_availability_slots": "CREATE TABLE IF NOT EXISTS `catalog_availability_slots` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `entity_id` bigint DEFAULT NULL,\n  `catalog_item_id` bigint DEFAULT NULL,\n  `master_resource_id` bigint DEFAULT NULL,\n  `slot_date` date NOT NULL,\n  `slot_start` time DEFAULT NULL,\n  `slot_end` time DEFAULT NULL,\n  `start_time` time DEFAULT NULL,\n  `end_time` time DEFAULT NULL,\n  `total_capacity` int NOT NULL DEFAULT '1',\n  `booked_capacity` int NOT NULL DEFAULT '0',\n  `held_capacity` int NOT NULL DEFAULT '0',\n  `override_price` double DEFAULT NULL,\n  `is_blocked` tinyint(1) DEFAULT '0',\n  `is_active` tinyint(1) DEFAULT '1',\n  `active_status` tinyint(1) DEFAULT '1',\n  `delete_status` tinyint(1) DEFAULT '0',\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uq_item_slot` (`tenant_id`, `catalog_item_id`, `slot_date`, `slot_start`),\n  KEY `idx_slot_lookup` (`tenant_id`, `catalog_item_id`, `slot_date`, `is_blocked`),\n  KEY `idx_cslot_date` (`tenant_id`, `catalog_item_id`, `slot_date`, `is_blocked`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "catalog_inventory_holds": "CREATE TABLE IF NOT EXISTS `catalog_inventory_holds` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `catalog_item_id` bigint NOT NULL,\n  `slot_id` bigint DEFAULT NULL,\n  `master_resource_id` bigint DEFAULT NULL,\n  `hold_token` varchar(128) DEFAULT NULL,\n  `session_ref` varchar(128) DEFAULT NULL,\n  `hold_type` varchar(32) NOT NULL DEFAULT 'ITEM_STOCK',\n  `quantity` int NOT NULL DEFAULT '1',\n  `customer_phone` varchar(32) DEFAULT NULL,\n  `customer_name` varchar(128) DEFAULT NULL,\n  `slot_date` date DEFAULT NULL,\n  `slot_start` time DEFAULT NULL,\n  `check_in` date DEFAULT NULL,\n  `check_out` date DEFAULT NULL,\n  `status` varchar(24) DEFAULT 'HELD',\n  `expires_at` datetime NOT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_hold_expiry` (`status`, `expires_at`),\n  KEY `idx_chold_exp` (`status`, `expires_at`),\n  KEY `idx_hold_token` (`tenant_id`, `hold_token`),\n  KEY `idx_hold_session` (`session_ref`, `status`),\n  KEY `idx_hold_item` (`tenant_id`, `catalog_item_id`, `status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "catalog_addon_groups": "CREATE TABLE IF NOT EXISTS `catalog_addon_groups` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `entity_id` bigint DEFAULT NULL,\n  `catalog_item_id` bigint DEFAULT NULL,\n  `master_category_id` bigint DEFAULT NULL,\n  `title` varchar(128) DEFAULT NULL,\n  `name` varchar(128) NOT NULL,\n  `code` varchar(64) DEFAULT NULL,\n  `description` varchar(255) DEFAULT NULL,\n  `selection_type` varchar(32) NOT NULL DEFAULT 'MULTI_CHOICE',\n  `is_required` tinyint(1) DEFAULT '0',\n  `min_select` int DEFAULT '0',\n  `max_select` int DEFAULT '5',\n  `applies_to_category` varchar(100) DEFAULT NULL,\n  `applies_to_item_ids_json` json DEFAULT NULL,\n  `is_upsell_featured` tinyint(1) DEFAULT '1',\n  `sort_order` int DEFAULT '0',\n  `display_order` int DEFAULT '0',\n  `active_status` tinyint(1) DEFAULT '1',\n  `delete_status` tinyint(1) DEFAULT '0',\n  `created_by` varchar(64) DEFAULT NULL,\n  `updated_by` varchar(64) DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_addon_groups_tenant` (`tenant_id`, `delete_status`, `is_upsell_featured`),\n  KEY `idx_caddon_grp_cat` (`tenant_id`, `master_category_id`, `delete_status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "catalog_addons": "CREATE TABLE IF NOT EXISTS `catalog_addons` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `group_id` bigint NOT NULL,\n  `master_tax_slab_id` bigint DEFAULT NULL,\n  `name` varchar(128) NOT NULL,\n  `description` varchar(255) DEFAULT NULL,\n  `image_url` varchar(512) DEFAULT NULL,\n  `price` double NOT NULL DEFAULT '0',\n  `price_mode` varchar(32) NOT NULL DEFAULT 'FIXED',\n  `gst_percent` double DEFAULT '0',\n  `stock_qty` int DEFAULT NULL,\n  `is_default` tinyint(1) DEFAULT '0',\n  `max_quantity` int DEFAULT '10',\n  `is_available` tinyint(1) DEFAULT '1',\n  `sort_order` int DEFAULT '0',\n  `display_order` int DEFAULT '0',\n  `active_status` tinyint(1) DEFAULT '1',\n  `delete_status` tinyint(1) DEFAULT '0',\n  `created_by` varchar(64) DEFAULT NULL,\n  `updated_by` varchar(64) DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_addon_group` (`group_id`, `delete_status`, `is_available`, `display_order`),\n  KEY `idx_caddon_grp` (`group_id`, `delete_status`, `is_available`, `display_order`),\n  KEY `idx_addons_tenant` (`tenant_id`, `delete_status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "catalog_pricing_rules": "CREATE TABLE IF NOT EXISTS `catalog_pricing_rules` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `entity_id` bigint DEFAULT NULL,\n  `catalog_item_id` bigint DEFAULT NULL,\n  `master_category_id` bigint DEFAULT NULL,\n  `applies_to_item_id` bigint DEFAULT NULL,\n  `applies_to_category` varchar(100) DEFAULT NULL,\n  `title` varchar(128) DEFAULT NULL,\n  `name` varchar(128) DEFAULT NULL,\n  `rule_type` varchar(32) NOT NULL,\n  `promo_code` varchar(40) DEFAULT NULL,\n  `discount_mode` varchar(32) DEFAULT 'PERCENTAGE',\n  `discount_value` double DEFAULT '0',\n  `min_qty` int DEFAULT '1',\n  `date_from` date DEFAULT NULL,\n  `date_to` date DEFAULT NULL,\n  `start_date` date DEFAULT NULL,\n  `end_date` date DEFAULT NULL,\n  `days_of_week_json` json DEFAULT NULL,\n  `criteria_json` json DEFAULT NULL,\n  `adjustment_type` varchar(32) DEFAULT NULL,\n  `adjustment_value` double DEFAULT NULL,\n  `priority` int DEFAULT '50',\n  `is_active` tinyint(1) DEFAULT '1',\n  `active_status` tinyint(1) DEFAULT '1',\n  `delete_status` tinyint(1) DEFAULT '0',\n  `created_by` varchar(64) DEFAULT NULL,\n  `updated_by` varchar(64) DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_pricing_rules_tenant` (`tenant_id`, `rule_type`, `delete_status`),\n  KEY `idx_cpricing_cat` (`tenant_id`, `master_category_id`, `delete_status`),\n  KEY `idx_pricing_promo` (`tenant_id`, `promo_code`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "master_domain_profiles": "CREATE TABLE IF NOT EXISTS `master_domain_profiles` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `domain_key` varchar(48) NOT NULL,\n  `display_name` varchar(128) NOT NULL,\n  `description` text NULL,\n  `icon` varchar(64) NULL,\n  `is_primary` tinyint(1) NOT NULL DEFAULT '0',\n  `settings_json` json DEFAULT NULL,\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `deleted_at` datetime DEFAULT NULL,\n  `deleted_by` varchar(64) DEFAULT NULL,\n  `created_by` varchar(64) DEFAULT NULL,\n  `updated_by` varchar(64) DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_master_dom_tenant` (`tenant_id`, `delete_status`, `active_status`),\n  UNIQUE KEY `uq_domain_tenant` (`tenant_id`, `domain_key`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "master_locations": "CREATE TABLE IF NOT EXISTS `master_locations` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `location_code` varchar(48) NOT NULL,\n  `name` varchar(160) NOT NULL,\n  `branch_type` varchar(48) NOT NULL DEFAULT 'BRANCH',\n  `address_line1` varchar(255) DEFAULT NULL,\n  `address_line2` varchar(255) DEFAULT NULL,\n  `city` varchar(100) DEFAULT NULL,\n  `state` varchar(100) DEFAULT NULL,\n  `pincode` varchar(20) DEFAULT NULL,\n  `country` varchar(64) DEFAULT 'India',\n  `phone_e164` varchar(32) DEFAULT NULL,\n  `email` varchar(160) DEFAULT NULL,\n  `google_maps_url` text NULL,\n  `latitude` double DEFAULT NULL,\n  `longitude` double DEFAULT NULL,\n  `sort_order` int NOT NULL DEFAULT '0',\n  `is_active` tinyint(1) NOT NULL DEFAULT '1',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `deleted_at` datetime DEFAULT NULL,\n  `deleted_by` varchar(64) DEFAULT NULL,\n  `created_by` varchar(64) DEFAULT NULL,\n  `updated_by` varchar(64) DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_master_loc_tenant` (`tenant_id`, `delete_status`, `active_status`),\n  KEY `idx_master_loc_code` (`tenant_id`, `location_code`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "master_categories": "CREATE TABLE IF NOT EXISTS `master_categories` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `category_code` varchar(48) NOT NULL,\n  `name` varchar(160) NOT NULL,\n  `domain_key` varchar(48) NOT NULL DEFAULT 'GENERAL',\n  `parent_id` bigint DEFAULT NULL,\n  `description` text NULL,\n  `icon` varchar(64) DEFAULT NULL,\n  `image_url` text NULL,\n  `sort_order` int NOT NULL DEFAULT '0',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `deleted_at` datetime DEFAULT NULL,\n  `deleted_by` varchar(64) DEFAULT NULL,\n  `created_by` varchar(64) DEFAULT NULL,\n  `updated_by` varchar(64) DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_master_cat_tenant` (`tenant_id`, `domain_key`, `delete_status`, `active_status`),\n  KEY `idx_master_cat_code` (`tenant_id`, `category_code`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "master_units": "CREATE TABLE IF NOT EXISTS `master_units` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `unit_code` varchar(32) NOT NULL,\n  `name` varchar(64) NOT NULL,\n  `unit_symbol` varchar(16) NOT NULL,\n  `is_fractional` tinyint(1) NOT NULL DEFAULT '0',\n  `sort_order` int NOT NULL DEFAULT '0',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `deleted_at` datetime DEFAULT NULL,\n  `deleted_by` varchar(64) DEFAULT NULL,\n  `created_by` varchar(64) DEFAULT NULL,\n  `updated_by` varchar(64) DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_master_unit_tenant` (`tenant_id`, `delete_status`, `active_status`),\n  KEY `idx_master_unit_code` (`tenant_id`, `unit_code`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "master_tax_slabs": "CREATE TABLE IF NOT EXISTS `master_tax_slabs` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `slab_code` varchar(32) NOT NULL,\n  `title` varchar(64) NOT NULL,\n  `tax_rate` double NOT NULL DEFAULT '0',\n  `cgst_rate` double NOT NULL DEFAULT '0',\n  `sgst_rate` double NOT NULL DEFAULT '0',\n  `igst_rate` double NOT NULL DEFAULT '0',\n  `cess_rate` double NOT NULL DEFAULT '0',\n  `hsn_sac_default` varchar(32) DEFAULT NULL,\n  `is_default` tinyint(1) NOT NULL DEFAULT '0',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `deleted_at` datetime DEFAULT NULL,\n  `deleted_by` varchar(64) DEFAULT NULL,\n  `created_by` varchar(64) DEFAULT NULL,\n  `updated_by` varchar(64) DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_master_tax_tenant` (`tenant_id`, `delete_status`, `active_status`),\n  KEY `idx_master_tax_code` (`tenant_id`, `slab_code`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "master_attributes": "CREATE TABLE IF NOT EXISTS `master_attributes` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `attribute_code` varchar(48) NOT NULL,\n  `name` varchar(128) NOT NULL,\n  `attribute_type` varchar(32) NOT NULL DEFAULT 'SELECT',\n  `options_json` json DEFAULT NULL,\n  `domain_key` varchar(48) NOT NULL DEFAULT 'GENERAL',\n  `sort_order` int NOT NULL DEFAULT '0',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `deleted_at` datetime DEFAULT NULL,\n  `deleted_by` varchar(64) DEFAULT NULL,\n  `created_by` varchar(64) DEFAULT NULL,\n  `updated_by` varchar(64) DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_master_attr_tenant` (`tenant_id`, `delete_status`, `active_status`),\n  KEY `idx_master_attr_code` (`tenant_id`, `attribute_code`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "master_resources": "CREATE TABLE IF NOT EXISTS `master_resources` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `location_id` bigint DEFAULT NULL,\n  `resource_code` varchar(48) NOT NULL,\n  `name` varchar(160) NOT NULL,\n  `resource_type` varchar(48) NOT NULL DEFAULT 'STAFF',\n  `capacity` int NOT NULL DEFAULT '1',\n  `specialization` varchar(160) DEFAULT NULL,\n  `contact_phone` varchar(32) DEFAULT NULL,\n  `slot_duration_minutes` int NOT NULL DEFAULT '30',\n  `working_hours_json` json DEFAULT NULL,\n  `sort_order` int NOT NULL DEFAULT '0',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `deleted_at` datetime DEFAULT NULL,\n  `deleted_by` varchar(64) DEFAULT NULL,\n  `created_by` varchar(64) DEFAULT NULL,\n  `updated_by` varchar(64) DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_master_res_tenant` (`tenant_id`, `resource_type`, `delete_status`, `active_status`),\n  KEY `idx_master_res_code` (`tenant_id`, `resource_code`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "master_payment_modes": "CREATE TABLE IF NOT EXISTS `master_payment_modes` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `mode_code` varchar(32) NOT NULL,\n  `name` varchar(100) NOT NULL,\n  `description` varchar(255) DEFAULT NULL,\n  `icon` varchar(64) DEFAULT NULL,\n  `is_online` tinyint(1) NOT NULL DEFAULT '1',\n  `instructions_text` text NULL,\n  `sort_order` int NOT NULL DEFAULT '0',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `deleted_at` datetime DEFAULT NULL,\n  `deleted_by` varchar(64) DEFAULT NULL,\n  `created_by` varchar(64) DEFAULT NULL,\n  `updated_by` varchar(64) DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_master_pm_tenant` (`tenant_id`, `delete_status`, `active_status`),\n  KEY `idx_master_pm_code` (`tenant_id`, `mode_code`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "master_status_tags": "CREATE TABLE IF NOT EXISTS `master_status_tags` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `tag_code` varchar(48) NOT NULL,\n  `tag_name` varchar(100) NOT NULL,\n  `scope` varchar(48) NOT NULL DEFAULT 'CRM',\n  `color_hex` varchar(16) NOT NULL DEFAULT '#6366F1',\n  `sort_order` int NOT NULL DEFAULT '0',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `deleted_at` datetime DEFAULT NULL,\n  `deleted_by` varchar(64) DEFAULT NULL,\n  `created_by` varchar(64) DEFAULT NULL,\n  `updated_by` varchar(64) DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_master_st_tenant` (`tenant_id`, `scope`, `delete_status`, `active_status`),\n  KEY `idx_master_st_code` (`tenant_id`, `tag_code`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "universal_transactions": "CREATE TABLE IF NOT EXISTS `universal_transactions` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `reference_code` varchar(40) NOT NULL,\n  `transaction_type` varchar(24) NOT NULL,\n  `source_channel` varchar(24) NOT NULL,\n  `master_location_id` bigint DEFAULT NULL,\n  `master_payment_mode_id` bigint DEFAULT NULL,\n  `master_status_tag_code` varchar(48) DEFAULT 'NEW',\n  `customer_phone` varchar(32) NOT NULL,\n  `customer_name` varchar(150) DEFAULT NULL,\n  `customer_email` varchar(150) DEFAULT NULL,\n  `crm_record_id` bigint DEFAULT NULL,\n  `flow_session_id` bigint DEFAULT NULL,\n  `inapp_session_id` bigint DEFAULT NULL,\n  `hold_id` varchar(64) DEFAULT NULL,\n  `service_date` date DEFAULT NULL,\n  `service_end_date` date DEFAULT NULL,\n  `service_slot_time` time DEFAULT NULL,\n  `subtotal_amount` double NOT NULL DEFAULT '0',\n  `addons_amount` double NOT NULL DEFAULT '0',\n  `discount_amount` double NOT NULL DEFAULT '0',\n  `tax_amount` double NOT NULL DEFAULT '0',\n  `grand_total` double NOT NULL DEFAULT '0',\n  `deposit_due` double NOT NULL DEFAULT '0',\n  `amount_paid` double NOT NULL DEFAULT '0',\n  `balance_due` double NOT NULL DEFAULT '0',\n  `currency` varchar(8) DEFAULT 'INR',\n  `payment_status` varchar(24) DEFAULT 'UNPAID',\n  `payment_gateway_ref` varchar(128) DEFAULT NULL,\n  `payment_link_url` varchar(512) DEFAULT NULL,\n  `payment_expires_at` datetime DEFAULT NULL,\n  `fulfillment_status` varchar(24) DEFAULT 'PENDING',\n  `notes` text DEFAULT NULL,\n  `metadata_json` json DEFAULT NULL,\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `deleted_at` datetime DEFAULT NULL,\n  `deleted_by` varchar(64) DEFAULT NULL,\n  `created_by` varchar(64) DEFAULT NULL,\n  `updated_by` varchar(64) DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `idx_utxn_ref_unique` (`reference_code`),\n  KEY `idx_utxn_tenant_status` (`tenant_id`, `delete_status`, `fulfillment_status`, `payment_status`, `created_at`),\n  KEY `idx_utxn_phone` (`tenant_id`, `customer_phone`, `created_at`),\n  KEY `idx_utxn_service_date` (`tenant_id`, `service_date`, `fulfillment_status`),\n  KEY `idx_utxn_ref` (`tenant_id`, `reference_code`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "universal_transaction_items": "CREATE TABLE IF NOT EXISTS `universal_transaction_items` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `transaction_id` bigint NOT NULL,\n  `catalog_item_id` bigint DEFAULT NULL,\n  `master_resource_id` bigint DEFAULT NULL,\n  `item_title` varchar(200) NOT NULL,\n  `variant_label` varchar(120) DEFAULT NULL,\n  `inventory_mode` varchar(24) DEFAULT NULL,\n  `quantity` int NOT NULL DEFAULT '1',\n  `duration_units` int DEFAULT '1',\n  `unit_label` varchar(40) DEFAULT NULL,\n  `unit_price` double NOT NULL DEFAULT '0',\n  `addons_json` json DEFAULT NULL,\n  `tax_percent` double DEFAULT '0',\n  `tax_amount` double DEFAULT '0',\n  `line_total` double NOT NULL DEFAULT '0',\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_utxni_txn` (`transaction_id`),\n  KEY `idx_utxni_tenant_item` (`tenant_id`, `catalog_item_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "flow_node_daily_metrics": "CREATE TABLE IF NOT EXISTS `flow_node_daily_metrics` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` int NOT NULL DEFAULT '1',\n  `flow_id` bigint NOT NULL,\n  `node_id` varchar(80) NOT NULL,\n  `node_type` varchar(40) DEFAULT NULL,\n  `metric_date` date NOT NULL,\n  `entries_count` int NOT NULL DEFAULT '0',\n  `completions_count` int NOT NULL DEFAULT '0',\n  `dropoffs_count` int NOT NULL DEFAULT '0',\n  `handoffs_count` int NOT NULL DEFAULT '0',\n  `conversions_count` int NOT NULL DEFAULT '0',\n  `revenue_inr` double NOT NULL DEFAULT '0',\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uq_flow_node_day` (`tenant_id`, `flow_id`, `node_id`, `metric_date`),\n  KEY `idx_fndm_query` (`tenant_id`, `flow_id`, `metric_date`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "template_catalog": "CREATE TABLE IF NOT EXISTS `template_catalog` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `uuid` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `template_key` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `owner_tenant_id` bigint DEFAULT NULL,\n  `visibility` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PUBLIC',\n  `industry` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'GENERAL',\n  `category` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'GENERAL',\n  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `description` text COLLATE utf8mb4_unicode_ci,\n  `icon` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT 'Bot',\n  `badge` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `capabilities_json` json DEFAULT NULL,\n  `current_version` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '1.0.0',\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PUBLISHED',\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `active_status` tinyint NOT NULL DEFAULT '1',\n  `delete_status` tinyint NOT NULL DEFAULT '0',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `idx_template_catalog_uuid` (`uuid`),\n  UNIQUE KEY `idx_template_catalog_key` (`template_key`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "template_versions": "CREATE TABLE IF NOT EXISTS `template_versions` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `uuid` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `template_id` bigint NOT NULL,\n  `version_number` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '1.0.0',\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PUBLISHED',\n  `graph_json` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `config_schema_json` longtext COLLATE utf8mb4_unicode_ci,\n  `required_bindings_json` longtext COLLATE utf8mb4_unicode_ci,\n  `checksum` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `changelog` text COLLATE utf8mb4_unicode_ci,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `active_status` tinyint NOT NULL DEFAULT '1',\n  `delete_status` tinyint NOT NULL DEFAULT '0',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `idx_tmpl_ver_uuid` (`uuid`),\n  UNIQUE KEY `idx_tmpl_ver_unique` (`template_id`, `version_number`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "template_installations": "CREATE TABLE IF NOT EXISTS `template_installations` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `uuid` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `tenant_id` bigint NOT NULL,\n  `template_id` bigint NOT NULL,\n  `installed_version_id` bigint NOT NULL,\n  `installed_version_number` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `flow_id` bigint NOT NULL,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',\n  `config_values_json` longtext COLLATE utf8mb4_unicode_ci,\n  `custom_flow_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `installation_notes` text COLLATE utf8mb4_unicode_ci,\n  `installed_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `activated_at` datetime DEFAULT NULL,\n  `active_status` tinyint NOT NULL DEFAULT '1',\n  `delete_status` tinyint NOT NULL DEFAULT '0',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `idx_tmpl_inst_uuid` (`uuid`),\n  KEY `idx_tmpl_inst_tenant_tmpl` (`tenant_id`, `template_id`),\n  KEY `idx_tmpl_inst_flow` (`flow_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "conversation_handoff_states": "CREATE TABLE IF NOT EXISTS `conversation_handoff_states` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `phone_number_id` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',\n  `clean_phone` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `is_paused` tinyint(1) NOT NULL DEFAULT '1',\n  `paused_until` datetime DEFAULT NULL,\n  `paused_by` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `reason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_handoff_tenant_line_phone` (`tenant_id`, `phone_number_id`, `clean_phone`),\n  KEY `idx_handoff_until` (`tenant_id`, `clean_phone`, `paused_until`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "template_bindings": "CREATE TABLE IF NOT EXISTS `template_bindings` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `installation_id` bigint NOT NULL,\n  `tenant_id` bigint NOT NULL,\n  `logical_key` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `resource_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `target_resource_id` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `target_resource_name` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `active_status` tinyint NOT NULL DEFAULT '1',\n  `delete_status` tinyint NOT NULL DEFAULT '0',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_tmpl_bind_inst` (`installation_id`, `delete_status`),\n  KEY `idx_tmpl_bind_tenant` (`tenant_id`, `resource_type`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "experience_continuation_tokens": "CREATE TABLE IF NOT EXISTS `experience_continuation_tokens` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `experience_id` bigint NOT NULL,\n  `flow_session_id` bigint DEFAULT NULL,\n  `inapp_session_id` bigint DEFAULT NULL,\n  `token_hash` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `token_prefix` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `contact_phone` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `channel_source` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'WHATSAPP',\n  `scope` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CUSTOMER_SESSION',\n  `is_single_use` tinyint(1) NOT NULL DEFAULT '1',\n  `redeemed_at` datetime DEFAULT NULL,\n  `revoked_at` datetime DEFAULT NULL,\n  `expires_at` datetime NOT NULL,\n  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `idx_ect_token_hash` (`token_hash`),\n  KEY `idx_ect_exp_tenant` (`tenant_id`, `experience_id`, `expires_at`),\n  KEY `idx_ect_flow_session` (`flow_session_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "business_goal_outcomes": "CREATE TABLE IF NOT EXISTS `business_goal_outcomes` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `experience_id` bigint NOT NULL,\n  `session_id` bigint DEFAULT NULL,\n  `flow_session_id` bigint DEFAULT NULL,\n  `goal_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `event_name` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `idempotency_key` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `customer_phone` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `customer_name` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `customer_email` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `summary_json` json DEFAULT NULL,\n  `reference_code` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `monetary_value` double NOT NULL DEFAULT '0',\n  `currency` varchar(8) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'INR',\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'COMPLETED',\n  `achieved_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_bgo_idempotency` (`idempotency_key`),\n  KEY `idx_bgo_tenant_exp` (`tenant_id`, `experience_id`, `achieved_at`),\n  KEY `idx_bgo_event` (`tenant_id`, `event_name`, `achieved_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "tenant_email_settings": "CREATE TABLE IF NOT EXISTS `tenant_email_settings` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL,\n  `enabled` tinyint(1) NOT NULL DEFAULT '1',\n  `recipients_json` json DEFAULT NULL,\n  `notify_events_json` json DEFAULT NULL,\n  `from_name` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `reply_to` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `template_overrides_json` json DEFAULT NULL,\n  `updated_by` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_tes_tenant` (`tenant_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "email_notification_logs": "CREATE TABLE IF NOT EXISTS `email_notification_logs` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `experience_id` bigint DEFAULT NULL,\n  `goal_outcome_id` bigint DEFAULT NULL,\n  `event_name` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `idempotency_key` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `recipients_json` json NOT NULL,\n  `subject` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `payload_json` json DEFAULT NULL,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',\n  `attempts` int NOT NULL DEFAULT '0',\n  `max_attempts` int NOT NULL DEFAULT '5',\n  `last_error` text COLLATE utf8mb4_unicode_ci,\n  `provider_message_id` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `sent_at` datetime DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_enl_idempotency` (`idempotency_key`),\n  KEY `idx_enl_tenant_status` (`tenant_id`, `status`, `created_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "experience_versions": "CREATE TABLE IF NOT EXISTS `experience_versions` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `experience_id` bigint NOT NULL,\n  `version_number` int NOT NULL,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PUBLISHED',\n  `snapshot_json` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `validation_report_json` longtext COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `changelog` text COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `approved_by` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `approved_at` datetime DEFAULT NULL,\n  `published_by` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `published_at` datetime DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_exp_ver_num` (`experience_id`, `version_number`),\n  KEY `idx_exp_ver_tenant` (`tenant_id`, `experience_id`, `status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "studio_audit_logs": "CREATE TABLE IF NOT EXISTS `studio_audit_logs` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `experience_id` bigint DEFAULT NULL,\n  `version_id` bigint DEFAULT NULL,\n  `actor_id` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `actor_email` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `action` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `details_json` json DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_sal_tenant_exp` (`tenant_id`, `experience_id`, `created_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "tenant_commands": "CREATE TABLE IF NOT EXISTS `tenant_commands` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `keyword` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `aliases_json` json DEFAULT NULL,\n  `audience` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CUSTOMER',\n  `action_type` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `target_flow_id` bigint DEFAULT NULL,\n  `response_template` text COLLATE utf8mb4_unicode_ci,\n  `is_active` tinyint(1) NOT NULL DEFAULT '1',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uq_tenant_cmd_keyword` (`tenant_id`, `keyword`),\n  KEY `idx_tenant_cmd_lookup` (`tenant_id`, `audience`, `is_active`, `delete_status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "team_members": "CREATE TABLE IF NOT EXISTS `team_members` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `user_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `name` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `role` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'STAFF',\n  `phone` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `email` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `can_approve_rates` tinyint(1) NOT NULL DEFAULT '1',\n  `can_manage_inventory` tinyint(1) NOT NULL DEFAULT '1',\n  `is_active` tinyint(1) NOT NULL DEFAULT '1',\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uq_team_member_phone` (`tenant_id`, `phone`),\n  KEY `idx_team_members_user` (`tenant_id`, `user_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "flow_versions": "CREATE TABLE IF NOT EXISTS `flow_versions` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `flow_id` bigint NOT NULL,\n  `version_number` int NOT NULL,\n  `graph_json` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `changelog` text COLLATE utf8mb4_unicode_ci,\n  `published_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `published_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_fv_flow_version` (`flow_id`, `version_number`),\n  KEY `idx_fv_flow_pub` (`flow_id`, `published_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "workflow_executions": "CREATE TABLE IF NOT EXISTS `workflow_executions` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `flow_id` bigint NOT NULL,\n  `flow_version_id` bigint NOT NULL,\n  `trigger_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `external_key` varchar(191) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `status` enum('RUNNING','WAITING','COMPLETED','FAILED','CANCELLED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'RUNNING',\n  `current_node_id` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `wait_type` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `wait_until` datetime DEFAULT NULL,\n  `wait_token` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `context_json` longtext COLLATE utf8mb4_unicode_ci,\n  `error_message` text COLLATE utf8mb4_unicode_ci,\n  `started_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  `finished_at` datetime DEFAULT NULL,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_we_idempotency` (`tenant_id`, `trigger_type`, `external_key`),\n  KEY `idx_we_wait` (`status`, `wait_until`),\n  KEY `idx_we_token` (`wait_token`),\n  KEY `idx_we_tenant_flow` (`tenant_id`, `flow_id`, `started_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "workflow_node_runs": "CREATE TABLE IF NOT EXISTS `workflow_node_runs` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `execution_id` bigint NOT NULL,\n  `node_id` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `node_type` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `status` enum('RUNNING','SUCCESS','WAITING','FAILED','SKIPPED') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'RUNNING',\n  `input_json` longtext COLLATE utf8mb4_unicode_ci,\n  `output_json` longtext COLLATE utf8mb4_unicode_ci,\n  `output_port` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `duration_ms` int NOT NULL DEFAULT '0',\n  `attempt` int NOT NULL DEFAULT '1',\n  `error_message` text COLLATE utf8mb4_unicode_ci,\n  `executed_at` datetime DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_wnr_exec` (`execution_id`, `id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "business_type_capabilities": "CREATE TABLE IF NOT EXISTS `business_type_capabilities` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `domain_code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `display_name` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `terminology_json` json NOT NULL,\n  `modules_json` json NOT NULL,\n  `default_statuses_json` json NOT NULL,\n  `is_active` tinyint(1) NOT NULL DEFAULT '1',\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_btc_domain_code` (`domain_code`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "tenant_module_entitlements": "CREATE TABLE IF NOT EXISTS `tenant_module_entitlements` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `module_code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `is_enabled` tinyint(1) NOT NULL DEFAULT '1',\n  `quota_limit` int DEFAULT NULL,\n  `source_plan` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT 'STARTER',\n  `config_json` json DEFAULT NULL,\n  `updated_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_tme_tenant_mod` (`tenant_id`, `module_code`),\n  KEY `idx_tme_tenant` (`tenant_id`, `is_enabled`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_stores": "CREATE TABLE IF NOT EXISTS `ecom_stores` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `entity_id` bigint NOT NULL,\n  `store_slug` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `store_name` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `legal_name` varchar(200) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `gstin` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `state_code` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT 'MH',\n  `state_name` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT 'Maharashtra',\n  `country_code` varchar(8) COLLATE utf8mb4_unicode_ci DEFAULT 'IN',\n  `currency` varchar(8) COLLATE utf8mb4_unicode_ci DEFAULT 'INR',\n  `tax_inclusive_default` tinyint(1) NOT NULL DEFAULT '0',\n  `allow_cod` tinyint(1) NOT NULL DEFAULT '1',\n  `cod_fee` double NOT NULL DEFAULT '0',\n  `cod_max_amount` double DEFAULT NULL,\n  `allow_store_pickup` tinyint(1) NOT NULL DEFAULT '1',\n  `flat_shipping_fee` double NOT NULL DEFAULT '0',\n  `free_shipping_threshold` double DEFAULT NULL,\n  `return_window_days` int NOT NULL DEFAULT '7',\n  `invoice_prefix` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'INV',\n  `next_invoice_seq` bigint NOT NULL DEFAULT '1',\n  `stock_deduction_stage` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CONFIRMED',\n  `costing_method` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MOVING_AVG',\n  `allow_backorder_default` tinyint(1) NOT NULL DEFAULT '0',\n  `low_stock_threshold_default` int NOT NULL DEFAULT '5',\n  `support_phone` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `support_email` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `logo_url` varchar(512) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `banner_url` varchar(512) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `brand_color` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '#0F766E',\n  `address_json` json DEFAULT NULL,\n  `store_policies_json` json DEFAULT NULL,\n  `delivery_zones_json` json DEFAULT NULL,\n  `storefront_theme_json` json DEFAULT NULL,\n  `is_active` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_store_slug` (`store_slug`),\n  UNIQUE KEY `uniq_ecom_store_entity` (`entity_id`),\n  KEY `idx_ecom_stores_tenant` (`tenant_id`, `delete_status`, `is_active`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_attribute_definitions": "CREATE TABLE IF NOT EXISTS `ecom_attribute_definitions` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `name` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `input_type` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'SELECT',\n  `options_json` json DEFAULT NULL,\n  `is_filterable` tinyint(1) NOT NULL DEFAULT '1',\n  `sort_order` int NOT NULL DEFAULT '0',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_attr_code` (`store_id`, `code`),\n  KEY `idx_ecom_attr_tenant` (`tenant_id`, `store_id`, `delete_status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_product_variants": "CREATE TABLE IF NOT EXISTS `ecom_product_variants` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `catalog_item_id` bigint NOT NULL,\n  `sku` varchar(96) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `barcode` varchar(96) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `title` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `option_values_json` json DEFAULT NULL,\n  `selling_price` double NOT NULL DEFAULT '0',\n  `compare_at_price` double DEFAULT NULL,\n  `cost_price` double NOT NULL DEFAULT '0',\n  `wholesale_tiers_json` json DEFAULT NULL,\n  `weight_grams` double DEFAULT '0',\n  `dimensions_json` json DEFAULT NULL,\n  `track_inventory` tinyint(1) NOT NULL DEFAULT '1',\n  `allow_backorder` tinyint(1) NOT NULL DEFAULT '0',\n  `low_stock_threshold` int NOT NULL DEFAULT '5',\n  `image_media_id` bigint DEFAULT NULL,\n  `image_url` varchar(512) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `is_default` tinyint(1) NOT NULL DEFAULT '0',\n  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_variant_sku` (`tenant_id`, `store_id`, `sku`),\n  KEY `idx_ecom_var_item` (`tenant_id`, `catalog_item_id`, `delete_status`, `status`),\n  KEY `idx_ecom_var_barcode` (`tenant_id`, `barcode`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_warehouses": "CREATE TABLE IF NOT EXISTS `ecom_warehouses` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `master_location_id` bigint DEFAULT NULL,\n  `code` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `name` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `state_code` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT 'MH',\n  `address_json` json DEFAULT NULL,\n  `is_default` tinyint(1) NOT NULL DEFAULT '0',\n  `priority_order` int NOT NULL DEFAULT '1',\n  `is_active` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_wh_code` (`store_id`, `code`),\n  KEY `idx_ecom_wh_tenant` (`tenant_id`, `store_id`, `delete_status`, `is_active`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_stock_locations": "CREATE TABLE IF NOT EXISTS `ecom_stock_locations` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `warehouse_id` bigint NOT NULL,\n  `bin_code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `label` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `is_active` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_bin` (`warehouse_id`, `bin_code`),\n  KEY `idx_ecom_bin_tenant` (`tenant_id`, `warehouse_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_inventory_balances": "CREATE TABLE IF NOT EXISTS `ecom_inventory_balances` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `warehouse_id` bigint NOT NULL,\n  `stock_location_id` bigint NOT NULL DEFAULT '0',\n  `catalog_item_id` bigint NOT NULL,\n  `variant_id` bigint NOT NULL,\n  `on_hand_qty` int NOT NULL DEFAULT '0',\n  `reserved_qty` int NOT NULL DEFAULT '0',\n  `available_qty` int NOT NULL DEFAULT '0',\n  `incoming_qty` int NOT NULL DEFAULT '0',\n  `damaged_qty` int NOT NULL DEFAULT '0',\n  `reorder_point` int NOT NULL DEFAULT '5',\n  `moving_avg_cost` double NOT NULL DEFAULT '0',\n  `total_valuation` double NOT NULL DEFAULT '0',\n  `last_counted_at` datetime DEFAULT NULL,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_inv_bal` (`tenant_id`, `variant_id`, `warehouse_id`, `stock_location_id`),\n  KEY `idx_ecom_inv_store_var` (`tenant_id`, `store_id`, `variant_id`),\n  KEY `idx_ecom_inv_low_stock` (`tenant_id`, `store_id`, `available_qty`, `reorder_point`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_inventory_movements": "CREATE TABLE IF NOT EXISTS `ecom_inventory_movements` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `warehouse_id` bigint NOT NULL,\n  `stock_location_id` bigint DEFAULT '0',\n  `catalog_item_id` bigint NOT NULL,\n  `variant_id` bigint NOT NULL,\n  `movement_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `quantity_delta` int NOT NULL,\n  `unit_cost` double NOT NULL DEFAULT '0',\n  `total_cost` double NOT NULL DEFAULT '0',\n  `before_on_hand` int NOT NULL DEFAULT '0',\n  `after_on_hand` int NOT NULL DEFAULT '0',\n  `before_reserved` int NOT NULL DEFAULT '0',\n  `after_reserved` int NOT NULL DEFAULT '0',\n  `reference_type` varchar(48) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `reference_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `reason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `idempotency_key` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `actor_user_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_mov_idemp` (`tenant_id`, `idempotency_key`),\n  KEY `idx_ecom_mov_var` (`tenant_id`, `variant_id`, `created_at`),\n  KEY `idx_ecom_mov_ref` (`tenant_id`, `reference_type`, `reference_id`),\n  KEY `idx_ecom_mov_store` (`tenant_id`, `store_id`, `created_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_suppliers": "CREATE TABLE IF NOT EXISTS `ecom_suppliers` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `supplier_code` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `name` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `contact_name` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `phone` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `email` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `gstin` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `state_code` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT 'MH',\n  `payment_terms_days` int NOT NULL DEFAULT '30',\n  `address_json` json DEFAULT NULL,\n  `bank_details_encrypted` text COLLATE utf8mb4_unicode_ci,\n  `opening_balance` double NOT NULL DEFAULT '0',\n  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_sup_code` (`store_id`, `supplier_code`),\n  KEY `idx_ecom_sup_tenant` (`tenant_id`, `store_id`, `delete_status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_purchase_orders": "CREATE TABLE IF NOT EXISTS `ecom_purchase_orders` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `supplier_id` bigint NOT NULL,\n  `warehouse_id` bigint NOT NULL,\n  `po_number` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',\n  `order_date` date DEFAULT NULL,\n  `expected_date` date DEFAULT NULL,\n  `subtotal` double NOT NULL DEFAULT '0',\n  `tax_total` double NOT NULL DEFAULT '0',\n  `freight_cost` double NOT NULL DEFAULT '0',\n  `other_cost` double NOT NULL DEFAULT '0',\n  `grand_total` double NOT NULL DEFAULT '0',\n  `notes` text COLLATE utf8mb4_unicode_ci,\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_po_num` (`tenant_id`, `po_number`),\n  KEY `idx_ecom_po_store` (`tenant_id`, `store_id`, `status`, `created_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_purchase_order_items": "CREATE TABLE IF NOT EXISTS `ecom_purchase_order_items` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `purchase_order_id` bigint NOT NULL,\n  `catalog_item_id` bigint NOT NULL,\n  `variant_id` bigint NOT NULL,\n  `sku` varchar(96) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `title` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `ordered_qty` int NOT NULL DEFAULT '1',\n  `received_qty` int NOT NULL DEFAULT '0',\n  `unit_cost` double NOT NULL DEFAULT '0',\n  `tax_rate` double NOT NULL DEFAULT '0',\n  `tax_amount` double NOT NULL DEFAULT '0',\n  `line_total` double NOT NULL DEFAULT '0',\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_ecom_poi_po` (`purchase_order_id`),\n  KEY `idx_ecom_poi_var` (`tenant_id`, `variant_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_goods_receipts": "CREATE TABLE IF NOT EXISTS `ecom_goods_receipts` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `supplier_id` bigint NOT NULL,\n  `purchase_order_id` bigint DEFAULT NULL,\n  `warehouse_id` bigint NOT NULL,\n  `grn_number` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `received_date` date NOT NULL,\n  `freight_allocated` double NOT NULL DEFAULT '0',\n  `other_charges_allocated` double NOT NULL DEFAULT '0',\n  `total_value` double NOT NULL DEFAULT '0',\n  `notes` text COLLATE utf8mb4_unicode_ci,\n  `received_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_grn_num` (`tenant_id`, `grn_number`),\n  KEY `idx_ecom_grn_po` (`purchase_order_id`),\n  KEY `idx_ecom_grn_store` (`tenant_id`, `store_id`, `created_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_goods_receipt_items": "CREATE TABLE IF NOT EXISTS `ecom_goods_receipt_items` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `goods_receipt_id` bigint NOT NULL,\n  `purchase_order_item_id` bigint DEFAULT NULL,\n  `catalog_item_id` bigint NOT NULL,\n  `variant_id` bigint NOT NULL,\n  `received_qty` int NOT NULL,\n  `rejected_qty` int NOT NULL DEFAULT '0',\n  `unit_cost` double NOT NULL DEFAULT '0',\n  `landed_unit_cost` double NOT NULL DEFAULT '0',\n  `total_cost` double NOT NULL DEFAULT '0',\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_ecom_grni_grn` (`goods_receipt_id`),\n  KEY `idx_ecom_grni_var` (`tenant_id`, `variant_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_purchase_invoices": "CREATE TABLE IF NOT EXISTS `ecom_purchase_invoices` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `supplier_id` bigint NOT NULL,\n  `purchase_order_id` bigint DEFAULT NULL,\n  `goods_receipt_id` bigint DEFAULT NULL,\n  `vendor_invoice_number` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `invoice_date` date NOT NULL,\n  `due_date` date DEFAULT NULL,\n  `subtotal` double NOT NULL DEFAULT '0',\n  `cgst_amount` double NOT NULL DEFAULT '0',\n  `sgst_amount` double NOT NULL DEFAULT '0',\n  `igst_amount` double NOT NULL DEFAULT '0',\n  `tax_total` double NOT NULL DEFAULT '0',\n  `grand_total` double NOT NULL DEFAULT '0',\n  `amount_paid` double NOT NULL DEFAULT '0',\n  `payment_status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'UNPAID',\n  `notes` text COLLATE utf8mb4_unicode_ci,\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_ecom_pinv_store` (`tenant_id`, `store_id`, `supplier_id`, `payment_status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_supplier_payments": "CREATE TABLE IF NOT EXISTS `ecom_supplier_payments` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `supplier_id` bigint NOT NULL,\n  `purchase_invoice_id` bigint DEFAULT NULL,\n  `payment_number` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `amount` double NOT NULL,\n  `payment_mode` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'BANK_TRANSFER',\n  `reference_no` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `paid_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `notes` text COLLATE utf8mb4_unicode_ci,\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_ecom_spay_store` (`tenant_id`, `store_id`, `supplier_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_purchase_returns": "CREATE TABLE IF NOT EXISTS `ecom_purchase_returns` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `supplier_id` bigint NOT NULL,\n  `purchase_order_id` bigint DEFAULT NULL,\n  `warehouse_id` bigint NOT NULL,\n  `debit_note_number` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `variant_id` bigint NOT NULL,\n  `quantity` int NOT NULL,\n  `unit_cost` double NOT NULL DEFAULT '0',\n  `total_amount` double NOT NULL DEFAULT '0',\n  `reason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_ecom_pret_store` (`tenant_id`, `store_id`, `supplier_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_carts": "CREATE TABLE IF NOT EXISTS `ecom_carts` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `cart_token` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `session_token` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `contact_id` bigint DEFAULT NULL,\n  `customer_phone` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `customer_name` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `customer_email` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `coupon_code` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `delivery_type` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'SHIPPING',\n  `shipping_address_json` json DEFAULT NULL,\n  `attribution_json` json DEFAULT NULL,\n  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',\n  `abandoned_nudge_sent` tinyint(1) NOT NULL DEFAULT '0',\n  `last_activity_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `expires_at` datetime DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_cart_token` (`cart_token`),\n  KEY `idx_ecom_cart_session` (`tenant_id`, `store_id`, `session_token`, `status`),\n  KEY `idx_ecom_cart_abandoned` (`status`, `abandoned_nudge_sent`, `last_activity_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_cart_items": "CREATE TABLE IF NOT EXISTS `ecom_cart_items` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `cart_id` bigint NOT NULL,\n  `catalog_item_id` bigint NOT NULL,\n  `variant_id` bigint NOT NULL,\n  `quantity` int NOT NULL DEFAULT '1',\n  `unit_price_snapshot` double NOT NULL DEFAULT '0',\n  `addons_json` json DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_cart_item_var` (`cart_id`, `variant_id`),\n  KEY `idx_ecom_ci_cart` (`cart_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_promotions": "CREATE TABLE IF NOT EXISTS `ecom_promotions` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `code` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `title` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `promo_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'COUPON',\n  `discount_type` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PERCENTAGE',\n  `discount_value` double NOT NULL DEFAULT '0',\n  `min_cart_amount` double NOT NULL DEFAULT '0',\n  `max_discount_cap` double DEFAULT NULL,\n  `usage_limit_total` int DEFAULT NULL,\n  `usage_limit_per_customer` int DEFAULT NULL,\n  `used_count` int NOT NULL DEFAULT '0',\n  `applicable_category_ids_json` json DEFAULT NULL,\n  `applicable_item_ids_json` json DEFAULT NULL,\n  `starts_at` datetime DEFAULT NULL,\n  `ends_at` datetime DEFAULT NULL,\n  `is_active` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_ecom_promo_lookup` (`tenant_id`, `store_id`, `code`, `is_active`, `delete_status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_coupon_redemptions": "CREATE TABLE IF NOT EXISTS `ecom_coupon_redemptions` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `promotion_id` bigint NOT NULL,\n  `transaction_id` bigint NOT NULL,\n  `customer_phone` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `discount_applied` double NOT NULL DEFAULT '0',\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_ecom_credeem_promo` (`promotion_id`, `customer_phone`),\n  KEY `idx_ecom_credeem_txn` (`transaction_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_payment_attempts": "CREATE TABLE IF NOT EXISTS `ecom_payment_attempts` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `transaction_id` bigint NOT NULL,\n  `gateway` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'RAZORPAY',\n  `payment_method` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `gateway_order_id` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `gateway_payment_id` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `amount` double NOT NULL,\n  `currency` varchar(8) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'INR',\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'INITIATED',\n  `signature_verified` tinyint(1) NOT NULL DEFAULT '0',\n  `payment_link_url` varchar(512) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `upi_intent_uri` text COLLATE utf8mb4_unicode_ci,\n  `idempotency_key` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `raw_payload_json` json DEFAULT NULL,\n  `paid_at` datetime DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_pay_idemp` (`tenant_id`, `idempotency_key`),\n  KEY `idx_ecom_pay_txn` (`tenant_id`, `transaction_id`, `status`),\n  KEY `idx_ecom_pay_gw` (`gateway_order_id`, `gateway_payment_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_shipments": "CREATE TABLE IF NOT EXISTS `ecom_shipments` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `transaction_id` bigint NOT NULL,\n  `warehouse_id` bigint NOT NULL,\n  `shipment_number` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PACKED',\n  `courier_name` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `awb_number` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `tracking_url` varchar(512) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `shipping_cost` double NOT NULL DEFAULT '0',\n  `weight_grams` double DEFAULT '0',\n  `notes` text COLLATE utf8mb4_unicode_ci,\n  `packed_at` datetime DEFAULT NULL,\n  `shipped_at` datetime DEFAULT NULL,\n  `delivered_at` datetime DEFAULT NULL,\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_ship_num` (`tenant_id`, `shipment_number`),\n  KEY `idx_ecom_ship_txn` (`tenant_id`, `transaction_id`, `status`),\n  KEY `idx_ecom_ship_awb` (`awb_number`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_shipment_items": "CREATE TABLE IF NOT EXISTS `ecom_shipment_items` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `shipment_id` bigint NOT NULL,\n  `transaction_item_id` bigint NOT NULL,\n  `variant_id` bigint NOT NULL,\n  `quantity` int NOT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_ecom_si_ship` (`shipment_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_returns": "CREATE TABLE IF NOT EXISTS `ecom_returns` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `transaction_id` bigint NOT NULL,\n  `return_number` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `customer_phone` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `reason` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `customer_notes` text COLLATE utf8mb4_unicode_ci,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'REQUESTED',\n  `refund_amount` double NOT NULL DEFAULT '0',\n  `restocking_fee` double NOT NULL DEFAULT '0',\n  `inspected_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `inspected_at` datetime DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_ret_num` (`tenant_id`, `return_number`),\n  KEY `idx_ecom_ret_txn` (`tenant_id`, `transaction_id`, `status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_return_items": "CREATE TABLE IF NOT EXISTS `ecom_return_items` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `return_id` bigint NOT NULL,\n  `transaction_item_id` bigint NOT NULL,\n  `variant_id` bigint NOT NULL,\n  `quantity` int NOT NULL,\n  `disposition` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PENDING',\n  `refund_line_amount` double NOT NULL DEFAULT '0',\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_ecom_ri_ret` (`return_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_refunds": "CREATE TABLE IF NOT EXISTS `ecom_refunds` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `transaction_id` bigint NOT NULL,\n  `return_id` bigint DEFAULT NULL,\n  `refund_number` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `amount` double NOT NULL,\n  `refund_mode` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ORIGINAL_SOURCE',\n  `gateway_refund_id` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'PROCESSED',\n  `reason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `processed_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `processed_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_ref_num` (`tenant_id`, `refund_number`),\n  KEY `idx_ecom_ref_txn` (`tenant_id`, `transaction_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_sales_invoices": "CREATE TABLE IF NOT EXISTS `ecom_sales_invoices` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `transaction_id` bigint NOT NULL,\n  `invoice_number` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `invoice_date` date NOT NULL,\n  `seller_gstin` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `seller_state_code` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `buyer_name` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `buyer_gstin` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `buyer_state_code` varchar(16) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `taxable_amount` double NOT NULL DEFAULT '0',\n  `cgst_amount` double NOT NULL DEFAULT '0',\n  `sgst_amount` double NOT NULL DEFAULT '0',\n  `igst_amount` double NOT NULL DEFAULT '0',\n  `shipping_amount` double NOT NULL DEFAULT '0',\n  `discount_amount` double NOT NULL DEFAULT '0',\n  `grand_total` double NOT NULL DEFAULT '0',\n  `snapshot_json` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ISSUED',\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_inv_num` (`tenant_id`, `store_id`, `invoice_number`),\n  UNIQUE KEY `uniq_ecom_inv_txn` (`transaction_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_credit_notes": "CREATE TABLE IF NOT EXISTS `ecom_credit_notes` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `sales_invoice_id` bigint DEFAULT NULL,\n  `transaction_id` bigint NOT NULL,\n  `return_id` bigint DEFAULT NULL,\n  `credit_note_number` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `credit_date` date NOT NULL,\n  `taxable_amount` double NOT NULL DEFAULT '0',\n  `cgst_amount` double NOT NULL DEFAULT '0',\n  `sgst_amount` double NOT NULL DEFAULT '0',\n  `igst_amount` double NOT NULL DEFAULT '0',\n  `total_amount` double NOT NULL DEFAULT '0',\n  `reason` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `snapshot_json` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_ecom_cn_num` (`tenant_id`, `store_id`, `credit_note_number`),\n  KEY `idx_ecom_cn_txn` (`tenant_id`, `transaction_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_expenses": "CREATE TABLE IF NOT EXISTS `ecom_expenses` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `category` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `title` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `vendor_name` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `amount` double NOT NULL,\n  `gst_input_amount` double NOT NULL DEFAULT '0',\n  `expense_date` date NOT NULL,\n  `payment_mode` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT 'BANK_TRANSFER',\n  `reference_no` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `notes` text COLLATE utf8mb4_unicode_ci,\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_ecom_exp_store` (`tenant_id`, `store_id`, `expense_date`, `delete_status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "ecom_store_events": "CREATE TABLE IF NOT EXISTS `ecom_store_events` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `store_id` bigint NOT NULL,\n  `event_type` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `session_token` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `catalog_item_id` bigint DEFAULT NULL,\n  `variant_id` bigint DEFAULT NULL,\n  `transaction_id` bigint DEFAULT NULL,\n  `chat_link_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `utm_source` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `utm_campaign` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `wa_agent_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `monetary_value` double NOT NULL DEFAULT '0',\n  `metadata_json` json DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_ecom_evt_store` (`tenant_id`, `store_id`, `event_type`, `created_at`),\n  KEY `idx_ecom_evt_link` (`tenant_id`, `chat_link_id`, `event_type`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "consent_events": "CREATE TABLE IF NOT EXISTS `consent_events` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `contact_id` bigint DEFAULT NULL,\n  `phone_e164` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `channel` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'WHATSAPP',\n  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'OPTED_IN',\n  `source` varchar(96) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'FORM_SUBMIT',\n  `ip_or_wamid` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `notes` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_consent_evt_tenant_phone` (`tenant_id`, `phone_e164`, `channel`, `created_at`),\n  KEY `idx_consent_evt_contact` (`tenant_id`, `contact_id`, `created_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "forms": "CREATE TABLE IF NOT EXISTS `forms` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `name` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `slug` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `description` text COLLATE utf8mb4_unicode_ci,\n  `domain_type` varchar(48) COLLATE utf8mb4_unicode_ci DEFAULT 'GENERAL',\n  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',\n  `fields_json` json DEFAULT NULL,\n  `settings_json` json DEFAULT NULL,\n  `theme_json` json DEFAULT NULL,\n  `default_pipeline_id` bigint DEFAULT NULL,\n  `default_owner_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `submission_count` int NOT NULL DEFAULT '0',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `updated_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `active_status` tinyint(1) NOT NULL DEFAULT '1',\n  `delete_status` tinyint(1) NOT NULL DEFAULT '0',\n  `deleted_at` datetime DEFAULT NULL,\n  `deleted_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uq_forms_tenant_slug` (`tenant_id`, `slug`),\n  KEY `idx_forms_tenant_status` (`tenant_id`, `status`, `delete_status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "form_submissions": "CREATE TABLE IF NOT EXISTS `form_submissions` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `form_id` bigint NOT NULL,\n  `contact_id` bigint DEFAULT NULL,\n  `enquiry_id` bigint DEFAULT NULL,\n  `answers_json` json DEFAULT NULL,\n  `utm_source` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `utm_medium` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `utm_campaign` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `utm_content` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `cta_id` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `referrer_url` varchar(512) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `ip_address` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `user_agent` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `consent_recorded` tinyint(1) NOT NULL DEFAULT '0',\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_form_sub_tenant_form` (`tenant_id`, `form_id`, `created_at`),\n  KEY `idx_form_sub_contact` (`tenant_id`, `contact_id`, `created_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "enquiry_notes": "CREATE TABLE IF NOT EXISTS `enquiry_notes` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `enquiry_id` bigint NOT NULL,\n  `author_user_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `author_name` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `note_text` text COLLATE utf8mb4_unicode_ci NOT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_enq_notes_lookup` (`tenant_id`, `enquiry_id`, `created_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "crm_tasks": "CREATE TABLE IF NOT EXISTS `crm_tasks` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `description` text COLLATE utf8mb4_unicode_ci,\n  `contact_id` bigint DEFAULT NULL,\n  `enquiry_id` bigint DEFAULT NULL,\n  `assigned_to` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `status` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'OPEN',\n  `priority` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'NORMAL',\n  `due_at` datetime DEFAULT NULL,\n  `completed_at` datetime DEFAULT NULL,\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_crm_tasks_tenant_status` (`tenant_id`, `status`, `assigned_to`, `due_at`),\n  KEY `idx_crm_tasks_contact` (`tenant_id`, `contact_id`),\n  KEY `idx_crm_tasks_enquiry` (`tenant_id`, `enquiry_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "team_notifications": "CREATE TABLE IF NOT EXISTS `team_notifications` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `user_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `title` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `message` text COLLATE utf8mb4_unicode_ci NOT NULL,\n  `channel` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'IN_APP',\n  `entity_type` varchar(48) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `entity_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `is_read` tinyint(1) NOT NULL DEFAULT '0',\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_team_notif_tenant` (`tenant_id`, `user_id`, `is_read`, `created_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "inapp_visit_events": "CREATE TABLE IF NOT EXISTS `inapp_visit_events` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `experience_id` bigint NOT NULL,\n  `store_id` bigint DEFAULT NULL,\n  `slug` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `session_token` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `utm_source` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `utm_medium` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `utm_campaign` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `utm_content` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `item_ref` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `visitor_key` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `referrer_url` varchar(512) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_inapp_visits_tenant_utm` (`tenant_id`, `utm_source`, `created_at`),\n  KEY `idx_inapp_visits_exp_utm` (`experience_id`, `utm_source`, `created_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "review_booster_logs": "CREATE TABLE IF NOT EXISTS `review_booster_logs` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL DEFAULT '1',\n  `transaction_id` bigint DEFAULT NULL,\n  `reference_code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `contact_id` bigint DEFAULT NULL,\n  `customer_phone` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `review_url` varchar(512) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `job_id` bigint DEFAULT NULL,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'SCHEDULED',\n  `skip_reason` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `message_id` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `sent_at` datetime DEFAULT NULL,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_rb_tenant_ref` (`tenant_id`, `reference_code`),\n  KEY `idx_rb_tenant_status` (`tenant_id`, `status`, `created_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "customer_setup_sessions": "CREATE TABLE IF NOT EXISTS `customer_setup_sessions` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL,\n  `created_by_admin_id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `business_domain` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'RETAIL_ECOM',\n  `secondary_domains_json` json DEFAULT NULL,\n  `status` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CREATED',\n  `version` int NOT NULL DEFAULT '1',\n  `config_hash` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `selected_place_id` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `website_url` varchar(512) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `readiness_score` int NOT NULL DEFAULT '0',\n  `readiness_state` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',\n  `active_proposal_id` bigint DEFAULT NULL,\n  `last_applied_job_id` bigint DEFAULT NULL,\n  `published_at` datetime DEFAULT NULL,\n  `published_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_setup_tenant_status` (`tenant_id`, `status`, `updated_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "business_import_jobs": "CREATE TABLE IF NOT EXISTS `business_import_jobs` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL,\n  `setup_session_id` bigint NOT NULL,\n  `queue_job_id` bigint DEFAULT NULL,\n  `correlation_id` varchar(96) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `job_kind` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `import_mode` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ATOMIC',\n  `operation_mode` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CREATE_STORE',\n  `idempotency_key` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `status` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CREATED',\n  `progress_current` int NOT NULL DEFAULT '0',\n  `progress_total` int NOT NULL DEFAULT '0',\n  `stage_label` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `cancellation_requested` tinyint(1) NOT NULL DEFAULT '0',\n  `committed_at` datetime DEFAULT NULL,\n  `provider_requests_count` int NOT NULL DEFAULT '0',\n  `ai_prompt_tokens` int NOT NULL DEFAULT '0',\n  `ai_completion_tokens` int NOT NULL DEFAULT '0',\n  `estimated_cost_usd` double NOT NULL DEFAULT '0',\n  `duration_ms` int NOT NULL DEFAULT '0',\n  `result_summary_json` json DEFAULT NULL,\n  `error_code` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `error_message` text COLLATE utf8mb4_unicode_ci,\n  `started_at` datetime DEFAULT NULL,\n  `completed_at` datetime DEFAULT NULL,\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_imp_job_idemp` (`tenant_id`, `idempotency_key`),\n  KEY `idx_imp_job_session` (`tenant_id`, `setup_session_id`, `status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "business_import_sources": "CREATE TABLE IF NOT EXISTS `business_import_sources` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL,\n  `setup_session_id` bigint NOT NULL,\n  `source_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `source_ref` varchar(512) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `file_sha256` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `file_size_bytes` bigint DEFAULT '0',\n  `mime_type` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `policy_classification` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MERCHANT_PERMITTED',\n  `eligible_for_permanent_save` tinyint(1) NOT NULL DEFAULT '1',\n  `eligible_for_ai` tinyint(1) NOT NULL DEFAULT '1',\n  `eligible_for_publish` tinyint(1) NOT NULL DEFAULT '1',\n  `retention_expires_at` datetime DEFAULT NULL,\n  `ephemeral_payload_json` longtext COLLATE utf8mb4_unicode_ci,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ACTIVE',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_imp_src_session` (`tenant_id`, `setup_session_id`, `source_type`),\n  KEY `idx_imp_src_expiry` (`retention_expires_at`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "business_import_mappings": "CREATE TABLE IF NOT EXISTS `business_import_mappings` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint DEFAULT NULL,\n  `setup_session_id` bigint DEFAULT NULL,\n  `schema_version` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '1.0.0',\n  `template_name` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `business_domain` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'RETAIL_ECOM',\n  `sheet_name` varchar(96) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `source_headers_json` json DEFAULT NULL,\n  `mapping_rules_json` json NOT NULL,\n  `is_reusable` tinyint(1) NOT NULL DEFAULT '0',\n  `created_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_imp_map_lookup` (`tenant_id`, `business_domain`, `is_reusable`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "business_import_proposals": "CREATE TABLE IF NOT EXISTS `business_import_proposals` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL,\n  `setup_session_id` bigint NOT NULL,\n  `proposal_version` int NOT NULL DEFAULT '1',\n  `base_state_hash` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `summary_json` json DEFAULT NULL,\n  `proposal_json` longtext COLLATE utf8mb4_unicode_ci NOT NULL,\n  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',\n  `approved_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `approved_at` datetime DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  UNIQUE KEY `uniq_prop_ver` (`setup_session_id`, `proposal_version`),\n  KEY `idx_imp_prop_tenant` (`tenant_id`, `setup_session_id`, `status`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "business_import_errors": "CREATE TABLE IF NOT EXISTS `business_import_errors` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL,\n  `setup_session_id` bigint NOT NULL,\n  `import_job_id` bigint DEFAULT NULL,\n  `sheet_name` varchar(96) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `row_number` int NOT NULL DEFAULT '0',\n  `column_name` varchar(128) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `severity` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'BLOCKING_ERROR',\n  `error_code` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `explanation` text COLLATE utf8mb4_unicode_ci NOT NULL,\n  `raw_value_preview` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `is_resolved` tinyint(1) NOT NULL DEFAULT '0',\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_imp_err_job` (`tenant_id`, `import_job_id`, `severity`),\n  KEY `idx_imp_err_sess` (`tenant_id`, `setup_session_id`, `severity`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "business_import_conflicts": "CREATE TABLE IF NOT EXISTS `business_import_conflicts` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL,\n  `setup_session_id` bigint NOT NULL,\n  `proposal_id` bigint NOT NULL,\n  `entity_kind` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `entity_key` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `field_name` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `existing_value_json` text COLLATE utf8mb4_unicode_ci,\n  `candidates_json` longtext COLLATE utf8mb4_unicode_ci,\n  `is_sensitive_field` tinyint(1) NOT NULL DEFAULT '0',\n  `resolution_action` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'UNRESOLVED',\n  `resolved_value_json` text COLLATE utf8mb4_unicode_ci,\n  `resolved_source_type` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `resolved_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `resolved_at` datetime DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_imp_conf_prop` (`tenant_id`, `proposal_id`, `resolution_action`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "business_import_approvals": "CREATE TABLE IF NOT EXISTS `business_import_approvals` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL,\n  `setup_session_id` bigint NOT NULL,\n  `proposal_id` bigint DEFAULT NULL,\n  `approval_scope` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `approved_hash` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `decision` varchar(24) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'APPROVED',\n  `notes` text COLLATE utf8mb4_unicode_ci,\n  `actor_user_id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `actor_ip` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_imp_app_session` (`tenant_id`, `setup_session_id`, `approval_scope`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "business_import_record_changes": "CREATE TABLE IF NOT EXISTS `business_import_record_changes` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL,\n  `setup_session_id` bigint NOT NULL,\n  `import_job_id` bigint NOT NULL,\n  `target_table` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `target_record_id` varchar(96) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `change_type` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `before_snapshot_json` longtext COLLATE utf8mb4_unicode_ci,\n  `after_snapshot_json` longtext COLLATE utf8mb4_unicode_ci,\n  `is_reversible` tinyint(1) NOT NULL DEFAULT '1',\n  `reversed_at` datetime DEFAULT NULL,\n  `reversed_by_job_id` bigint DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_imp_chg_lookup` (`tenant_id`, `setup_session_id`, `target_table`, `target_record_id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
  "business_setup_verifications": "CREATE TABLE IF NOT EXISTS `business_setup_verifications` (\n  `id` bigint NOT NULL AUTO_INCREMENT,\n  `tenant_id` bigint NOT NULL,\n  `setup_session_id` bigint NOT NULL,\n  `verification_type` varchar(48) COLLATE utf8mb4_unicode_ci NOT NULL,\n  `passed` tinyint(1) NOT NULL DEFAULT '0',\n  `readiness_state` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'DRAFT',\n  `checks_json` json DEFAULT NULL,\n  `blockers_json` json DEFAULT NULL,\n  `executed_by` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,\n  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  PRIMARY KEY (`id`),\n  KEY `idx_setup_ver_sess` (`tenant_id`, `setup_session_id`, `verification_type`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
};

const INDEXES = [
  "CREATE INDEX idx_recipients_campaign ON campaign_recipients (campaign_id)",
  "CREATE INDEX idx_recipients_status ON campaign_recipients (campaign_id, status)",
  "CREATE INDEX idx_recipients_meta_msg_id ON campaign_recipients (meta_message_id)",
  "CREATE INDEX idx_recipients_pending_batch ON campaign_recipients (campaign_id, status, id)",
  "CREATE INDEX idx_incoming_webhook_event_id ON incoming_webhook_events (event_id)",
  "CREATE INDEX idx_campaigns_status_scheduled ON campaigns (status, scheduled_at)",
  "CREATE INDEX idx_campaigns_user ON campaigns (user_id)",
  "CREATE INDEX idx_templates_name ON templates (name(191))",
  "CREATE INDEX idx_templates_meta_id ON templates (meta_id(191))",
  "CREATE INDEX idx_templates_category ON templates (category(191))",
  "CREATE INDEX idx_templates_status ON templates (status(191))",
  "CREATE INDEX idx_replies_phone ON customer_replies (from_phone(64))",
  "CREATE INDEX idx_replies_campaign ON customer_replies (campaign_id)",
  "CREATE INDEX idx_replies_received ON customer_replies (received_at)",
  "CREATE INDEX idx_replies_is_read ON customer_replies (is_read)",
  "CREATE INDEX idx_customer_replies_user ON customer_replies (user_id)",
  "CREATE INDEX idx_customer_replies_flow ON customer_replies (flow_id)",
  "CREATE INDEX idx_customer_replies_link ON customer_replies (link_id)",
  "CREATE INDEX idx_replies_context_msg ON customer_replies (context_message_id)",
  "CREATE INDEX idx_users_email ON users (email)",
  "CREATE INDEX idx_users_role ON users (role)",
  "CREATE INDEX idx_waba_phone_id ON waba_phone_numbers (phone_number_id)",
  "CREATE INDEX idx_wa_messages_meta_id ON whatsapp_messages (meta_message_id)",
  "CREATE INDEX idx_wa_messages_recipient ON whatsapp_messages (recipient_phone(64), created_at)",
  "CREATE INDEX idx_wa_messages_campaign ON whatsapp_messages (campaign_id)",
  "CREATE INDEX idx_wa_usage_campaign ON whatsapp_usage_ledger (campaign_id)",
  "CREATE INDEX idx_wa_usage_category ON whatsapp_usage_ledger (category(64), created_at)",
  "CREATE INDEX idx_chat_links_slug ON chat_links (slug)",
  "CREATE INDEX idx_chat_links_tenant ON chat_links (tenant_id, status)",
  "CREATE INDEX idx_chat_links_phone ON chat_links (phone_number(64))",
  "CREATE INDEX idx_chat_link_events_lookup ON chat_link_events (tenant_id, link_id, event_type, created_at)",
  "CREATE INDEX idx_job_purge ON system_job_queue (status, updated_at)",
  "CREATE INDEX idx_job_active_type ON system_job_queue (status, job_type, tenant_id)",
  "CREATE INDEX idx_auto_booking_user ON automated_booking_dispatches (user_id)",
  "CREATE INDEX idx_contacts_tenant_phone ON contacts (tenant_id, phone_e164(64))",
  "CREATE INDEX idx_room_types_tenant_prop ON room_types (tenant_id, property_id)",
  "CREATE UNIQUE INDEX idx_room_inventory_daily ON room_inventory_daily (room_type_id, inventory_date)",
  "CREATE INDEX idx_enquiries_tenant_status ON booking_enquiries (tenant_id, status, created_at)",
  "CREATE INDEX idx_quotes_enquiry ON quotes (enquiry_id)",
  "CREATE INDEX idx_quote_items_quote ON quote_items (quote_id)",
  "CREATE INDEX idx_entities_tenant_domain ON business_entities (tenant_id, domain(64))",
  "CREATE INDEX idx_entities_slug ON business_entities (slug)",
  "CREATE INDEX idx_cat_entity ON catalog_categories (entity_id)",
  "CREATE INDEX idx_items_entity ON catalog_items (entity_id, item_type(64))",
  "CREATE INDEX idx_items_sku ON catalog_items (sku(64))",
  "CREATE INDEX idx_variants_item ON catalog_item_variants (item_id)",
  "CREATE INDEX idx_inv_date ON daily_inventory_matrix (item_id, inventory_date)",
  "CREATE INDEX idx_inv_entity_date ON daily_inventory_matrix (entity_id, inventory_date)",
  "CREATE INDEX idx_orders_entity ON unified_orders (entity_id, created_at)",
  "CREATE INDEX idx_orders_customer ON unified_orders (customer_phone(64))",
  "CREATE INDEX idx_orders_status ON unified_orders (order_status, payment_status)",
  "CREATE INDEX idx_order_items_order ON unified_order_items (order_id)",
  "CREATE INDEX idx_beneficiaries_entity ON merchant_payout_beneficiaries (entity_id)",
  "CREATE INDEX idx_payout_entity ON merchant_payout_ledger (entity_id, status)",
  "CREATE INDEX idx_flows_user ON whatsapp_flows (user_id)",
  "CREATE INDEX idx_flows_tenant ON whatsapp_flows (tenant_id)",
  "CREATE INDEX idx_flows_meta_id ON whatsapp_flows (meta_flow_id)",
  "CREATE INDEX idx_flow_tokens_token ON flow_tokens (token(191))",
  "CREATE INDEX idx_flow_tokens_phone ON flow_tokens (clean_phone(64))",
  "CREATE INDEX idx_flow_tokens_flow ON flow_tokens (flow_id)",
  "CREATE INDEX idx_flow_responses_flow ON flow_responses (flow_id)",
  "CREATE INDEX idx_flow_responses_tenant ON flow_responses (tenant_id)",
  "CREATE INDEX idx_flow_responses_phone ON flow_responses (clean_phone(64))",
  "CREATE INDEX idx_flow_responses_wa_msg ON flow_responses (wa_message_id(191))",
  "CREATE INDEX idx_session_key ON hospitality_chat_sessions (session_key)",
  "CREATE INDEX idx_conv_flows_tenant ON conversation_flows (tenant_id, status)",
  "CREATE INDEX idx_conv_flows_phone_line ON conversation_flows (tenant_id, phone_number_id, status)",
  "CREATE INDEX idx_conv_flows_trigger ON conversation_flows (tenant_id, trigger_type, is_default)",
  "CREATE INDEX idx_workflow_triggers_line ON workflow_triggers (tenant_id, phone_number_id, active_status, delete_status)",
  "CREATE INDEX idx_conv_flow_versions_flow ON conversation_flow_versions (flow_id, version_number)",
  "CREATE INDEX idx_conv_flow_sessions_phone ON conversation_flow_sessions (sender_phone(32), session_status)",
  "CREATE INDEX idx_conv_flow_events_session ON conversation_flow_events (session_id)",
  "CREATE INDEX idx_conv_flow_events_flow ON conversation_flow_events (flow_id, created_at)",
  "CREATE INDEX idx_flow_msg_tpl_tenant ON flow_message_templates (tenant_id, code)",
  "CREATE INDEX idx_inapp_exp_tenant ON inapp_experiences (tenant_id, delete_status)",
  "CREATE INDEX idx_inapp_screen_tenant ON inapp_screens (tenant_id, experience_id, delete_status)",
  "CREATE INDEX idx_inapp_field_tenant ON inapp_form_fields (tenant_id, screen_id, delete_status)",
  "CREATE INDEX idx_inapp_session_exp ON inapp_sessions (tenant_id, experience_id, status)",
  "CREATE INDEX idx_inapp_neg_exp ON inapp_rate_negotiations (tenant_id, experience_id, status)",
  "CREATE INDEX idx_inapp_call_exp ON inapp_call_requests (tenant_id, experience_id, status)",
  "CREATE INDEX idx_cooldown_tenant_phone ON contact_marketing_cooldowns (tenant_id, phone_e164)",
  "CREATE INDEX idx_dpdp_consent_phone ON dpdp_consent_ledger (phone_e164)",
  "CREATE INDEX idx_dpdp_consent_tenant ON dpdp_consent_ledger (tenant_id, phone_e164)",
  "CREATE INDEX idx_dpdp_req_phone ON dpdp_data_requests (phone_e164)",
  "CREATE INDEX idx_dpdp_req_status ON dpdp_data_requests (status)",
  "CREATE INDEX idx_ai_know_tenant ON ai_knowledge_sources (tenant_id, active_status, delete_status)",
  "CREATE INDEX idx_ai_logs_tenant ON ai_interaction_logs (tenant_id, created_at)",
  "CREATE INDEX idx_ai_logs_phone ON ai_interaction_logs (sender_phone(32), created_at)",
  "CREATE INDEX idx_tenants_agency ON tenants (parent_agency_tenant_id)",
  "CREATE INDEX idx_sub_tenant ON tenant_subscriptions (tenant_id, status)",
  "CREATE INDEX idx_membership_tenant ON tenant_user_memberships (tenant_id, user_id)",
  "CREATE INDEX idx_waba_tenant ON waba_phone_numbers (tenant_id)",
  "CREATE INDEX idx_media_item ON catalog_item_media (catalog_item_id, delete_status, is_primary, display_order)",
  "CREATE INDEX idx_slot_lookup ON catalog_availability_slots (tenant_id, catalog_item_id, slot_date, is_blocked)",
  "CREATE INDEX idx_hold_expiry ON catalog_inventory_holds (status, expires_at)",
  "CREATE INDEX idx_addon_group ON catalog_addons (group_id, delete_status, is_available, display_order)",
  "CREATE INDEX idx_addon_groups_tenant ON catalog_addon_groups (tenant_id, delete_status, is_upsell_featured)",
  "CREATE INDEX idx_pricing_rules_tenant ON catalog_pricing_rules (tenant_id, rule_type, delete_status)",
  "CREATE INDEX idx_cat_fast_filter ON catalog_items (tenant_id, entity_id, delete_status, active_status, is_sold_out, base_price)",
  "CREATE INDEX idx_master_dom_tenant ON master_domain_profiles (tenant_id, delete_status, active_status)",
  "CREATE INDEX idx_master_loc_tenant ON master_locations (tenant_id, delete_status, active_status)",
  "CREATE INDEX idx_master_cat_tenant ON master_categories (tenant_id, domain_key, delete_status, active_status)",
  "CREATE INDEX idx_master_unit_tenant ON master_units (tenant_id, delete_status, active_status)",
  "CREATE INDEX idx_master_tax_tenant ON master_tax_slabs (tenant_id, delete_status, active_status)",
  "CREATE INDEX idx_master_attr_tenant ON master_attributes (tenant_id, delete_status, active_status)",
  "CREATE INDEX idx_master_res_tenant ON master_resources (tenant_id, resource_type, delete_status, active_status)",
  "CREATE INDEX idx_master_pm_tenant ON master_payment_modes (tenant_id, delete_status, active_status)",
  "CREATE INDEX idx_master_st_tenant ON master_status_tags (tenant_id, scope, delete_status, active_status)",
  "CREATE INDEX idx_cat_master_links ON catalog_items (tenant_id, master_category_id, master_unit_id, master_tax_slab_id, master_location_id)",
  "CREATE INDEX idx_ucat_filter ON catalog_items (tenant_id, delete_status, active_status, is_sold_out, master_location_id, master_category_id, base_price)",
  "CREATE INDEX idx_cmedia_item ON catalog_item_media (catalog_item_id, delete_status, is_primary, display_order)",
  "CREATE INDEX idx_cslot_date ON catalog_availability_slots (tenant_id, catalog_item_id, slot_date, is_blocked)",
  "CREATE INDEX idx_chold_exp ON catalog_inventory_holds (status, expires_at)",
  "CREATE INDEX idx_caddon_grp ON catalog_addons (group_id, delete_status, is_available, display_order)",
  "CREATE INDEX idx_caddon_grp_cat ON catalog_addon_groups (tenant_id, master_category_id, delete_status)",
  "CREATE INDEX idx_cpricing_cat ON catalog_pricing_rules (tenant_id, master_category_id, delete_status)",
  "CREATE INDEX idx_tmpl_cat_vis ON template_catalog (visibility, owner_tenant_id, delete_status)",
  "CREATE INDEX idx_tmpl_cat_ind ON template_catalog (industry, category, status)",
  "CREATE INDEX idx_tmpl_ver_lookup ON template_versions (template_id, status, delete_status)",
  "CREATE INDEX idx_tmpl_inst_tenant ON template_installations (tenant_id, template_id, status)",
  "CREATE INDEX idx_tmpl_inst_flow ON template_installations (flow_id)",
  "CREATE INDEX idx_tmpl_bind_inst ON template_bindings (installation_id, delete_status)",
  "CREATE INDEX idx_tmpl_bind_tenant ON template_bindings (tenant_id, resource_type)",
  "CREATE INDEX idx_campaigns_tenant_created ON campaigns (tenant_id, delete_status, created_at)",
  "CREATE INDEX idx_wa_messages_tenant_created ON whatsapp_messages (tenant_id, created_at)",
  "CREATE INDEX idx_wa_usage_tenant_created ON whatsapp_usage_ledger (tenant_id, billing_status, created_at)",
  "CREATE INDEX idx_conv_flow_sessions_tenant_status ON conversation_flow_sessions (tenant_id, session_status, updated_at)",
  "CREATE INDEX idx_contact_consents_tenant_contact ON contact_consents (tenant_id, contact_id, status)",
  "CREATE INDEX idx_workflow_jobs_due ON workflow_scheduled_jobs (status, run_at)",
  "CREATE INDEX idx_properties_tenant ON properties (tenant_id, delete_status)",
  "CREATE INDEX idx_room_inv_tenant_prop_date ON room_inventory_daily (tenant_id, property_id, inventory_date)",
  "CREATE INDEX idx_booking_enquiries_tenant_prop ON booking_enquiries (tenant_id, property_id, status)",
  "CREATE INDEX idx_customer_replies_tenant_phone ON customer_replies (tenant_id, from_phone(64), received_at)",
  "CREATE INDEX idx_templates_tenant_name_lang ON templates (tenant_id, name(128), language(32))",
  "CREATE INDEX idx_utxn_store_stage ON universal_transactions (tenant_id, store_id, fulfillment_stage, created_at)",
  "CREATE INDEX idx_utxni_variant ON universal_transaction_items (tenant_id, variant_id)",
  "CREATE INDEX idx_chold_variant ON catalog_inventory_holds (tenant_id, variant_id, status, expires_at)",
  "CREATE INDEX idx_audit_tenant_created ON audit_logs (tenant_id, created_at)",
  "CREATE INDEX idx_inapp_sess_tenant_utm ON inapp_sessions (tenant_id, utm_source, created_at)",
  "CREATE INDEX idx_utxn_tenant_utm ON universal_transactions (tenant_id, utm_source, created_at)",
  "CREATE INDEX idx_ecom_evt_tenant_utm ON ecom_store_events (tenant_id, utm_source, created_at)"
];

function runColumnMigrations(db) {
  // Ensure waba_phone_numbers has tenant_id, access_token, access_token_enc, token_type, coexistence_mode, embedded_signup_version, last_verified_at
  try {
    const cols = db.prepare("DESCRIBE waba_phone_numbers").all().map(c => c.Field);
    if (!cols.includes("tenant_id")) {
      db.exec("ALTER TABLE waba_phone_numbers ADD COLUMN tenant_id BIGINT NOT NULL DEFAULT 1 AFTER id");
    }
    if (!cols.includes("access_token")) {
      db.exec("ALTER TABLE waba_phone_numbers ADD COLUMN access_token LONGTEXT NULL");
    }
    if (!cols.includes("access_token_enc")) {
      db.exec("ALTER TABLE waba_phone_numbers ADD COLUMN access_token_enc LONGTEXT NULL AFTER access_token");
    }
    if (!cols.includes("token_type")) {
      db.exec("ALTER TABLE waba_phone_numbers ADD COLUMN token_type VARCHAR(50) DEFAULT 'PERMANENT'");
    }
    if (!cols.includes("coexistence_mode")) {
      db.exec("ALTER TABLE waba_phone_numbers ADD COLUMN coexistence_mode TINYINT(1) NOT NULL DEFAULT 0 AFTER token_type");
    }
    if (!cols.includes("embedded_signup_version")) {
      db.exec("ALTER TABLE waba_phone_numbers ADD COLUMN embedded_signup_version VARCHAR(16) NOT NULL DEFAULT 'v4' AFTER coexistence_mode");
    }
    if (!cols.includes("last_verified_at")) {
      db.exec("ALTER TABLE waba_phone_numbers ADD COLUMN last_verified_at DATETIME NULL");
    }
    if (!cols.includes("is_active")) {
      db.exec("ALTER TABLE waba_phone_numbers ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER status");
    }
    if (!cols.includes("disconnected_at")) {
      db.exec("ALTER TABLE waba_phone_numbers ADD COLUMN disconnected_at DATETIME NULL AFTER last_verified_at");
    }
    if (!cols.includes("disconnect_reason")) {
      db.exec("ALTER TABLE waba_phone_numbers ADD COLUMN disconnect_reason VARCHAR(255) NULL AFTER disconnected_at");
    }
    if (!cols.includes("active_phone_number_id")) {
      db.exec("ALTER TABLE waba_phone_numbers ADD COLUMN active_phone_number_id VARCHAR(255) GENERATED ALWAYS AS (CASE WHEN COALESCE(delete_status, 0) = 0 AND deleted_at IS NULL THEN phone_number_id ELSE NULL END) STORED AFTER phone_number_id");
    }
    if (!cols.includes("token_expired_at")) {
      db.exec("ALTER TABLE waba_phone_numbers ADD COLUMN token_expired_at DATETIME NULL AFTER disconnect_reason");
    }
    if (!cols.includes("last_error")) {
      db.exec("ALTER TABLE waba_phone_numbers ADD COLUMN last_error VARCHAR(512) NULL AFTER token_expired_at");
    }
  } catch (e) {}

  // Ensure tenants has SaaS & agency white-label columns
  try {
    const tCols = db.prepare("DESCRIBE tenants").all().map(c => c.Field);
    if (!tCols.includes("plan_code")) {
      db.exec("ALTER TABLE tenants ADD COLUMN plan_code VARCHAR(32) NOT NULL DEFAULT 'TRIAL' AFTER status");
    }
    if (!tCols.includes("subscription_status")) {
      db.exec("ALTER TABLE tenants ADD COLUMN subscription_status VARCHAR(32) NOT NULL DEFAULT 'TRIALING' AFTER plan_code");
    }
    if (!tCols.includes("trial_ends_at")) {
      db.exec("ALTER TABLE tenants ADD COLUMN trial_ends_at DATETIME NULL AFTER subscription_status");
    }
    if (!tCols.includes("parent_agency_tenant_id")) {
      db.exec("ALTER TABLE tenants ADD COLUMN parent_agency_tenant_id BIGINT NULL AFTER trial_ends_at");
    }
    if (!tCols.includes("branding_json")) {
      db.exec("ALTER TABLE tenants ADD COLUMN branding_json JSON NULL AFTER parent_agency_tenant_id");
    }
    if (!tCols.includes("gstin")) {
      db.exec("ALTER TABLE tenants ADD COLUMN gstin VARCHAR(32) NULL AFTER branding_json");
    }
    if (!tCols.includes("billing_address")) {
      db.exec("ALTER TABLE tenants ADD COLUMN billing_address TEXT NULL AFTER gstin");
    }
    if (!tCols.includes("quota_monthly_messages")) {
      db.exec("ALTER TABLE tenants ADD COLUMN quota_monthly_messages INT NOT NULL DEFAULT 10000 AFTER billing_address");
    }
    if (!tCols.includes("quota_waba_lines")) {
      db.exec("ALTER TABLE tenants ADD COLUMN quota_waba_lines INT NOT NULL DEFAULT 1 AFTER quota_monthly_messages");
    }
    if (!tCols.includes("updated_at")) {
      db.exec("ALTER TABLE tenants ADD COLUMN updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
    }
  } catch (e) {}

  // Ensure chat_links has custom_fields
  try {
    const clCols = db.prepare("DESCRIBE chat_links").all().map(c => c.Field);
    if (!clCols.includes("custom_fields")) {
      db.exec("ALTER TABLE chat_links ADD COLUMN custom_fields TEXT NULL");
    }
  } catch (e) {}

  // Ensure customer_replies has extra tracking columns
  try {
    const crCols = db.prepare("DESCRIBE customer_replies").all().map(c => c.Field);
    if (!crCols.includes("reply_text")) db.exec("ALTER TABLE customer_replies ADD COLUMN reply_text TEXT NULL");
    if (!crCols.includes("reply_sent_at")) db.exec("ALTER TABLE customer_replies ADD COLUMN reply_sent_at DATETIME NULL");
    if (!crCols.includes("reply_status")) db.exec("ALTER TABLE customer_replies ADD COLUMN reply_status VARCHAR(64) NULL");
    if (!crCols.includes("user_id")) db.exec("ALTER TABLE customer_replies ADD COLUMN user_id VARCHAR(255) NULL");
    if (!crCols.includes("media_url")) db.exec("ALTER TABLE customer_replies ADD COLUMN media_url TEXT NULL");
    if (!crCols.includes("media_type")) db.exec("ALTER TABLE customer_replies ADD COLUMN media_type VARCHAR(64) NULL");
    if (!crCols.includes("media_caption")) db.exec("ALTER TABLE customer_replies ADD COLUMN media_caption TEXT NULL");
    if (!crCols.includes("flow_id")) db.exec("ALTER TABLE customer_replies ADD COLUMN flow_id VARCHAR(255) NULL");
    if (!crCols.includes("flow_response_id")) db.exec("ALTER TABLE customer_replies ADD COLUMN flow_response_id BIGINT NULL");
    if (!crCols.includes("link_id")) db.exec("ALTER TABLE customer_replies ADD COLUMN link_id VARCHAR(255) NULL");
    if (!crCols.includes("source")) db.exec("ALTER TABLE customer_replies ADD COLUMN source VARCHAR(64) DEFAULT 'WHATSAPP'");
    if (!crCols.includes("voice_transcript")) db.exec("ALTER TABLE customer_replies ADD COLUMN voice_transcript TEXT NULL");
    if (!crCols.includes("detected_language")) db.exec("ALTER TABLE customer_replies ADD COLUMN detected_language VARCHAR(16) NULL");
  } catch (e) {}

  // Conversation ownership migration: legacy unscoped rows belong to tenant 1.
  // All new inbound messages MUST explicitly resolve and write the owning tenant.
  // These columns are additive and idempotent; do not delete historical data.
  try {
    const cols = db.prepare("DESCRIBE customer_replies").all().map(c => c.Field);
    if (!cols.includes("tenant_id")) {
      db.exec("ALTER TABLE customer_replies ADD COLUMN tenant_id BIGINT NOT NULL DEFAULT 1");
    }
    if (!cols.includes("channel_account_id")) {
      db.exec("ALTER TABLE customer_replies ADD COLUMN channel_account_id VARCHAR(128) NULL");
    }
    if (!cols.includes("deleted_at")) {
      db.exec("ALTER TABLE customer_replies ADD COLUMN deleted_at DATETIME NULL");
    }
    if (!cols.includes("deleted_by")) {
      db.exec("ALTER TABLE customer_replies ADD COLUMN deleted_by VARCHAR(128) NULL");
    }
    db.exec("CREATE INDEX idx_customer_replies_tenant_phone_time ON customer_replies (tenant_id, from_phone(32), received_at)");
  } catch (e) {
    if (!/Duplicate key name|already exists/i.test(String(e.message))) {
      throw new Error("Conversation ownership migration failed: " + e.message);
    }
  }

  // Existing campaigns/templates must be tenant owned before unioning into inbox.
  for (const table of ["campaigns", "templates"]) {
    try {
      const cols = db.prepare(`DESCRIBE ${table}`).all().map(c => c.Field);
      if (!cols.includes("tenant_id")) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN tenant_id BIGINT NOT NULL DEFAULT 1`);
      }
    } catch (e) {
      throw new Error(`Tenant ownership migration failed for ${table}: ${e.message}`);
    }
  }

  // Ensure inventory_date is VARCHAR(32) on daily matrix tables for proper indexing
  try {
    db.exec("ALTER TABLE room_inventory_daily MODIFY COLUMN inventory_date VARCHAR(32) NOT NULL");
  } catch (e) {}
  try {
    db.exec("ALTER TABLE daily_inventory_matrix MODIFY COLUMN inventory_date VARCHAR(32) NOT NULL");
  } catch (e) {}

  // Ensure whatsapp_flows and flow_responses have tenant_id and large JSON payloads
  try {
    const wfCols = db.prepare("DESCRIBE whatsapp_flows").all().map(c => c.Field);
    if (!wfCols.includes("tenant_id")) {
      db.exec("ALTER TABLE whatsapp_flows ADD COLUMN tenant_id BIGINT NOT NULL DEFAULT 1 AFTER id");
      db.exec(`
        UPDATE whatsapp_flows wf
        JOIN users u ON wf.user_id = u.id
        SET wf.tenant_id = COALESCE(u.tenant_id, 1)
        WHERE wf.tenant_id = 1 AND u.tenant_id IS NOT NULL
      `);
    }
  } catch (e) {}
  try {
    const frCols = db.prepare("DESCRIBE flow_responses").all().map(c => c.Field);
    if (!frCols.includes("tenant_id")) {
      db.exec("ALTER TABLE flow_responses ADD COLUMN tenant_id BIGINT NOT NULL DEFAULT 1 AFTER id");
    }
  } catch (e) {}
  try {
    db.exec("ALTER TABLE whatsapp_flows MODIFY COLUMN validation_errors LONGTEXT NULL");
  } catch (e) {}
  try {
    db.exec("ALTER TABLE whatsapp_flows MODIFY COLUMN categories TEXT NULL");
  } catch (e) {}

  // Ensure conversation_flows and workflow_triggers have phone_number_id for multi-line routing
  try {
    const cfCols = db.prepare("DESCRIBE conversation_flows").all().map(c => c.Field);
    if (!cfCols.includes("phone_number_id")) {
      db.exec("ALTER TABLE conversation_flows ADD COLUMN phone_number_id VARCHAR(64) NULL AFTER property_id");
    }
    if (!cfCols.includes("approval_required")) {
      db.exec("ALTER TABLE conversation_flows ADD COLUMN approval_required TINYINT NOT NULL DEFAULT 0 AFTER status");
    }
    if (!cfCols.includes("approval_state")) {
      db.exec("ALTER TABLE conversation_flows ADD COLUMN approval_state VARCHAR(32) NOT NULL DEFAULT 'NOT_REQUIRED' AFTER approval_required");
    }
    if (!cfCols.includes("installed_from_template_id")) {
      db.exec("ALTER TABLE conversation_flows ADD COLUMN installed_from_template_id BIGINT NULL AFTER is_default");
    }
    if (!cfCols.includes("installed_from_version_id")) {
      db.exec("ALTER TABLE conversation_flows ADD COLUMN installed_from_version_id BIGINT NULL AFTER installed_from_template_id");
    }
    if (!cfCols.includes("flow_role")) {
      db.exec("ALTER TABLE conversation_flows ADD COLUMN flow_role VARCHAR(24) NOT NULL DEFAULT 'MAIN' AFTER category");
    }
    if (!cfCols.includes("is_root_menu")) {
      db.exec("ALTER TABLE conversation_flows ADD COLUMN is_root_menu TINYINT(1) NOT NULL DEFAULT 0 AFTER is_default");
    }
  } catch (e) {}

  // Ensure conversation_flow_sessions has navigation_stack_json and call_stack_json
  try {
    const cfsCols = db.prepare("DESCRIBE conversation_flow_sessions").all().map(c => c.Field);
    if (!cfsCols.includes("navigation_stack_json")) {
      db.exec("ALTER TABLE conversation_flow_sessions ADD COLUMN navigation_stack_json JSON NULL AFTER collected_data_json");
    }
    if (!cfsCols.includes("call_stack_json")) {
      db.exec("ALTER TABLE conversation_flow_sessions ADD COLUMN call_stack_json JSON NULL AFTER navigation_stack_json");
    }
  } catch (e) {}

  // flow_global_settings is defined in TABLE_SCHEMAS above.
  try {
    const wtCols = db.prepare("DESCRIBE workflow_triggers").all().map(c => c.Field);
    if (!wtCols.includes("phone_number_id")) {
      db.exec("ALTER TABLE workflow_triggers ADD COLUMN phone_number_id VARCHAR(64) NULL AFTER tenant_id");
    }
    if (!wtCols.includes("cron_expression")) {
      db.exec("ALTER TABLE workflow_triggers ADD COLUMN cron_expression VARCHAR(128) NULL AFTER secret_token");
    }
    if (!wtCols.includes("timezone")) {
      db.exec("ALTER TABLE workflow_triggers ADD COLUMN timezone VARCHAR(64) NULL DEFAULT 'Asia/Kolkata' AFTER cron_expression");
    }
    if (!wtCols.includes("next_run_at")) {
      db.exec("ALTER TABLE workflow_triggers ADD COLUMN next_run_at DATETIME NULL AFTER timezone");
    }
  } catch (e) {}

  // Universal Soft Delete Columns Migration across operational tables
  const softDeleteTables = [
    'tenants', 'users', 'properties', 'waba_phone_numbers', 'conversation_flows', 'campaigns',
    'templates', 'contacts', 'enquiries', 'booking_enquiries', 'crm_pipelines',
    'crm_records', 'business_entities', 'catalog_items', 'room_types',
    'catalog_addon_groups', 'catalog_addons', 'catalog_pricing_rules',
    'chat_links', 'inapp_experiences', 'ai_knowledge_sources', 'forms',
    'master_domain_profiles', 'master_locations', 'master_categories',
    'master_units', 'master_tax_slabs', 'master_attributes',
    'master_resources', 'master_payment_modes', 'master_status_tags',
    'template_catalog', 'template_versions', 'template_installations', 'template_bindings'
  ];

  // Ensure room_inventory_daily carries property_id and backfills from room_types
  try {
    const ridCols = db.prepare("DESCRIBE room_inventory_daily").all().map(c => c.Field);
    if (!ridCols.includes("property_id")) {
      db.exec("ALTER TABLE room_inventory_daily ADD COLUMN property_id BIGINT NOT NULL DEFAULT 1 AFTER tenant_id");
      db.exec(`
        UPDATE room_inventory_daily rid
        JOIN room_types rt ON rid.room_type_id = rt.id
        SET rid.property_id = COALESCE(rt.property_id, 1)
        WHERE rid.property_id = 1 AND rt.property_id IS NOT NULL
      `);
    }
  } catch (e) {}

  for (const tbl of softDeleteTables) {
    try {
      const cols = db.prepare(`DESCRIBE ${tbl}`).all().map(c => c.Field);
      if (!cols.includes("active_status")) {
        db.exec(`ALTER TABLE ${tbl} ADD COLUMN active_status TINYINT(1) NOT NULL DEFAULT 1`);
      }
      if (!cols.includes("delete_status")) {
        db.exec(`ALTER TABLE ${tbl} ADD COLUMN delete_status TINYINT(1) NOT NULL DEFAULT 0`);
      }
      if (!cols.includes("deleted_at")) {
        db.exec(`ALTER TABLE ${tbl} ADD COLUMN deleted_at DATETIME NULL`);
      }
      if (!cols.includes("deleted_by")) {
        db.exec(`ALTER TABLE ${tbl} ADD COLUMN deleted_by VARCHAR(64) NULL`);
      }
    } catch (e) {}
  }

  // DPDP Act 2023 Meta BSUID & Username columns
  const bsuidTables = ['contacts', 'customer_replies', 'conversation_flow_sessions'];
  for (const tbl of bsuidTables) {
    try {
      const cols = db.prepare(`DESCRIBE ${tbl}`).all().map(c => c.Field);
      if (!cols.includes("wa_bsuid")) {
        db.exec(`ALTER TABLE ${tbl} ADD COLUMN wa_bsuid VARCHAR(128) NULL`);
      }
      if (!cols.includes("wa_username")) {
        db.exec(`ALTER TABLE ${tbl} ADD COLUMN wa_username VARCHAR(128) NULL`);
      }
    } catch (e) {}
  }

  // RBI-Safe Payment Gateway Mode in merchant_payment_configs
  try {
    const pcCols = db.prepare("DESCRIBE merchant_payment_configs").all().map(c => c.Field);
    if (!pcCols.includes("payment_mode")) {
      db.exec("ALTER TABLE merchant_payment_configs ADD COLUMN payment_mode VARCHAR(48) NOT NULL DEFAULT 'MERCHANT_DIRECT_GATEWAY'");
    }
  } catch (e) {}

  // Ensure merchant_payout_beneficiaries account_number can store encrypted ciphertext
  try {
    db.exec("ALTER TABLE merchant_payout_beneficiaries MODIFY COLUMN account_number TEXT NOT NULL");
  } catch (e) {}

  // Ensure catalog_items has universal multi-sector columns
  try {
    const ciCols = db.prepare("DESCRIBE catalog_items").all().map(c => c.Field);
    if (!ciCols.includes("inventory_mode")) db.exec("ALTER TABLE catalog_items ADD COLUMN inventory_mode VARCHAR(24) NOT NULL DEFAULT 'UNIT_STOCK'");
    if (!ciCols.includes("category_name")) db.exec("ALTER TABLE catalog_items ADD COLUMN category_name VARCHAR(100) NULL");
    if (!ciCols.includes("compare_at_price")) db.exec("ALTER TABLE catalog_items ADD COLUMN compare_at_price DOUBLE NULL");
    if (!ciCols.includes("gst_percent")) db.exec("ALTER TABLE catalog_items ADD COLUMN gst_percent DOUBLE NOT NULL DEFAULT 0");
    if (!ciCols.includes("currency")) db.exec("ALTER TABLE catalog_items ADD COLUMN currency VARCHAR(8) DEFAULT 'INR'");
    if (!ciCols.includes("stock_qty")) db.exec("ALTER TABLE catalog_items ADD COLUMN stock_qty INT DEFAULT 0");
    if (!ciCols.includes("reserved_qty")) db.exec("ALTER TABLE catalog_items ADD COLUMN reserved_qty INT DEFAULT 0");
    if (!ciCols.includes("track_inventory")) db.exec("ALTER TABLE catalog_items ADD COLUMN track_inventory TINYINT(1) DEFAULT 1");
    if (!ciCols.includes("is_sold_out")) db.exec("ALTER TABLE catalog_items ADD COLUMN is_sold_out TINYINT(1) DEFAULT 0");
    if (!ciCols.includes("allow_rate_discussion")) db.exec("ALTER TABLE catalog_items ADD COLUMN allow_rate_discussion TINYINT(1) DEFAULT 0");
    if (!ciCols.includes("auto_approve_min_price")) db.exec("ALTER TABLE catalog_items ADD COLUMN auto_approve_min_price DOUBLE NULL");
    if (!ciCols.includes("hard_floor_price")) db.exec("ALTER TABLE catalog_items ADD COLUMN hard_floor_price DOUBLE NULL");
    if (!ciCols.includes("variants_json")) db.exec("ALTER TABLE catalog_items ADD COLUMN variants_json JSON NULL");
    if (!ciCols.includes("active_status")) db.exec("ALTER TABLE catalog_items ADD COLUMN active_status TINYINT(1) DEFAULT 1");
    if (!ciCols.includes("delete_status")) db.exec("ALTER TABLE catalog_items ADD COLUMN delete_status TINYINT(1) DEFAULT 0");
    if (!ciCols.includes("created_by")) db.exec("ALTER TABLE catalog_items ADD COLUMN created_by VARCHAR(64) NULL");
    if (!ciCols.includes("updated_by")) db.exec("ALTER TABLE catalog_items ADD COLUMN updated_by VARCHAR(64) NULL");
    if (!ciCols.includes("master_category_id")) db.exec("ALTER TABLE catalog_items ADD COLUMN master_category_id BIGINT NULL AFTER category_id");
    if (!ciCols.includes("master_unit_id")) db.exec("ALTER TABLE catalog_items ADD COLUMN master_unit_id BIGINT NULL AFTER master_category_id");
    if (!ciCols.includes("master_tax_slab_id")) db.exec("ALTER TABLE catalog_items ADD COLUMN master_tax_slab_id BIGINT NULL AFTER master_unit_id");
    if (!ciCols.includes("master_location_id")) db.exec("ALTER TABLE catalog_items ADD COLUMN master_location_id BIGINT NULL AFTER master_tax_slab_id");
    if (!ciCols.includes("is_tax_inclusive")) db.exec("ALTER TABLE catalog_items ADD COLUMN is_tax_inclusive TINYINT(1) DEFAULT 0");
    if (!ciCols.includes("pricing_mode")) db.exec("ALTER TABLE catalog_items ADD COLUMN pricing_mode VARCHAR(32) NOT NULL DEFAULT 'PER_UNIT_MOQ'");
    if (!ciCols.includes("unit_label")) db.exec("ALTER TABLE catalog_items ADD COLUMN unit_label VARCHAR(40) NULL DEFAULT 'unit'");
    if (!ciCols.includes("min_floor_price")) db.exec("ALTER TABLE catalog_items ADD COLUMN min_floor_price DOUBLE NULL");
    if (!ciCols.includes("max_auto_discount_pct")) db.exec("ALTER TABLE catalog_items ADD COLUMN max_auto_discount_pct DOUBLE NULL DEFAULT 15");
    if (!ciCols.includes("pricing_tiers_json")) db.exec("ALTER TABLE catalog_items ADD COLUMN pricing_tiers_json JSON NULL");
    if (!ciCols.includes("min_order_qty")) db.exec("ALTER TABLE catalog_items ADD COLUMN min_order_qty INT NOT NULL DEFAULT 1");
  } catch (e) {}

  // Ensure room_types has dynamic pricing & rate-negotiation guardrail columns
  try {
    const rtCols = db.prepare("DESCRIBE room_types").all().map(c => c.Field);
    if (!rtCols.includes("pricing_mode")) db.exec("ALTER TABLE room_types ADD COLUMN pricing_mode VARCHAR(32) NOT NULL DEFAULT 'PER_NIGHT'");
    if (!rtCols.includes("unit_label")) db.exec("ALTER TABLE room_types ADD COLUMN unit_label VARCHAR(40) NOT NULL DEFAULT 'night'");
    if (!rtCols.includes("allow_rate_discussion")) db.exec("ALTER TABLE room_types ADD COLUMN allow_rate_discussion TINYINT(1) NOT NULL DEFAULT 1");
    if (!rtCols.includes("min_floor_price")) db.exec("ALTER TABLE room_types ADD COLUMN min_floor_price DOUBLE NULL");
    if (!rtCols.includes("max_auto_discount_pct")) db.exec("ALTER TABLE room_types ADD COLUMN max_auto_discount_pct DOUBLE NOT NULL DEFAULT 15");
    if (!rtCols.includes("pricing_tiers_json")) db.exec("ALTER TABLE room_types ADD COLUMN pricing_tiers_json JSON NULL");
    if (!rtCols.includes("min_order_qty")) db.exec("ALTER TABLE room_types ADD COLUMN min_order_qty INT NOT NULL DEFAULT 1");
  } catch (e) {}

  // Ensure team_members.user_id accepts UUID strings
  try {
    db.exec("ALTER TABLE team_members MODIFY COLUMN user_id VARCHAR(64) NULL");
  } catch (e) {}

  // Ensure inapp_rate_negotiations carries guardrail snapshot & reference metadata
  try {
    const negCols = db.prepare("DESCRIBE inapp_rate_negotiations").all().map(c => c.Field);
    if (!negCols.includes("min_floor_price_snapshot")) db.exec("ALTER TABLE inapp_rate_negotiations ADD COLUMN min_floor_price_snapshot DECIMAL(12,2) NULL AFTER base_unit_price");
    if (!negCols.includes("max_auto_discount_pct_snapshot")) db.exec("ALTER TABLE inapp_rate_negotiations ADD COLUMN max_auto_discount_pct_snapshot DOUBLE NULL AFTER min_floor_price_snapshot");
    if (!negCols.includes("reference_code")) db.exec("ALTER TABLE inapp_rate_negotiations ADD COLUMN reference_code VARCHAR(40) NULL AFTER session_id");
    if (!negCols.includes("source_channel")) db.exec("ALTER TABLE inapp_rate_negotiations ADD COLUMN source_channel VARCHAR(32) NOT NULL DEFAULT 'INAPP_STUDIO' AFTER reference_code");
    if (!negCols.includes("phone")) db.exec("ALTER TABLE inapp_rate_negotiations ADD COLUMN phone VARCHAR(32) NULL AFTER source_channel");
    if (!negCols.includes("room_type_id")) db.exec("ALTER TABLE inapp_rate_negotiations ADD COLUMN room_type_id BIGINT NULL AFTER catalog_item_id");
  } catch (e) {}

  // Ensure unified_order_items has is_tax_inclusive and tax_rate columns
  try {
    const uoiCols = db.prepare("DESCRIBE unified_order_items").all().map(c => c.Field);
    if (!uoiCols.includes("is_tax_inclusive")) db.exec("ALTER TABLE unified_order_items ADD COLUMN is_tax_inclusive TINYINT(1) DEFAULT 0");
    if (!uoiCols.includes("tax_rate")) db.exec("ALTER TABLE unified_order_items ADD COLUMN tax_rate DOUBLE DEFAULT 0");
  } catch (e) {}

  // Ensure catalog_item_media has universal multi-sector columns
  try {
    const cimCols = db.prepare("DESCRIBE catalog_item_media").all().map(c => c.Field);
    if (!cimCols.includes("media_type")) db.exec("ALTER TABLE catalog_item_media ADD COLUMN media_type VARCHAR(32) NOT NULL DEFAULT 'IMAGE' AFTER catalog_item_id");
    if (!cimCols.includes("media_url")) db.exec("ALTER TABLE catalog_item_media ADD COLUMN media_url VARCHAR(512) NULL AFTER media_type");
    if (!cimCols.includes("sort_order")) db.exec("ALTER TABLE catalog_item_media ADD COLUMN sort_order INT DEFAULT 0 AFTER is_primary");
  } catch (e) {}

  // Ensure catalog_availability_slots has universal columns
  try {
    const casCols = db.prepare("DESCRIBE catalog_availability_slots").all().map(c => c.Field);
    if (!casCols.includes("entity_id")) db.exec("ALTER TABLE catalog_availability_slots ADD COLUMN entity_id BIGINT NULL AFTER tenant_id");
    if (!casCols.includes("master_resource_id")) db.exec("ALTER TABLE catalog_availability_slots ADD COLUMN master_resource_id BIGINT NULL AFTER catalog_item_id");
    if (!casCols.includes("start_time")) db.exec("ALTER TABLE catalog_availability_slots ADD COLUMN start_time TIME NULL AFTER slot_date");
    if (!casCols.includes("end_time")) db.exec("ALTER TABLE catalog_availability_slots ADD COLUMN end_time TIME NULL AFTER start_time");
    if (!casCols.includes("is_active")) db.exec("ALTER TABLE catalog_availability_slots ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER is_blocked");
    db.exec("ALTER TABLE catalog_availability_slots MODIFY COLUMN catalog_item_id BIGINT NULL");
  } catch (e) {}

  // Ensure catalog_inventory_holds has hold_token, slot_id, hold_type, customer_phone, customer_name, updated_at
  try {
    const cihCols = db.prepare("DESCRIBE catalog_inventory_holds").all().map(c => c.Field);
    if (!cihCols.includes("slot_id")) db.exec("ALTER TABLE catalog_inventory_holds ADD COLUMN slot_id BIGINT NULL AFTER catalog_item_id");
    if (!cihCols.includes("master_resource_id")) db.exec("ALTER TABLE catalog_inventory_holds ADD COLUMN master_resource_id BIGINT NULL AFTER slot_id");
    if (!cihCols.includes("hold_token")) db.exec("ALTER TABLE catalog_inventory_holds ADD COLUMN hold_token VARCHAR(128) NULL AFTER slot_id");
    if (!cihCols.includes("hold_type")) db.exec("ALTER TABLE catalog_inventory_holds ADD COLUMN hold_type VARCHAR(32) NOT NULL DEFAULT 'ITEM_STOCK' AFTER hold_token");
    if (!cihCols.includes("customer_phone")) db.exec("ALTER TABLE catalog_inventory_holds ADD COLUMN customer_phone VARCHAR(32) NULL AFTER quantity");
    if (!cihCols.includes("customer_name")) db.exec("ALTER TABLE catalog_inventory_holds ADD COLUMN customer_name VARCHAR(128) NULL AFTER customer_phone");
    if (!cihCols.includes("updated_at")) db.exec("ALTER TABLE catalog_inventory_holds ADD COLUMN updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
  } catch (e) {}

  // Ensure catalog_addon_groups has entity_id, catalog_item_id, title, code, sort_order
  try {
    const cagCols = db.prepare("DESCRIBE catalog_addon_groups").all().map(c => c.Field);
    if (!cagCols.includes("entity_id")) db.exec("ALTER TABLE catalog_addon_groups ADD COLUMN entity_id BIGINT NULL AFTER tenant_id");
    if (!cagCols.includes("catalog_item_id")) db.exec("ALTER TABLE catalog_addon_groups ADD COLUMN catalog_item_id BIGINT NULL AFTER entity_id");
    if (!cagCols.includes("master_category_id")) db.exec("ALTER TABLE catalog_addon_groups ADD COLUMN master_category_id BIGINT NULL AFTER catalog_item_id");
    if (!cagCols.includes("title")) db.exec("ALTER TABLE catalog_addon_groups ADD COLUMN title VARCHAR(128) NULL AFTER name");
    if (!cagCols.includes("code")) db.exec("ALTER TABLE catalog_addon_groups ADD COLUMN code VARCHAR(64) NULL AFTER title");
    if (!cagCols.includes("sort_order")) db.exec("ALTER TABLE catalog_addon_groups ADD COLUMN sort_order INT DEFAULT 0 AFTER is_upsell_featured");
  } catch (e) {}

  // Ensure catalog_addons has is_default, max_quantity, sort_order, master_tax_slab_id
  try {
    const caCols = db.prepare("DESCRIBE catalog_addons").all().map(c => c.Field);
    if (!caCols.includes("master_tax_slab_id")) db.exec("ALTER TABLE catalog_addons ADD COLUMN master_tax_slab_id BIGINT NULL AFTER group_id");
    if (!caCols.includes("is_default")) db.exec("ALTER TABLE catalog_addons ADD COLUMN is_default TINYINT(1) DEFAULT 0 AFTER stock_qty");
    if (!caCols.includes("max_quantity")) db.exec("ALTER TABLE catalog_addons ADD COLUMN max_quantity INT DEFAULT 10 AFTER is_default");
    if (!caCols.includes("sort_order")) db.exec("ALTER TABLE catalog_addons ADD COLUMN sort_order INT DEFAULT 0 AFTER is_available");
  } catch (e) {}

  // Ensure catalog_pricing_rules has entity_id, catalog_item_id, master_category_id, title, discount_mode, discount_value, criteria_json, start_date, end_date, is_active
  try {
    const cprCols = db.prepare("DESCRIBE catalog_pricing_rules").all().map(c => c.Field);
    if (!cprCols.includes("entity_id")) db.exec("ALTER TABLE catalog_pricing_rules ADD COLUMN entity_id BIGINT NULL AFTER tenant_id");
    if (!cprCols.includes("catalog_item_id")) db.exec("ALTER TABLE catalog_pricing_rules ADD COLUMN catalog_item_id BIGINT NULL AFTER entity_id");
    if (!cprCols.includes("master_category_id")) db.exec("ALTER TABLE catalog_pricing_rules ADD COLUMN master_category_id BIGINT NULL AFTER catalog_item_id");
    if (!cprCols.includes("title")) db.exec("ALTER TABLE catalog_pricing_rules ADD COLUMN title VARCHAR(128) NULL AFTER name");
    if (!cprCols.includes("discount_mode")) db.exec("ALTER TABLE catalog_pricing_rules ADD COLUMN discount_mode VARCHAR(32) DEFAULT 'PERCENTAGE' AFTER rule_type");
    if (!cprCols.includes("discount_value")) db.exec("ALTER TABLE catalog_pricing_rules ADD COLUMN discount_value DOUBLE DEFAULT 0 AFTER discount_mode");
    if (!cprCols.includes("criteria_json")) db.exec("ALTER TABLE catalog_pricing_rules ADD COLUMN criteria_json JSON NULL AFTER days_of_week_json");
    if (!cprCols.includes("start_date")) db.exec("ALTER TABLE catalog_pricing_rules ADD COLUMN start_date DATE NULL AFTER date_to");
    if (!cprCols.includes("end_date")) db.exec("ALTER TABLE catalog_pricing_rules ADD COLUMN end_date DATE NULL AFTER start_date");
    if (!cprCols.includes("is_active")) db.exec("ALTER TABLE catalog_pricing_rules ADD COLUMN is_active TINYINT(1) DEFAULT 1 AFTER priority");
  } catch (e) {}

  // Ensure master_payment_modes has deposit_type and deposit_value
  try {
    const pmCols = db.prepare("DESCRIBE master_payment_modes").all().map(c => c.Field);
    if (!pmCols.includes("deposit_type")) {
      db.exec("ALTER TABLE master_payment_modes ADD COLUMN deposit_type VARCHAR(24) NOT NULL DEFAULT 'FULL' AFTER is_online");
    }
    if (!pmCols.includes("deposit_value")) {
      db.exec("ALTER TABLE master_payment_modes ADD COLUMN deposit_value DOUBLE NOT NULL DEFAULT 100 AFTER deposit_type");
    }
  } catch (e) {}

  // Ensure inapp_sessions has flow_session_id and Layer 1 coordination columns
  try {
    const isCols = db.prepare("DESCRIBE inapp_sessions").all().map(c => c.Field);
    if (!isCols.includes("flow_session_id")) {
      db.exec("ALTER TABLE inapp_sessions ADD COLUMN flow_session_id BIGINT NULL AFTER experience_id");
    }
    if (!isCols.includes("channel_owner")) {
      db.exec("ALTER TABLE inapp_sessions ADD COLUMN channel_owner VARCHAR(24) NOT NULL DEFAULT 'SURVYA' AFTER status");
    }
    if (!isCols.includes("optimistic_lock_version")) {
      db.exec("ALTER TABLE inapp_sessions ADD COLUMN optimistic_lock_version INT NOT NULL DEFAULT 1 AFTER channel_owner");
    }
    if (!isCols.includes("demo_mode")) {
      db.exec("ALTER TABLE inapp_sessions ADD COLUMN demo_mode TINYINT(1) NOT NULL DEFAULT 0 AFTER optimistic_lock_version");
    }
    if (!isCols.includes("goal_status")) {
      db.exec("ALTER TABLE inapp_sessions ADD COLUMN goal_status VARCHAR(32) NOT NULL DEFAULT 'PENDING' AFTER demo_mode");
    }
    if (!isCols.includes("experience_version_id")) {
      db.exec("ALTER TABLE inapp_sessions ADD COLUMN experience_version_id BIGINT NULL AFTER goal_status");
    }
    if (!isCols.includes("experience_version_number")) {
      db.exec("ALTER TABLE inapp_sessions ADD COLUMN experience_version_number INT NULL AFTER experience_version_id");
    }
    if (!isCols.includes("transcript_json")) {
      db.exec("ALTER TABLE inapp_sessions ADD COLUMN transcript_json LONGTEXT NULL AFTER state_data_json");
    }
  } catch (e) {}

  // Ensure inapp_experiences has Layer 2+ Studio mode, goal & versioning metadata
  try {
    const ieCols = db.prepare("DESCRIBE inapp_experiences").all().map(c => c.Field);
    if (!ieCols.includes("studio_mode")) {
      db.exec("ALTER TABLE inapp_experiences ADD COLUMN studio_mode VARCHAR(24) NOT NULL DEFAULT 'GUIDED' AFTER domain_type");
    }
    if (!ieCols.includes("goal_type")) {
      db.exec("ALTER TABLE inapp_experiences ADD COLUMN goal_type VARCHAR(64) NOT NULL DEFAULT 'LEAD_QUALIFICATION' AFTER studio_mode");
    }
    if (!ieCols.includes("goal_config_json")) {
      db.exec("ALTER TABLE inapp_experiences ADD COLUMN goal_config_json LONGTEXT NULL AFTER goal_type");
    }
    if (!ieCols.includes("initial_reply_config_json")) {
      db.exec("ALTER TABLE inapp_experiences ADD COLUMN initial_reply_config_json LONGTEXT NULL AFTER goal_config_json");
    }
    if (!ieCols.includes("published_version_id")) {
      db.exec("ALTER TABLE inapp_experiences ADD COLUMN published_version_id BIGINT NULL AFTER status");
    }
    if (!ieCols.includes("published_version_number")) {
      db.exec("ALTER TABLE inapp_experiences ADD COLUMN published_version_number INT NULL AFTER published_version_id");
    }
    if (!ieCols.includes("approval_required")) {
      db.exec("ALTER TABLE inapp_experiences ADD COLUMN approval_required TINYINT(1) NOT NULL DEFAULT 0 AFTER published_version_number");
    }
    if (!ieCols.includes("approval_state")) {
      db.exec("ALTER TABLE inapp_experiences ADD COLUMN approval_state VARCHAR(32) NOT NULL DEFAULT 'NOT_REQUIRED' AFTER approval_required");
    }
  } catch (e) {}

  // Ensure chat_links can bind directly to a Studio experience
  try {
    const clCols = db.prepare("DESCRIBE chat_links").all().map(c => c.Field);
    if (!clCols.includes("experience_id")) {
      db.exec("ALTER TABLE chat_links ADD COLUMN experience_id BIGINT NULL AFTER flow_id");
    }
  } catch (e) {}

  // Ensure tenants table tracks selected primary_domain and allowed_domains_json according to plan
  try {
    const tCols = db.prepare("DESCRIBE tenants").all().map(c => c.Field);
    if (!tCols.includes("primary_domain")) {
      db.exec("ALTER TABLE tenants ADD COLUMN primary_domain VARCHAR(64) NOT NULL DEFAULT 'HOSPITALITY' AFTER plan_code");
    }
    if (!tCols.includes("allowed_domains_json")) {
      db.exec("ALTER TABLE tenants ADD COLUMN allowed_domains_json JSON NULL AFTER primary_domain");
    }
  } catch (e) {}

  // Ensure room_inventory_daily has UNIQUE (room_type_id, inventory_date) and remove any pre-existing duplicate rows
  try {
    const dupes = db.prepare(`
      SELECT room_type_id, inventory_date, MAX(id) as keep_id, COUNT(*) as c
      FROM room_inventory_daily
      GROUP BY room_type_id, inventory_date
      HAVING c > 1
    `).all();
    for (const d of dupes) {
      db.prepare(`
        DELETE FROM room_inventory_daily
        WHERE room_type_id = ? AND inventory_date = ? AND id != ?
      `).run(d.room_type_id, d.inventory_date, d.keep_id);
    }
    const idxRows = db.prepare("SHOW INDEX FROM room_inventory_daily WHERE Key_name = 'idx_room_inventory_daily'").all();
    if (idxRows.length > 0 && Number(idxRows[0].Non_unique) === 1) {
      db.exec("DROP INDEX idx_room_inventory_daily ON room_inventory_daily");
    }
    const uniqRows = db.prepare("SHOW INDEX FROM room_inventory_daily WHERE Key_name = 'idx_room_inventory_daily'").all();
    if (uniqRows.length === 0) {
      db.exec("CREATE UNIQUE INDEX idx_room_inventory_daily ON room_inventory_daily (room_type_id, inventory_date)");
    }
  } catch (e) {}

  // Ensure ai_interaction_logs has per-tenant token metering and guardrail audit columns
  try {
    const aiLogCols = db.prepare("DESCRIBE ai_interaction_logs").all().map(c => c.Field);
    if (!aiLogCols.includes("tokens_prompt")) {
      db.exec("ALTER TABLE ai_interaction_logs ADD COLUMN tokens_prompt INT NOT NULL DEFAULT 0 AFTER latency_ms");
    }
    if (!aiLogCols.includes("tokens_completion")) {
      db.exec("ALTER TABLE ai_interaction_logs ADD COLUMN tokens_completion INT NOT NULL DEFAULT 0 AFTER tokens_prompt");
    }
    if (!aiLogCols.includes("tokens_total")) {
      db.exec("ALTER TABLE ai_interaction_logs ADD COLUMN tokens_total INT NOT NULL DEFAULT 0 AFTER tokens_completion");
    }
    if (!aiLogCols.includes("estimated_cost_inr")) {
      db.exec("ALTER TABLE ai_interaction_logs ADD COLUMN estimated_cost_inr DOUBLE NOT NULL DEFAULT 0 AFTER tokens_total");
    }
    if (!aiLogCols.includes("blocked_reason")) {
      db.exec("ALTER TABLE ai_interaction_logs ADD COLUMN blocked_reason VARCHAR(64) NULL AFTER estimated_cost_inr");
    }
  } catch (e) {}

  // BUG-P3-02 FIX + Lifecycle Re-attach Support:
  // Clean up redundant active WABA duplicate rows belonging to the same tenant and enforce
  // uniqueness ONLY across active non-deleted lines (via active_phone_number_id generated column),
  // so soft-removed lines never block re-attaching the exact same phone_number_id later.
  try {
    const wabaCols = db.prepare("DESCRIBE waba_phone_numbers").all().map(c => c.Field);
    if (!wabaCols.includes("active_phone_number_id")) {
      db.exec("ALTER TABLE waba_phone_numbers ADD COLUMN active_phone_number_id VARCHAR(255) GENERATED ALWAYS AS (CASE WHEN COALESCE(delete_status, 0) = 0 AND deleted_at IS NULL THEN phone_number_id ELSE NULL END) STORED AFTER phone_number_id");
    }
    const legacyUniq = db.prepare("SHOW INDEX FROM waba_phone_numbers WHERE Key_name = 'uniq_waba_phone_number_id'").all();
    if (legacyUniq.length > 0) {
      db.exec("DROP INDEX uniq_waba_phone_number_id ON waba_phone_numbers");
    }

    const dupPhones = db.prepare(`
      SELECT phone_number_id, COUNT(*) as cnt, COUNT(DISTINCT tenant_id) as tenant_cnt, MIN(id) as keep_id
      FROM waba_phone_numbers
      WHERE phone_number_id IS NOT NULL AND phone_number_id != '' AND COALESCE(delete_status, 0) = 0 AND deleted_at IS NULL
      GROUP BY phone_number_id
      HAVING cnt > 1
    `).all();
    for (const dp of dupPhones) {
      if (Number(dp.tenant_cnt) === 1) {
        db.prepare(`
          UPDATE waba_phone_numbers
          SET delete_status = 1, active_status = 0, is_active = 0, status = 'REMOVED', deleted_at = UTC_TIMESTAMP(), updated_at = UTC_TIMESTAMP()
          WHERE phone_number_id = ? AND tenant_id = (
            SELECT t_id FROM (SELECT tenant_id as t_id FROM waba_phone_numbers WHERE id = ?) as tmp
          ) AND id != ? AND COALESCE(delete_status, 0) = 0
        `).run(dp.phone_number_id, dp.keep_id, dp.keep_id);
      }
    }
    const activeDupCount = Number(db.prepare(`
      SELECT COUNT(*) as c FROM (
        SELECT active_phone_number_id FROM waba_phone_numbers
        WHERE active_phone_number_id IS NOT NULL AND active_phone_number_id != ''
        GROUP BY active_phone_number_id HAVING COUNT(*) > 1
      ) as dups
    `).get()?.c || 0);
    if (activeDupCount === 0) {
      const uniqActive = db.prepare("SHOW INDEX FROM waba_phone_numbers WHERE Key_name = 'uniq_waba_active_phone_number_id'").all();
      if (uniqActive.length === 0) {
        db.exec("CREATE UNIQUE INDEX uniq_waba_active_phone_number_id ON waba_phone_numbers (active_phone_number_id)");
      }
    }
  } catch (e) {}

  // E-Commerce & ERP Phase 1 Extensions: Safe additive columns on shared core tables
  const ensureColumn = (tableName, colsSet, colName, colDef) => {
    if (!colsSet.has(colName)) {
      db.exec(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${colName}\` ${colDef}`);
    }
  };

  try {
    const tumCols = new Set(db.prepare("DESCRIBE tenant_user_memberships").all().map(c => c.Field));
    ensureColumn("tenant_user_memberships", tumCols, "role_permissions_json", "JSON NULL AFTER role");
    ensureColumn("tenant_user_memberships", tumCols, "attributes_json", "JSON NULL AFTER role_permissions_json");
  } catch (e) {}

  try {
    const ciEcomCols = new Set(db.prepare("DESCRIBE catalog_items").all().map(c => c.Field));
    ensureColumn("catalog_items", ciEcomCols, "brand", "VARCHAR(120) NULL");
    ensureColumn("catalog_items", ciEcomCols, "cost_price", "DOUBLE NOT NULL DEFAULT 0");
    ensureColumn("catalog_items", ciEcomCols, "mrp_price", "DOUBLE NULL");
    ensureColumn("catalog_items", ciEcomCols, "reorder_point", "INT NOT NULL DEFAULT 5");
    ensureColumn("catalog_items", ciEcomCols, "reorder_qty", "INT NOT NULL DEFAULT 20");
    ensureColumn("catalog_items", ciEcomCols, "dimensions_json", "JSON NULL");
    ensureColumn("catalog_items", ciEcomCols, "shipping_class", "VARCHAR(32) NOT NULL DEFAULT 'STANDARD'");
    ensureColumn("catalog_items", ciEcomCols, "has_variants", "TINYINT(1) NOT NULL DEFAULT 0");
    ensureColumn("catalog_items", ciEcomCols, "is_returnable", "TINYINT(1) NOT NULL DEFAULT 1");
    ensureColumn("catalog_items", ciEcomCols, "return_window_days", "INT NULL");
  } catch (e) {}

  try {
    const cihEcomCols = new Set(db.prepare("DESCRIBE catalog_inventory_holds").all().map(c => c.Field));
    if (cihEcomCols.has("session_ref")) {
      try { db.exec("ALTER TABLE catalog_inventory_holds MODIFY COLUMN session_ref VARCHAR(128) NULL DEFAULT NULL"); } catch (_) {}
    }
    ensureColumn("catalog_inventory_holds", cihEcomCols, "variant_id", "BIGINT NULL AFTER catalog_item_id");
    ensureColumn("catalog_inventory_holds", cihEcomCols, "warehouse_id", "BIGINT NULL AFTER variant_id");
    ensureColumn("catalog_inventory_holds", cihEcomCols, "cart_id", "BIGINT NULL AFTER warehouse_id");
  } catch (e) {}

  try {
    const utxnCols = new Set(db.prepare("DESCRIBE universal_transactions").all().map(c => c.Field));
    ensureColumn("universal_transactions", utxnCols, "store_id", "BIGINT NULL AFTER tenant_id");
    ensureColumn("universal_transactions", utxnCols, "warehouse_id", "BIGINT NULL AFTER store_id");
    ensureColumn("universal_transactions", utxnCols, "order_source", "VARCHAR(32) NULL AFTER source_channel");
    ensureColumn("universal_transactions", utxnCols, "delivery_type", "VARCHAR(24) NOT NULL DEFAULT 'SHIPPING'");
    ensureColumn("universal_transactions", utxnCols, "shipping_address_json", "JSON NULL");
    ensureColumn("universal_transactions", utxnCols, "billing_address_json", "JSON NULL");
    ensureColumn("universal_transactions", utxnCols, "shipping_fee", "DOUBLE NOT NULL DEFAULT 0");
    ensureColumn("universal_transactions", utxnCols, "cod_fee", "DOUBLE NOT NULL DEFAULT 0");
    ensureColumn("universal_transactions", utxnCols, "coupon_code", "VARCHAR(64) NULL");
    ensureColumn("universal_transactions", utxnCols, "cgst_total", "DOUBLE NOT NULL DEFAULT 0");
    ensureColumn("universal_transactions", utxnCols, "sgst_total", "DOUBLE NOT NULL DEFAULT 0");
    ensureColumn("universal_transactions", utxnCols, "igst_total", "DOUBLE NOT NULL DEFAULT 0");
    ensureColumn("universal_transactions", utxnCols, "cogs_total", "DOUBLE NOT NULL DEFAULT 0");
    ensureColumn("universal_transactions", utxnCols, "fulfillment_stage", "VARCHAR(32) NULL AFTER fulfillment_status");
    ensureColumn("universal_transactions", utxnCols, "attribution_json", "JSON NULL");
    ensureColumn("universal_transactions", utxnCols, "utm_source", "VARCHAR(128) NULL");
    ensureColumn("universal_transactions", utxnCols, "utm_medium", "VARCHAR(128) NULL");
    ensureColumn("universal_transactions", utxnCols, "utm_campaign", "VARCHAR(128) NULL");
    ensureColumn("universal_transactions", utxnCols, "utm_content", "VARCHAR(128) NULL");
  } catch (e) {}

  try {
    const utxniCols = new Set(db.prepare("DESCRIBE universal_transaction_items").all().map(c => c.Field));
    ensureColumn("universal_transaction_items", utxniCols, "variant_id", "BIGINT NULL AFTER catalog_item_id");
    ensureColumn("universal_transaction_items", utxniCols, "variant_sku", "VARCHAR(96) NULL AFTER variant_id");
    ensureColumn("universal_transaction_items", utxniCols, "unit_cost_cogs", "DOUBLE NOT NULL DEFAULT 0");
    ensureColumn("universal_transaction_items", utxniCols, "hsn_sac_code", "VARCHAR(32) NULL");
    ensureColumn("universal_transaction_items", utxniCols, "discount_amount", "DOUBLE NOT NULL DEFAULT 0");
    ensureColumn("universal_transaction_items", utxniCols, "cgst_amount", "DOUBLE NOT NULL DEFAULT 0");
    ensureColumn("universal_transaction_items", utxniCols, "sgst_amount", "DOUBLE NOT NULL DEFAULT 0");
    ensureColumn("universal_transaction_items", utxniCols, "igst_amount", "DOUBLE NOT NULL DEFAULT 0");
    ensureColumn("universal_transaction_items", utxniCols, "fulfilled_qty", "INT NOT NULL DEFAULT 0");
    ensureColumn("universal_transaction_items", utxniCols, "returned_qty", "INT NOT NULL DEFAULT 0");
  } catch (e) {}

  try {
    const esCols = new Set(db.prepare("DESCRIBE ecom_stores").all().map(c => c.Field));
    ensureColumn("ecom_stores", esCols, "logo_url", "VARCHAR(512) NULL AFTER support_email");
    ensureColumn("ecom_stores", esCols, "banner_url", "VARCHAR(512) NULL AFTER logo_url");
    ensureColumn("ecom_stores", esCols, "brand_color", "VARCHAR(24) NOT NULL DEFAULT '#0F766E' AFTER banner_url");
  } catch (e) {}

  // MVP 6.1 Contacts CRM extensions (tags, custom_attributes, first/last touch UTMs, opt_out_status)
  try {
    const cCols = new Set(db.prepare("DESCRIBE contacts").all().map(c => c.Field));
    ensureColumn("contacts", cCols, "tags_json", "JSON NULL");
    ensureColumn("contacts", cCols, "custom_attributes", "JSON NULL");
    ensureColumn("contacts", cCols, "utm_source", "VARCHAR(128) NULL");
    ensureColumn("contacts", cCols, "utm_medium", "VARCHAR(128) NULL");
    ensureColumn("contacts", cCols, "utm_campaign", "VARCHAR(128) NULL");
    ensureColumn("contacts", cCols, "utm_content", "VARCHAR(128) NULL");
    ensureColumn("contacts", cCols, "cta_id", "VARCHAR(128) NULL");
    ensureColumn("contacts", cCols, "referrer_url", "VARCHAR(512) NULL");
    ensureColumn("contacts", cCols, "first_touch_json", "JSON NULL");
    ensureColumn("contacts", cCols, "last_touch_json", "JSON NULL");
    ensureColumn("contacts", cCols, "opt_out_status", "TINYINT(1) NOT NULL DEFAULT 0");
  } catch (e) {}

  // Tenant-scoped suppressions
  try {
    const supCols = new Set(db.prepare("DESCRIBE contact_suppressions").all().map(c => c.Field));
    ensureColumn("contact_suppressions", supCols, "tenant_id", "BIGINT NOT NULL DEFAULT 1 AFTER id");
  } catch (e) {}

  // Enquiry attribution & response SLA extensions
  try {
    const beCols = new Set(db.prepare("DESCRIBE booking_enquiries").all().map(c => c.Field));
    ensureColumn("booking_enquiries", beCols, "utm_source", "VARCHAR(128) NULL");
    ensureColumn("booking_enquiries", beCols, "utm_medium", "VARCHAR(128) NULL");
    ensureColumn("booking_enquiries", beCols, "utm_campaign", "VARCHAR(128) NULL");
    ensureColumn("booking_enquiries", beCols, "utm_content", "VARCHAR(128) NULL");
    ensureColumn("booking_enquiries", beCols, "cta_id", "VARCHAR(128) NULL");
    ensureColumn("booking_enquiries", beCols, "referrer_url", "VARCHAR(512) NULL");
    ensureColumn("booking_enquiries", beCols, "source_channel", "VARCHAR(48) NULL");
    ensureColumn("booking_enquiries", beCols, "form_submission_id", "BIGINT NULL");
    ensureColumn("booking_enquiries", beCols, "first_response_at", "DATETIME NULL");
  } catch (e) {}

  // Quote versioning extensions
  try {
    const qCols = new Set(db.prepare("DESCRIBE quotes").all().map(c => c.Field));
    ensureColumn("quotes", qCols, "version_number", "INT NOT NULL DEFAULT 1 AFTER quote_number");
    ensureColumn("quotes", qCols, "parent_quote_id", "BIGINT NULL AFTER version_number");
    ensureColumn("quotes", qCols, "is_latest", "TINYINT(1) NOT NULL DEFAULT 1 AFTER parent_quote_id");
    ensureColumn("quotes", qCols, "discount_amount", "DOUBLE NOT NULL DEFAULT 0 AFTER tax_total");
  } catch (e) {}

  // Immutable audit_logs extended columns
  try {
    const alCols = new Set(db.prepare("DESCRIBE audit_logs").all().map(c => c.Field));
    ensureColumn("audit_logs", alCols, "entity_type", "VARCHAR(64) NULL AFTER target_id");
    ensureColumn("audit_logs", alCols, "entity_id", "VARCHAR(128) NULL AFTER entity_type");
    ensureColumn("audit_logs", alCols, "resource", "VARCHAR(64) NULL AFTER entity_id");
    ensureColumn("audit_logs", alCols, "resource_id", "VARCHAR(128) NULL AFTER resource");
    ensureColumn("audit_logs", alCols, "decision", "VARCHAR(16) NULL AFTER details");
    ensureColumn("audit_logs", alCols, "matched_policy_id", "BIGINT NULL AFTER decision");
    ensureColumn("audit_logs", alCols, "reason", "VARCHAR(255) NULL AFTER matched_policy_id");
    ensureColumn("audit_logs", alCols, "metadata_json", "JSON NULL AFTER reason");
  } catch (e) {}

  // Customer replies status/error tracking
  try {
    const crCols = new Set(db.prepare("DESCRIBE customer_replies").all().map(c => c.Field));
    ensureColumn("customer_replies", crCols, "error_code", "VARCHAR(64) NULL");
    ensureColumn("customer_replies", crCols, "error_reason", "VARCHAR(255) NULL");
  } catch (e) {}

  // CRM records notes & UTM extensions
  try {
    const recCols = new Set(db.prepare("DESCRIBE crm_records").all().map(c => c.Field));
    ensureColumn("crm_records", recCols, "notes", "LONGTEXT NULL");
    ensureColumn("crm_records", recCols, "utm_source", "VARCHAR(128) NULL");
    ensureColumn("crm_records", recCols, "utm_medium", "VARCHAR(128) NULL");
    ensureColumn("crm_records", recCols, "utm_campaign", "VARCHAR(128) NULL");
    ensureColumn("crm_records", recCols, "utm_content", "VARCHAR(128) NULL");
    ensureColumn("crm_records", recCols, "cta_id", "VARCHAR(128) NULL");
    ensureColumn("crm_records", recCols, "referrer_url", "VARCHAR(512) NULL");
  } catch (e) {}

  // GBP Growth Kit: inapp_sessions & ecom_store_events UTM columns
  try {
    const sessUtmCols = new Set(db.prepare("DESCRIBE inapp_sessions").all().map(c => c.Field));
    ensureColumn("inapp_sessions", sessUtmCols, "utm_source", "VARCHAR(128) NULL");
    ensureColumn("inapp_sessions", sessUtmCols, "utm_medium", "VARCHAR(128) NULL");
    ensureColumn("inapp_sessions", sessUtmCols, "utm_campaign", "VARCHAR(128) NULL");
    ensureColumn("inapp_sessions", sessUtmCols, "utm_content", "VARCHAR(128) NULL");
  } catch (e) {}
  try {
    const eseCols = new Set(db.prepare("DESCRIBE ecom_store_events").all().map(c => c.Field));
    ensureColumn("ecom_store_events", eseCols, "utm_medium", "VARCHAR(128) NULL AFTER utm_source");
  } catch (e) {}

  // Chat links optional standalone form reference
  try {
    const clCols = new Set(db.prepare("DESCRIBE chat_links").all().map(c => c.Field));
    ensureColumn("chat_links", clCols, "form_id", "BIGINT NULL AFTER experience_id");
  } catch (e) {}

  // Tenants onboarding lifecycle & primary contact metadata
  try {
    const tenantOnbCols = new Set(db.prepare("DESCRIBE tenants").all().map(c => c.Field));
    ensureColumn("tenants", tenantOnbCols, "onboarding_status", "VARCHAR(48) NOT NULL DEFAULT 'NOT_STARTED'");
    ensureColumn("tenants", tenantOnbCols, "onboarding_updated_at", "DATETIME NULL");
    ensureColumn("tenants", tenantOnbCols, "primary_contact_phone", "VARCHAR(32) NULL");
    ensureColumn("tenants", tenantOnbCols, "primary_contact_email", "VARCHAR(160) NULL");
  } catch (e) {}

  // E-Commerce store onboarding draft protection
  try {
    const esCols = new Set(db.prepare("DESCRIBE ecom_stores").all().map(c => c.Field));
    ensureColumn("ecom_stores", esCols, "onboarding_status", "VARCHAR(32) NOT NULL DEFAULT 'ACTIVE'");
    ensureColumn("ecom_stores", esCols, "storefront_experience_id", "BIGINT NULL");
  } catch (e) {}
}

function seedDefaults(db, config) {
  // 1. Settings
  try {
    const getSetting = db.prepare("SELECT value FROM settings WHERE key = ?");
    const setSetting = db.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)");

    const defaults = [
      ["WHATSAPP_API_TOKEN", config.WHATSAPP_API_TOKEN || ""],
      ["WHATSAPP_PHONE_NUMBER_ID", config.WHATSAPP_PHONE_NUMBER_ID || ""],
      ["DEFAULT_COUNTRY_CODE", config.DEFAULT_COUNTRY_CODE || "91"],
      ["BROADCAST_DELAY_MS", String(config.BROADCAST_DELAY_MS || 250)],
      ["WHATSAPP_TEMPLATE_ID", config.WHATSAPP_TEMPLATE_ID || ""],
      ["DEFAULT_TEMPLATE_NAME", config.DEFAULT_TEMPLATE_NAME || "kt_restaurant_invitation"],
      ["DEFAULT_TEMPLATE_LANG", config.DEFAULT_TEMPLATE_LANG || "en"],
      ["WEBHOOK_VERIFY_TOKEN", config.WEBHOOK_VERIFY_TOKEN || ("wb_verify_" + crypto.randomBytes(16).toString("hex"))],
      ["AUTO_REPLY_ENABLED", "true"],
      ["AUTO_REPLY_MODE", "ONCE_PER_CONTACT"],
      ["AUTO_REPLY_MESSAGE", "Hi {{name}}, thank you for reaching out to KonkanTrip! We have received your message and our team will get back to you shortly."],
      ["BOOKING_AUTOMATION_ENABLED", "true"],
      ["PRE_CHECKIN_OFFSET_DAYS", "1"],
      ["PRE_CHECKIN_TEMPLATE", "kt_best_route_to_property"],
      ["CHECKOUT_TEMPLATE", "kt_checkout_belongings_reminder"],
      ["WHATSAPP_FLOWS_ENABLED", "false"]
    ];

    for (const [k, v] of defaults) {
      if (!getSetting.get(k)) {
        setSetting.run(k, v);
      }
    }

    // Sync live Meta credentials from .env if DB has placeholder or short test token
    const dbToken = getSetting.get("WHATSAPP_API_TOKEN")?.value;
    if (config.WHATSAPP_API_TOKEN && config.WHATSAPP_API_TOKEN.length > 50) {
      if (!dbToken || dbToken.length < 50 || dbToken.includes("placeholder") || dbToken.startsWith("EAAX_")) {
        setSetting.run("WHATSAPP_API_TOKEN", config.WHATSAPP_API_TOKEN);
      }
    }

    if (config.WHATSAPP_PHONE_NUMBER_ID) {
      const dbPhoneId = getSetting.get("WHATSAPP_PHONE_NUMBER_ID")?.value;
      if (!dbPhoneId || dbPhoneId === "your_phone_number_id") {
        setSetting.run("WHATSAPP_PHONE_NUMBER_ID", config.WHATSAPP_PHONE_NUMBER_ID);
      }
      try {
        db.prepare("UPDATE waba_phone_numbers SET is_default = 1 WHERE phone_number_id = ?").run(config.WHATSAPP_PHONE_NUMBER_ID);
      } catch (e) {}
    }
  } catch (e) {}

  // 2. Default Meta Templates
  try {
    const templateCount = db.prepare("SELECT COUNT(*) as count FROM templates").get()?.count || 0;
    if (templateCount === 0) {
      const insertTpl = db.prepare(`
        INSERT INTO templates (
          id, name, meta_id, language, category, status, parameter_format,
          body_text, variables, components, buttons
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      insertTpl.run(
        "1059862786867912",
        "kt_invitation_",
        "1059862786867912",
        "en",
        "MARKETING",
        "APPROVED",
        "POSITIONAL",
        "Hi *{{1}}*,\n\nKonkanTrip is inviting *{{2}}* to join our restaurant partner network.\n\nCreate your partner profile and start receiving customer opportunities through KonkanTrip.\n\nComplete your registration here: {{3}}\n\nRegards,\nKonkanTrip Partner Team",
        JSON.stringify([
          { key: "1", label: "{{1}}", example: "Shivam khomane" },
          { key: "2", label: "{{2}}", example: "Konkan Trip Beach Resort" },
          { key: "3", label: "{{3}}", example: "https://konkantrip.com/partner" }
        ]),
        JSON.stringify([]),
        JSON.stringify([])
      );

      insertTpl.run(
        "1757343188867100",
        "kt_restaurant_invitation",
        "1757343188867100",
        "en",
        "MARKETING",
        "APPROVED",
        "NAMED",
        "Hi *{{name}}*,\n\nKonkanTrip is inviting *{{restaurant}}* to join our restaurant partner network.\n\nCreate your partner profile and start receiving customer opportunities through KonkanTrip.\n\nComplete your registration here: {{link}}\n\nRegards,\nKonkanTrip Partner Team",
        JSON.stringify([
          { key: "name", label: "{{name}}", example: "Shivam khomane" },
          { key: "restaurant", label: "{{restaurant}}", example: "Konkan Trip Beach Resort" },
          { key: "link", label: "{{link}}", example: "https://konkantrip.com/partner" }
        ]),
        JSON.stringify([]),
        JSON.stringify([
          { type: "URL", text: "Register Now", url: "https://konkantrip.com/" }
        ])
      );

      insertTpl.run(
        "konkantrip_auth",
        "konkantrip_auth",
        "konkantrip_auth",
        "en_US",
        "AUTHENTICATION",
        "APPROVED",
        "POSITIONAL",
        "Your KonkanTrip verification code is *{{1}}*. Do not share this code with anyone.",
        JSON.stringify([
          { key: "1", label: "{{1}}", example: "492018" }
        ]),
        JSON.stringify([]),
        JSON.stringify([
          { type: "OTP", text: "Copy Code" }
        ])
      );
    }
  } catch (e) {}

  // 3. Default Starter WhatsApp Flows
  try {
    const flowCount = db.prepare("SELECT COUNT(*) as count FROM whatsapp_flows").get()?.count || 0;
    if (flowCount === 0 && seedHooks.size > 0) {
      // Starter flow templates & seeds are invoked via registered module seedHooks below
    }
  } catch (e) {}

  // 4. Default Tenant & Property
  try {
    const tenantCount = db.prepare("SELECT COUNT(*) as count FROM tenants").get()?.count || 0;
    if (tenantCount === 0) {
      db.prepare(`
        INSERT INTO tenants (id, name, slug, status, timezone, created_at)
        VALUES (1, 'KonkanTrip Beach Resort', 'konkantrip', 'ACTIVE', 'Asia/Kolkata', CURRENT_TIMESTAMP)
      `).run();
    }

    const propCount = db.prepare("SELECT COUNT(*) as count FROM properties").get()?.count || 0;
    if (propCount === 0) {
      db.prepare(`
        INSERT INTO properties (
          id, tenant_id, name, city, timezone, inventory_mode, status,
          description, property_type, phone, email, website, address,
          district, state, postal_code, publication_status, created_at
        ) VALUES (
          1, 1, 'KonkanTrip Beach Resort & Spa', 'Alibaug, Maharashtra', 'Asia/Kolkata', 'MANUAL', 'ACTIVE',
          'Premier seaside resort offering private pool villas, coconut cottages, authentic coastal dining, and direct beach access.',
          'RESORT', '919307382030', 'reservations@konkantrip.com', 'https://konkantrip.com', 'Nagaon Beach Road, Alibaug',
          'Raigad', 'Maharashtra', '402204', 'PUBLISHED', CURRENT_TIMESTAMP
        )
      `).run();
    }
    // Restore canonical Tenant 1 / Property 1 identity if altered by previous migration
    try {
      db.prepare(
        "UPDATE properties SET name = 'KonkanTrip Beach Resort & Spa', email = 'reservations@konkantrip.com', website = 'https://konkantrip.com' WHERE id = 1 AND tenant_id = 1 AND name = 'Hotel Green Vally'"
      ).run();
      db.prepare(
        "UPDATE tenants SET name = 'KonkanTrip Beach Resort', slug = 'konkantrip' WHERE id = 1 AND slug = 'hotel-green-vally'"
      ).run();
      db.prepare(
        "UPDATE room_types SET status = 'ACTIVE' WHERE status IS NULL OR status = ''"
      ).run();
    } catch (_) {}
  } catch (e) {}

  // 5. Default Room Types & 30-Day Inventory
  try {
    const roomCount = db.prepare("SELECT COUNT(*) as count FROM room_types").get()?.count || 0;
    if (roomCount === 0) {
      const insertRoom = db.prepare(`
        INSERT INTO room_types (
          id, tenant_id, property_id, name, room_code, room_size, bed_type,
          max_adults, max_children, max_occupancy, standard_occupancy,
          base_rate, view_type, description, active
        ) VALUES (?, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `);
      insertRoom.run(1, "Deluxe Sea View Room", "DLX-VIL", 480, "1 King Bed", 2, 1, 3, 2, 4500.00, "Sea View", "King-sized bed with ocean view private balcony & breakfast");
      insertRoom.run(2, "Luxury Coconut Cottage", "COT-GRD", 380, "1 Queen Bed", 3, 2, 3, 2, 6500.00, "Garden View", "Spacious detached garden cottage with patio and open-air rain shower");
      insertRoom.run(3, "Family Ocean Suite", "PREM-VIL", 620, "1 King Bed + 1 Daybed", 4, 2, 4, 2, 8500.00, "Ocean Front", "Two-bedroom inter-connected suite with panoramic sea terrace");

      const insertInv = db.prepare(`
        INSERT IGNORE INTO room_inventory_daily (tenant_id, room_type_id, inventory_date, available_qty, base_rate, is_closed)
        VALUES (1, ?, ?, ?, ?, 0)
      `);
      const now = new Date();
      for (let i = 0; i < 30; i++) {
        const d = new Date(now);
        d.setDate(d.getDate() + i);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        const dateStr = `${yyyy}-${mm}-${dd}`;

        insertInv.run(1, dateStr, 6, 4500.00);
        insertInv.run(2, dateStr, 4, 6500.00);
        insertInv.run(3, dateStr, 3, 8500.00);
      }
    }
  } catch (e) {}

  // 6. Default Chat Links
  try {
    const linkCount = db.prepare("SELECT COUNT(*) as count FROM chat_links").get()?.count || 0;
    if (linkCount === 0) {
      let defaultPhone = "918766590634";
      let defaultPhoneId = "1510764325447375";
      try {
        const ph = db.prepare("SELECT phone_number, phone_number_id FROM waba_phone_numbers WHERE is_default = 1 LIMIT 1").get();
        if (ph) {
          defaultPhone = ph.phone_number;
          defaultPhoneId = ph.phone_number_id;
        }
      } catch (e) {}

      const insertLink = db.prepare(`
        INSERT INTO chat_links (
          id, tenant_id, user_id, phone_number_id, phone_number,
          title, slug, default_message, welcome_title, welcome_description,
          auto_reply_enabled, auto_reply_message, category, status
        ) VALUES (?, 1, 'system', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 'ACTIVE')
      `);

      insertLink.run(
        "link_resort_inquiry",
        defaultPhoneId,
        defaultPhone,
        "General Resort & Booking Inquiry",
        "resort-inquiry",
        "Hi KonkanTrip Beach Resort! I would like to inquire about room availability and weekend packages.",
        "KonkanTrip Beach Resort & Spa",
        "Chat with our direct reservation concierge on WhatsApp or directly in browser.",
        "Hello! Thank you for connecting with KonkanTrip Beach Resort. Our reservation team is reviewing your inquiry now. Feel free to share your planned check-in dates!",
        "HOSPITALITY"
      );

      insertLink.run(
        "link_villa_booking",
        defaultPhoneId,
        defaultPhone,
        "Beach Villa Reservation Desk",
        "villa-booking",
        "Hi! I am interested in reserving the Deluxe Sea View Villa. Please share current tariffs and inclusions.",
        "Luxury Ocean Villa Booking Desk",
        "Direct reservation desk for private sea-facing cottages and suites.",
        "Welcome to KonkanTrip Luxury Villas! Our Sea View Villas feature private beach balconies and breakfast inclusions. Let us know if you need customized dining or airport transfers.",
        "HOSPITALITY"
      );
    }
  } catch (e) {}

  // 7. Multi-Industry Business Entities & Catalog Items
  try {
    const entityCount = db.prepare("SELECT COUNT(*) as count FROM business_entities").get()?.count || 0;
    if (entityCount === 0) {
      const insertEntity = db.prepare(`
        INSERT INTO business_entities (
          id, tenant_id, domain, name, legal_name, slug, tagline, description,
          phone_e164, email, city, state, currency, timezone, tax_identifier,
          opening_time, closing_time, checkin_time, checkout_time, status
        ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'INR', 'Asia/Kolkata', ?, ?, ?, ?, ?, 'ACTIVE')
      `);

      insertEntity.run(
        1, 'HOSPITALITY', 'KonkanTrip Beach Resort & Spa', 'KonkanTrip Hospitality LLP', 'konkantrip-resort',
        'Boutique Beachfront Stays & Ocean Villas', 'Luxury beachfront villas and cottages with direct access to Alibaug beach.',
        '919307382030', 'reservations@konkantrip.com', 'Alibaug', 'Maharashtra', '27AAACK1234M1Z5',
        '07:00', '23:00', '14:00', '11:00'
      );

      insertEntity.run(
        2, 'DINING', 'Konkan Wave Cafe & Beach Bar', 'KonkanTrip Hospitality LLP', 'konkan-wave-cafe',
        'Authentic Malvani Flavours, Wood-fired Pizza & Sunset Cocktails', 'Open-air seaside dining with fresh local seafood, artisanal pizzas and barista coffee.',
        '919307382030', 'dining@konkantrip.com', 'Alibaug', 'Maharashtra', '27AAACK1234M1Z5',
        '08:00', '23:30', null, null
      );

      const insertCat = db.prepare(`
        INSERT INTO catalog_categories (id, tenant_id, entity_id, name, slug, description, sort_order)
        VALUES (?, 1, ?, ?, ?, ?, ?)
      `);
      insertCat.run(1, 1, 'Luxury Sea Villas', 'luxury-sea-villas', 'Oceanfront detached villas with private terrace', 1);
      insertCat.run(2, 1, 'Garden Cottages', 'garden-cottages', 'Quiet cottages surrounded by coconut groves', 2);
      insertCat.run(3, 2, 'Fresh Catch Seafood', 'fresh-catch', 'Locally caught fish and crab prepared Malvani style', 1);
      insertCat.run(4, 2, 'Wood-Fired Pizza & Pasta', 'wood-fired-pizza', 'Hand-stretched sourdough pizzas', 2);
      insertCat.run(5, 2, 'Beverages & Coolers', 'beverages-coolers', 'Solkadhi, fresh juices and specialty coffee', 3);

      const insertItem = db.prepare(`
        INSERT INTO catalog_items (
          id, tenant_id, entity_id, category_id, item_type, title, slug, sku,
          short_description, description, base_price, tax_rate, gst_percent, max_adults, max_children,
          bed_type, carpet_area_sqft, stock_quantity, stock_qty, is_active, sort_order
        ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 50, 50, 1, ?)
      `);
      insertItem.run(
        1, 1, 1, 'ROOM', 'Deluxe Sea View Villa', 'deluxe-sea-view-villa', 'VILLA-SEA-01',
        'King bed, panoramic ocean view balcony, complimentary breakfast',
        'Wake up to the Arabian Sea with direct private beach access and open-air rain shower.',
        8500.0, 12.0, 12.0, 2, 1, 'King Bed', 480, 1
      );
      insertItem.run(
        2, 1, 1, 'ROOM', 'Private Pool Villa Deluxe', 'private-pool-villa-deluxe', 'VILLA-POOL-02',
        'Private plunge pool, sundeck, butler service',
        'Exclusive 2-bedroom luxury villa with private 25ft swimming pool and private dining gazebos.',
        12500.0, 18.0, 18.0, 4, 2, '2x King Beds', 850, 2
      );
      insertItem.run(
        3, 1, 2, 'ROOM', 'Coconut Grove Cottage', 'coconut-grove-cottage', 'COTTAGE-COCO-03',
        'Detached cottage in natural palm trees, quiet serenity',
        'Spacious eco-friendly cottage with wooden interiors, hammock verandah, and high-speed Wi-Fi.',
        5200.0, 12.0, 12.0, 3, 1, 'Queen + Single Bed', 360, 3
      );

      const insertFood = db.prepare(`
        INSERT INTO catalog_items (
          id, tenant_id, entity_id, category_id, item_type, title, slug, sku,
          short_description, base_price, tax_rate, gst_percent, dietary_flag, spice_level,
          prep_time_minutes, is_sold_out_today, stock_quantity, stock_qty, is_active, sort_order
        ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 50, 50, 1, ?)
      `);
      insertFood.run(4, 2, 3, 'FOOD', 'Authentic Surmai Fish Thali', 'surmai-fish-thali', 'DISH-SURMAI-01', 'Fresh Kingfish fry, Malvani curry, 2 bhakris, tisrya masala & solkadhi', 480.0, 5.0, 5.0, 'NON_VEG', 2, 20, 0, 1);
      insertFood.run(5, 2, 3, 'FOOD', 'Butter Garlic Prawns (Tawa)', 'butter-garlic-prawns', 'DISH-PRAWN-02', 'Jumbo Arabian sea prawns tossed in golden garlic and compound butter', 420.0, 5.0, 5.0, 'NON_VEG', 1, 15, 0, 2);
      insertFood.run(6, 2, 4, 'FOOD', 'Artisanal Margherita Pizza (12")', 'margherita-pizza', 'DISH-PIZZA-01', 'San Marzano tomato sauce, fresh buffalo mozzarella, fresh basil', 380.0, 5.0, 5.0, 'VEG', 0, 12, 0, 3);
      insertFood.run(7, 2, 5, 'FOOD', 'Chilled Kokum Solkadhi Cooler', 'kokum-solkadhi', 'BEV-SOLKADHI-01', 'Hand-extracted coconut milk with kokum, garlic, and fresh green chili', 110.0, 5.0, 5.0, 'VEGAN', 1, 5, 0, 4);

      const insertMatrix = db.prepare(`
        INSERT IGNORE INTO daily_inventory_matrix (
          tenant_id, entity_id, item_id, inventory_date, available_qty, booked_qty, rate_override
        ) VALUES (1, 1, ?, ?, ?, 0, ?)
      `);
      const now = new Date();
      for (let d = 0; d < 30; d++) {
        const dateObj = new Date(now);
        dateObj.setDate(dateObj.getDate() + d);
        const yyyy = dateObj.getFullYear();
        const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
        const dd = String(dateObj.getDate()).padStart(2, '0');
        const dateStr = `${yyyy}-${mm}-${dd}`;
        insertMatrix.run(1, dateStr, 4, 8500.0);
        insertMatrix.run(2, dateStr, 2, 12500.0);
        insertMatrix.run(3, dateStr, 6, 5200.0);
      }
    }
  } catch (e) {}

  // 8. Hospitality Metadata (Rate Plans, Tax Rules, Facilities, Policies, FAQs)
  try {
    const rpCount = Number(db.prepare("SELECT COUNT(*) as count FROM hospitality_rate_plans").get()?.count || 0);
    if (rpCount === 0) {
      const insertRatePlan = db.prepare(`
        INSERT INTO hospitality_rate_plans (
          id, tenant_id, property_id, name, code, meal_plan, description,
          cancellation_policy, is_refundable, included_services_json, is_active
        ) VALUES (?, 1, 1, ?, ?, ?, ?, ?, ?, ?, 1)
      `);
      insertRatePlan.run(1, 'Room Only (European Plan)', 'EP', 'EP', 'Accommodation only. Meals available à la carte.', 'Free cancellation up to 48 hours before check-in', 1, '["Wi-Fi", "Swimming Pool Access", "Parking"]');
      insertRatePlan.run(2, 'Breakfast Included (Continental Plan)', 'CP', 'CP', 'Complimentary beachside buffet breakfast included for all standard guests.', 'Free cancellation up to 48 hours before check-in', 1, '["Buffet Breakfast", "Wi-Fi", "Swimming Pool Access"]');
      insertRatePlan.run(3, 'Half Board (Modified American Plan)', 'MAP', 'MAP', 'Includes accommodation, breakfast, and dinner.', 'Non-refundable within 7 days of check-in', 0, '["Breakfast", "Dinner", "Wi-Fi", "Welcome Drink"]');
    }

    const taxCount = Number(db.prepare("SELECT COUNT(*) as count FROM hospitality_tax_rules").get()?.count || 0);
    if (taxCount === 0) {
      const insertTax = db.prepare(`
        INSERT INTO hospitality_tax_rules (tenant_id, property_id, tax_name, percentage, min_slab_rate, max_slab_rate, is_active)
        VALUES (1, 1, ?, ?, ?, ?, 1)
      `);
      insertTax.run('GST 12%', 12.0, 0, 7500);
      insertTax.run('GST 18%', 18.0, 7501, 999999);
    }

    const facCount = Number(db.prepare("SELECT COUNT(*) as count FROM hospitality_facilities").get()?.count || 0);
    if (facCount === 0) {
      const insertFac = db.prepare(`
        INSERT INTO hospitality_facilities (tenant_id, property_id, category, name, description, icon, is_featured, is_active)
        VALUES (1, 1, ?, ?, ?, ?, ?, 1)
      `);
      insertFac.run('RECREATION', 'Infinity Swimming Pool', 'Seaside pool open 07:00 to 20:00 with sun loungers and towel service.', 'Waves', 1);
      insertFac.run('DINING', 'The Konkan Breeze Oceanfront Dining', 'Authentic Malvani seafood, coastal thalis and multi-cuisine restaurant.', 'Utensils', 1);
      insertFac.run('SERVICES', 'High-Speed Wi-Fi', 'Complimentary broadband coverage across villas and communal gardens.', 'Wifi', 1);
      insertFac.run('RECREATION', 'Direct Beach Access', 'Private foot trail leading straight onto the pristine shoreline.', 'Palmtree', 1);
      insertFac.run('SERVICES', 'Secure On-Site Parking', '24/7 guarded private parking with EV charging points.', 'Car', 0);
      insertFac.run('SERVICES', '24/7 Concierge & Room Service', 'Round-the-clock front desk and in-room dining service.', 'Bell', 0);
    }

    const polCount = Number(db.prepare("SELECT COUNT(*) as count FROM hospitality_policies").get()?.count || 0);
    if (polCount === 0) {
      const insertPol = db.prepare(`
        INSERT INTO hospitality_policies (tenant_id, property_id, policy_type, title, content, rules_json)
        VALUES (1, 1, ?, ?, ?, ?)
      `);
      insertPol.run('CHECK_IN_OUT', 'Standard Check-in & Check-out Timings', 'Check-in begins at 14:00 (2:00 PM) and check-out is by 11:00 (11:00 AM). Early check-in or late check-out is subject to room availability.', JSON.stringify({ check_in: "14:00", check_out: "11:00" }));
      insertPol.run('CANCELLATION', 'Flexible Cancellation Policy', 'Free cancellation is permitted up to 48 hours prior to arrival. Cancellations made within 48 hours or no-shows incur a 1-night retention fee.', JSON.stringify({ free_window_hours: 48, fee_nights: 1 }));
      insertPol.run('CHILD', 'Child & Extra Bed Guidelines', 'Children aged 5 and under stay free using existing bedding. Extra bed charges apply for children aged 6-12 (₹600/night) and additional adults (₹1,200/night).', JSON.stringify({ free_age_limit: 5, child_rate: 600, adult_rate: 1200 }));
      insertPol.run('PET', 'Pet Policy', 'Pets are welcome exclusively in ground-level Garden Cottages and Private Villas with prior concierge notification.', JSON.stringify({ pets_allowed: true, pet_fee: 0 }));
      insertPol.run('DIRECTIONS', 'Location & Driving Directions', 'Located in Alibaug, Maharashtra. Accessible via Ro-Ro ferry from Bhaucha Dhakka (Mumbai) to Mandwa Jetty (45 mins + 20 mins drive) or via NH-66 Mumbai-Goa highway.', JSON.stringify({ nearest_jetty: "Mandwa (18km)", nearest_airport: "Mumbai BOM (105km)" }));
    }

    const faqCount = Number(db.prepare("SELECT COUNT(*) as count FROM hospitality_faqs").get()?.count || 0);
    if (faqCount === 0) {
      const insertFaq = db.prepare(`
        INSERT INTO hospitality_faqs (tenant_id, property_id, category, question, answer, display_order, is_active)
        VALUES (1, 1, ?, ?, ?, ?, 1)
      `);
      insertFaq.run('TIMINGS', 'What are the check-in and check-out timings?', 'Check-in is from 2:00 PM and check-out is until 11:00 AM. Early check-in can be requested upon booking.', 1);
      insertFaq.run('DINING', 'Is breakfast included in the booking?', 'Breakfast is included with our CP (Breakfast Included) and MAP (Half Board) rate plans. You can also purchase breakfast on-site.', 2);
      insertFaq.run('TRAVEL', 'How do I reach the resort from Mumbai or Pune?', 'From Mumbai, the Mandwa Ro-Ro ferry from Mazgaon/Bhaucha Dhakka takes just 50 minutes. From Pune, the resort is a scenic 3.5 hour drive via Khopoli/Pen.', 3);
      insertFaq.run('BOOKING', 'Are quotes guaranteed or estimated?', 'All quotes provided via chat are upfront estimates based on current published inventory and seasonal rates. Your reservation is finalized once confirmed by our reservations desk.', 4);
    }
  } catch (e) {}

  // 9. Assign unassigned records to primary administrator
  try {
    const primaryAdmin = db.prepare("SELECT id FROM users WHERE role = 'ADMIN' ORDER BY created_at ASC LIMIT 1").get();
    if (primaryAdmin && primaryAdmin.id) {
      const adminId = primaryAdmin.id;
      db.prepare("UPDATE campaigns SET user_id = ? WHERE user_id IS NULL OR user_id = '' OR user_id = 'admin_root'").run(adminId);
      db.prepare("UPDATE customer_replies SET user_id = ? WHERE user_id IS NULL OR user_id = '' OR user_id = 'admin_root'").run(adminId);
      db.prepare("UPDATE automated_booking_dispatches SET user_id = ? WHERE user_id IS NULL OR user_id = '' OR user_id = 'admin_root'").run(adminId);
      db.prepare("UPDATE automated_booking_contacts SET user_id = ? WHERE user_id IS NULL OR user_id = '' OR user_id = 'admin_root'").run(adminId);
    }
  } catch (e) {}

  // 10. Registered Module Seed Hooks (Conversation Flow Seeds, Catalog Repairs, etc.)
  for (const hookFn of seedHooks) {
    try {
      hookFn(db, config);
    } catch (hookErr) {
      console.warn("[Database] Notice running module seed hook:", hookErr.message);
    }
  }

  // 10b. Idempotent Seed Stock & Tenant 1 Hospitality Workspace Integrity Repairs
  try {
    db.prepare(`
      UPDATE catalog_items
      SET stock_qty = 50, stock_quantity = 50
      WHERE tenant_id = 1
        AND sku IN ('VILLA-SEA-01', 'VILLA-POOL-02', 'COTTAGE-COCO-03', 'DISH-SURMAI-01', 'DISH-PRAWN-02', 'DISH-PIZZA-01', 'BEV-SOLKADHI-01')
        AND COALESCE(stock_qty, 0) = 0
        AND COALESCE(stock_quantity, 0) = 0
        AND COALESCE(reserved_qty, 0) = 0
    `).run();

    const tenant1 = db.prepare("SELECT primary_domain FROM tenants WHERE id = 1").get();
    const t1Domain = String(tenant1?.primary_domain || "HOSPITALITY").toUpperCase();
    if (t1Domain === "HOSPITALITY") {
      db.prepare(`
        UPDATE settings
        SET value = 'Hotel Green Vally', updated_at = CURRENT_TIMESTAMP
        WHERE \`key\` = 'BOT_BUSINESS_NAME' AND value = 'NextGen Tech Institute & Code Academy'
      `).run();
      db.prepare(`
        UPDATE settings
        SET value = '+91 87665 90634', updated_at = CURRENT_TIMESTAMP
        WHERE \`key\` = 'BOT_HANDOFF_PHONE' AND value = '+919855443322'
      `).run();

      const strayEduFlows = db.prepare(`
        SELECT id FROM conversation_flows
        WHERE tenant_id = 1 AND category = 'EDUCATION_COACHING'
          AND (phone_number_id IS NULL OR phone_number_id = '' OR name LIKE '%NextGen Tech Institute%')
          AND (status = 'PUBLISHED' OR is_default = 1)
      `).all();
      for (const ef of strayEduFlows) {
        db.prepare("UPDATE conversation_flows SET status = 'DRAFT', is_default = 0 WHERE id = ?").run(ef.id);
        db.prepare("UPDATE workflow_triggers SET active_status = 0 WHERE tenant_id = 1 AND flow_id = ?").run(String(ef.id));
        db.prepare("UPDATE flow_global_settings SET root_flow_id = NULL WHERE tenant_id = 1 AND root_flow_id = ?").run(ef.id);
      }
      if (strayEduFlows.length > 0) {
        db.prepare("UPDATE conversation_flows SET status = 'PUBLISHED', is_default = 1 WHERE id = 1 AND tenant_id = 1").run();
      }
    }
  } catch (_) {}

  // 10c. Idempotent Baseline Tax Slabs & Catalog Item Tax Binding
  try {
    const insertTaxSlab = db.prepare(`
      INSERT INTO master_tax_slabs (
        tenant_id, slab_code, title, tax_rate, cgst_rate, sgst_rate, igst_rate, is_default, active_status, delete_status
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, 1, 0)
    `);
    const existingSlabs = db.prepare("SELECT slab_code FROM master_tax_slabs WHERE tenant_id = 1").all().map(s => s.slab_code);
    const defaultSlabs = [
      { code: 'SLAB_0', title: 'GST 0% (Exempt)', rate: 0.0, cgst: 0.0, sgst: 0.0, igst: 0.0, isDefault: 0 },
      { code: 'SLAB_5', title: 'GST 5% (F&B / Essential)', rate: 5.0, cgst: 2.5, sgst: 2.5, igst: 5.0, isDefault: 0 },
      { code: 'SLAB_12', title: 'GST 12% (Standard Room / Services)', rate: 12.0, cgst: 6.0, sgst: 6.0, igst: 12.0, isDefault: 1 },
      { code: 'SLAB_18', title: 'GST 18% (Luxury / Premium)', rate: 18.0, cgst: 9.0, sgst: 9.0, igst: 18.0, isDefault: 0 },
      { code: 'SLAB_28', title: 'GST 28% (Super Luxury)', rate: 28.0, cgst: 14.0, sgst: 14.0, igst: 28.0, isDefault: 0 }
    ];
    for (const s of defaultSlabs) {
      if (!existingSlabs.includes(s.code)) {
        insertTaxSlab.run(s.code, s.title, s.rate, s.cgst, s.sgst, s.igst, s.isDefault);
      }
    }

    // Sync gst_percent with tax_rate where missing
    db.prepare(`
      UPDATE catalog_items
      SET gst_percent = tax_rate
      WHERE COALESCE(gst_percent, 0) = 0 AND COALESCE(tax_rate, 0) > 0
    `).run();

    const slab5 = db.prepare("SELECT id FROM master_tax_slabs WHERE tenant_id = 1 AND slab_code = 'SLAB_5' LIMIT 1").get();
    if (slab5?.id) {
      db.prepare(`
        UPDATE catalog_items
        SET master_tax_slab_id = ?, gst_percent = 5.0, tax_rate = 5.0
        WHERE tenant_id = 1 AND (id IN (4, 5, 6, 7) OR item_type = 'FOOD') AND (master_tax_slab_id IS NULL OR gst_percent = 0)
      `).run(slab5.id);
    }

    const slab12 = db.prepare("SELECT id FROM master_tax_slabs WHERE tenant_id = 1 AND slab_code = 'SLAB_12' LIMIT 1").get();
    if (slab12?.id) {
      db.prepare(`
        UPDATE catalog_items
        SET master_tax_slab_id = ?, gst_percent = 12.0, tax_rate = 12.0
        WHERE tenant_id = 1 AND id IN (1, 3) AND (master_tax_slab_id IS NULL OR gst_percent = 0)
      `).run(slab12.id);
    }

    const slab18 = db.prepare("SELECT id FROM master_tax_slabs WHERE tenant_id = 1 AND slab_code = 'SLAB_18' LIMIT 1").get();
    if (slab18?.id) {
      db.prepare(`
        UPDATE catalog_items
        SET master_tax_slab_id = ?, gst_percent = 18.0, tax_rate = 18.0
        WHERE tenant_id = 1 AND id = 2 AND (master_tax_slab_id IS NULL OR gst_percent = 0)
      `).run(slab18.id);
    }
  } catch (_) {}

  // 11. Seed Default Dynamic CRM Pipelines
  try {
    const pipelineCount = db.prepare("SELECT COUNT(*) as count FROM crm_pipelines WHERE tenant_id = 1 AND delete_status = 0").get()?.count || 0;
    if (pipelineCount === 0) {
      const insertPipeline = db.prepare(`
        INSERT INTO crm_pipelines (
          tenant_id, name, slug, industry_type, stages_json, custom_fields_schema, active_status, delete_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 1, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `);

      // 1. B2B Sales Pipeline
      insertPipeline.run(
        1,
        "B2B Sales Pipeline",
        "b2b-sales-pipeline",
        "B2B_SALES",
        JSON.stringify([
          { key: "NEW_LEAD", label: "New Lead", color: "#3B82F6", order: 1 },
          { key: "MQL", label: "Marketing Qualified (MQL)", color: "#8B5CF6", order: 2 },
          { key: "SQL", label: "Sales Qualified (SQL)", color: "#6366F1", order: 3 },
          { key: "DEMO_BOOKED", label: "Demo Booked", color: "#F59E0B", order: 4 },
          { key: "PROPOSAL_SENT", label: "Proposal Sent", color: "#EC4899", order: 5 },
          { key: "WON", label: "Closed Won", color: "#10B981", order: 6 },
          { key: "LOST", label: "Closed Lost", color: "#EF4444", order: 7 }
        ]),
        JSON.stringify([
          { key: "company_name", label: "Company Name", type: "TEXT", required: true },
          { key: "team_size", label: "Team Size", type: "TEXT" },
          { key: "monthly_budget", label: "Monthly Budget (₹)", type: "NUMBER" },
          { key: "decision_maker", label: "Decision Maker", type: "TEXT" },
          { key: "demo_slot", label: "Demo Slot", type: "DATETIME" }
        ])
      );

      // 2. Lead Generation Pipeline
      insertPipeline.run(
        1,
        "Lead Generation Pipeline",
        "lead-generation-pipeline",
        "LEAD_GEN",
        JSON.stringify([
          { key: "NEW", label: "New Prospect", color: "#3B82F6", order: 1 },
          { key: "ENGAGED", label: "Engaged in Chat", color: "#06B6D4", order: 2 },
          { key: "QUALIFIED", label: "Qualified Lead", color: "#10B981", order: 3 },
          { key: "NURTURING", label: "Nurturing Drip", color: "#8B5CF6", order: 4 },
          { key: "CONVERTED", label: "Converted Customer", color: "#059669", order: 5 },
          { key: "UNQUALIFIED", label: "Unqualified / Disqualified", color: "#6B7280", order: 6 }
        ]),
        JSON.stringify([
          { key: "city", label: "City", type: "TEXT" },
          { key: "service_interest", label: "Service Interest", type: "TEXT" },
          { key: "timeline", label: "Timeline", type: "TEXT" },
          { key: "ad_source", label: "Ad / Campaign Source", type: "TEXT" },
          { key: "lead_notes", label: "Lead Notes", type: "TEXTAREA" }
        ])
      );

      // 3. Universal Booking Pipeline
      insertPipeline.run(
        1,
        "Universal Booking Pipeline",
        "universal-booking-pipeline",
        "BOOKING",
        JSON.stringify([
          { key: "INQUIRY", label: "Booking Inquiry", color: "#3B82F6", order: 1 },
          { key: "AVAILABILITY_CHECKED", label: "Availability Checked", color: "#06B6D4", order: 2 },
          { key: "QUOTED", label: "Quotation Sent", color: "#F59E0B", order: 3 },
          { key: "PAYMENT_PENDING", label: "Payment Pending", color: "#EC4899", order: 4 },
          { key: "CONFIRMED", label: "Booking Confirmed", color: "#10B981", order: 5 },
          { key: "COMPLETED", label: "Stay/Service Completed", color: "#059669", order: 6 },
          { key: "CANCELLED", label: "Cancelled", color: "#EF4444", order: 7 }
        ]),
        JSON.stringify([
          { key: "entity_id", label: "Property / Business Entity ID", type: "NUMBER" },
          { key: "catalog_item_id", label: "Room / Service Item ID", type: "NUMBER" },
          { key: "booking_date", label: "Check-in / Booking Date", type: "DATE" },
          { key: "checkout_date", label: "Check-out Date", type: "DATE" },
          { key: "guest_or_slot_count", label: "Guests / Slots", type: "NUMBER" },
          { key: "quote_total", label: "Estimated Quote Total", type: "NUMBER" }
        ])
      );
    }
  } catch (crmErr) {
    console.warn("[Database] Notice on seeding CRM pipelines:", crmErr.message);
  }

  // 4. Default System Job Schedules for Transactional Worker
  try {
    const defaultSchedules = [
      ["session_cleanup_sweep", "SESSION_CLEANUP", "maintenance", 300, JSON.stringify({ sweepType: "ALL" })],
      ["callback_sla_check_sweep", "CALLBACK_SLA_CHECK", "high_priority", 300, JSON.stringify({})],
      ["negotiation_expire_sweep", "NEGOTIATION_EXPIRE", "maintenance", 300, JSON.stringify({})],
      ["abandoned_inapp_nudge_sweep", "ABANDONED_INAPP_NUDGE", "workflows", 3600, JSON.stringify({ disabled: true })],
      ["campaign_broadcast_sweep", "BROADCAST_DISPATCH", "broadcasts", 15, JSON.stringify({})],
      ["release_expired_holds_sweep", "RELEASE_EXPIRED_HOLDS", "maintenance", 300, JSON.stringify({})],
      ["rollup_flow_dropoffs_sweep", "ROLLUP_FLOW_DROPOFFS", "maintenance", 600, JSON.stringify({})],
      ["prune_old_events_sweep", "PRUNE_OLD_EVENTS", "maintenance", 86400, JSON.stringify({ thresholdDays: 90 })],
      ["prune_maintenance_records_sweep", "PRUNE_MAINTENANCE_RECORDS", "maintenance", 86400, JSON.stringify({ jobRetentionDays: 7, logRetentionDays: 14, tokenRetentionDays: 7 })],
      ["onboarding_source_retention_sweep", "ONBOARDING_SOURCE_RETENTION_SWEEP", "maintenance", 3600, JSON.stringify({})]
    ];
    for (const [sName, jType, qName, intervalSec, pJson] of defaultSchedules) {
      const exists = db.prepare("SELECT id FROM system_job_schedules WHERE schedule_name = ?").get(sName);
      if (!exists) {
        const isEnabled = sName === "abandoned_inapp_nudge_sweep" ? 0 : 1;
        db.prepare(`
          INSERT INTO system_job_schedules (
            tenant_id, schedule_name, job_type, queue_name, interval_seconds, payload_json, is_enabled, next_run_at
          ) VALUES (1, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        `).run(sName, jType, qName, intervalSec, pJson, isEnabled);
      } else {
        // Refresh interval_seconds and retired status
        if (sName === "abandoned_inapp_nudge_sweep") {
          db.prepare("UPDATE system_job_schedules SET is_enabled = 0, interval_seconds = ? WHERE schedule_name = ?").run(intervalSec, sName);
        } else {
          db.prepare("UPDATE system_job_schedules SET interval_seconds = ? WHERE schedule_name = ? AND interval_seconds < ?").run(intervalSec, sName, intervalSec);
        }
      }
    }
  } catch (schedErr) {
    console.warn("[Database] Notice on seeding system job schedules:", schedErr.message);
  }

  // 5. Default Tenant 1 SaaS Plan & Memberships
  try {
    const t1 = db.prepare("SELECT id, plan_code FROM tenants WHERE id = 1").get();
    if (t1 && (!t1.plan_code || t1.plan_code === 'TRIAL')) {
      db.prepare(`
        UPDATE tenants SET
          plan_code = 'ENTERPRISE',
          subscription_status = 'ACTIVE',
          quota_monthly_messages = 200000,
          quota_waba_lines = 10
        WHERE id = 1
      `).run();
    }

    // Ensure all existing users are enrolled in tenant_user_memberships without privilege escalation
    const allUsers = db.prepare("SELECT id, name, email, phone, role, tenant_id, active_status FROM users").all();
    for (const u of allUsers) {
      const tId = u.tenant_id || 1;
      const memRole = (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN') ? 'OWNER' : 'USER';
      const exists = db.prepare("SELECT id FROM tenant_user_memberships WHERE user_id = ? AND tenant_id = ?").get(u.id, tId);
      if (!exists) {
        db.prepare(`
          INSERT INTO tenant_user_memberships (user_id, tenant_id, role)
          VALUES (?, ?, ?)
        `).run(u.id, tId, memRole);
      }
      // Sync staff phone numbers into team_members for WhatsApp staff slash commands
      if (u.phone && String(u.phone).trim().length >= 8 && (u.active_status === undefined || Number(u.active_status) === 1)) {
        const cleanStaffPhone = String(u.phone).replace(/\D/g, "");
        if (cleanStaffPhone.length >= 8) {
          db.prepare(`
            INSERT INTO team_members (tenant_id, user_id, name, role, phone, email, can_approve_rates, can_manage_inventory, is_active)
            VALUES (?, ?, ?, ?, ?, ?, 1, 1, 1)
            ON DUPLICATE KEY UPDATE
              user_id = VALUES(user_id),
              name = VALUES(name),
              role = VALUES(role),
              email = COALESCE(VALUES(email), email),
              is_active = 1
          `).run(tId, u.id, u.name || u.email || 'Team Member', memRole, cleanStaffPhone, u.email || null);
        }
      }
    }

    // Tenant isolation on custom flow templates + workspace SANDBOX mode column
    try {
      const cftCols = db.prepare("DESCRIBE conversation_flow_templates").all().map(c => c.Field);
      if (!cftCols.includes("tenant_id")) {
        db.exec("ALTER TABLE conversation_flow_templates ADD COLUMN tenant_id BIGINT NULL");
      }
    } catch (_) {}
    try {
      const tCols = db.prepare("DESCRIBE tenants").all().map(c => c.Field);
      if (!tCols.includes("is_sandbox")) {
        db.exec("ALTER TABLE tenants ADD COLUMN is_sandbox TINYINT(1) NOT NULL DEFAULT 0");
      }
    } catch (_) {}

    // Idempotent Unified Hospitality Flow Book a Stay -> Survya CTA_URL wiring (property/catalog repairs run via registered seed hooks)
    try {
      const hospFlows = db.prepare(`
        SELECT cf.id, cf.tenant_id, cf.published_version_id, cf.current_draft_version_id
        FROM conversation_flows cf
        WHERE COALESCE(cf.delete_status, 0) = 0
          AND (cf.id = 28 OR cf.category = 'HOSPITALITY' OR LOWER(cf.name) LIKE '%konkantrip%')
      `).all();

      for (const hf of hospFlows) {
        const versionIds = [...new Set([hf.published_version_id, hf.current_draft_version_id].filter(Boolean))];
        if (versionIds.length === 0) continue;

        const targetExp = db.prepare(`
          SELECT slug FROM inapp_experiences
          WHERE tenant_id = ? AND delete_status = 0 AND status = 'PUBLISHED'
          ORDER BY CASE WHEN slug = 'konkantrip-beach-resort-concierge' THEN 0 ELSE 1 END, id ASC
          LIMIT 1
        `).get(hf.tenant_id);

        for (const vid of versionIds) {
          const ver = db.prepare("SELECT id, nodes_json, transitions_json FROM conversation_flow_versions WHERE id = ?").get(vid);
          if (!ver) continue;
          let nodes = [];
          let transitions = [];
          try { nodes = JSON.parse(ver.nodes_json || "[]"); } catch (_) {}
          try { transitions = JSON.parse(ver.transitions_json || "[]"); } catch (_) {}
          if (!Array.isArray(nodes) || nodes.length === 0) continue;

          let changed = false;

          // Upgrade "View Rooms Gallery" and "Guest Reviews Link" nodes in Konkantrip Flow (#28) to native CTA_URL WebView cards
          for (const node of nodes) {
            const cfg = node.config || node.data || {};
            const haystack = `${node.title || ""} ${cfg.text || ""} ${cfg.messageText || ""} ${cfg.bodyText || ""} ${cfg.url || ""}`.toLowerCase();

            if (/view rooms gallery|visitors-gallery/.test(haystack)) {
              const targetUrl = "https://konkantripbeachresort.com/visitors-gallery/";
              if (node.type !== "CTA_URL" || cfg.buttonLabel !== "View Rooms" || cfg.url !== targetUrl) {
                node.type = "CTA_URL";
                node.config = {
                  ...cfg,
                  messageType: "CTA_URL",
                  bodyText: (cfg.bodyText || cfg.text || cfg.messageText || "Explore our rooms & resort photo gallery inside WhatsApp:").slice(0, 1024),
                  footerText: (cfg.footerText || "Konkantrip Beach Resort").slice(0, 60),
                  buttonLabel: "View Rooms",
                  url: targetUrl
                };
                delete node.config.options;
                changed = true;
              }
            } else if (/guest reviews|review-of-konkantrip_beach_resort/.test(haystack)) {
              const targetUrl = "https://www.makemytrip.com/hotels/review-of-konkantrip_beach_resort-details-dapoli.html";
              if (node.type !== "CTA_URL" || cfg.buttonLabel !== "Read Reviews" || cfg.url !== targetUrl) {
                node.type = "CTA_URL";
                node.config = {
                  ...cfg,
                  messageType: "CTA_URL",
                  bodyText: (cfg.bodyText || cfg.text || cfg.messageText || "Read verified guest reviews & ratings for Konkantrip Beach Resort:").slice(0, 1024),
                  footerText: (cfg.footerText || "Konkantrip Beach Resort").slice(0, 60),
                  buttonLabel: "Read Reviews",
                  url: targetUrl
                };
                delete node.config.options;
                changed = true;
              }
            }
          }

          if (targetExp?.slug) {
            const welcomeNode = nodes.find(n => n.id === "node_welcome" || String(n.title || "").includes("Welcome & Options"));
            const bridgeNode = nodes.find(n => n.type === "OPEN_INAPP_EXPERIENCE" || n.type === "INAPP_BRIDGE" || n.id === "node_open_survya");

            if (welcomeNode && welcomeNode.config && Array.isArray(welcomeNode.config.options)) {
              const stayOpt = welcomeNode.config.options.find(o => o.id === "opt_survya" || o.id === "opt_booking" || /book a stay|book stay|make enquiry/i.test(String(o.title || "")));
              if (stayOpt && !/book a stay|make enquiry/i.test(String(stayOpt.title || ""))) {
                stayOpt.title = "Book a Stay";
                changed = true;
              }
              if (bridgeNode && stayOpt) {
                const edge = transitions.find(t => t.source === welcomeNode.id && (t.sourceHandle === stayOpt.id || t.optionId === stayOpt.id));
                if (edge && edge.target !== bridgeNode.id) {
                  edge.target = bridgeNode.id;
                  changed = true;
                } else if (!edge) {
                  transitions.push({ id: `t_bp_stay_${hf.id}`, source: welcomeNode.id, target: bridgeNode.id, sourceHandle: stayOpt.id, optionId: stayOpt.id });
                  changed = true;
                }
              }
            }

            if (bridgeNode) {
              bridgeNode.config = bridgeNode.config || {};
              if (!bridgeNode.config.experienceSlug || bridgeNode.config.buttonLabel === "Open Survya Experience") {
                bridgeNode.config.experienceSlug = targetExp.slug;
                bridgeNode.config.buttonLabel = "Book a Stay";
                changed = true;
              }
            }
          }

          if (changed) {
            db.prepare(`
              UPDATE conversation_flow_versions
              SET nodes_json = ?, transitions_json = ?
              WHERE id = ?
            `).run(JSON.stringify(nodes), JSON.stringify(transitions), ver.id);
          }
        }
      }
    } catch (_) {}
  } catch (tenantMemErr) {
    console.warn("[Database] Notice on seeding tenant memberships:", tenantMemErr.message);
  }

  // Seed default platform ABAC policies idempotently (non-destructive)
  try {
    const defaults = getSystemDefaultPolicies();
    for (const pol of defaults) {
      const existing = db.prepare(`
        SELECT id FROM abac_policies WHERE tenant_id IS NULL AND policy_key = ? LIMIT 1
      `).get(pol.policy_key);
      if (!existing) {
        db.prepare(`
          INSERT INTO abac_policies (
            tenant_id, policy_key, name, description, priority, effect, resource, action, conditions_json, is_active, created_by
          ) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'system')
        `).run(
          pol.policy_key,
          pol.name,
          pol.description || null,
          Number(pol.priority || 100),
          pol.effect,
          pol.resource,
          pol.action,
          JSON.stringify(pol.conditions_json || {})
        );
      }
    }
  } catch (abacSeedErr) {
    console.warn("[Database] Notice on seeding ABAC default policies:", abacSeedErr.message);
  }
}

function initSchema(db, config) {
  try {
    // 1. Temporarily disable foreign key checks during batch table creation
    try { db.exec("SET FOREIGN_KEY_CHECKS = 0;"); } catch (e) {}

    // 2. Create all schema tables if not exist
    const tableNames = Object.keys(TABLE_SCHEMAS);
    for (const tbl of tableNames) {
      try {
        db.exec(TABLE_SCHEMAS[tbl]);
      } catch (err) {
        console.warn(`[Database] Notice on creating table ${tbl}:`, err.message);
      }
    }

    try { db.exec("SET FOREIGN_KEY_CHECKS = 1;"); } catch (e) {}

    // 3. Run incremental column migrations FIRST so new columns exist before indexes reference them
    // FIX BUG-P9-02: Swapped order — INDEXES previously ran before runColumnMigrations,
    // causing index creation to fail on fresh installs when columns from migrations didn't exist yet.
    runColumnMigrations(db);

    // 4. Create performance and unique indexes (after all columns exist)
    for (const idxSql of INDEXES) {
      try {
        db.exec(idxSql);
      } catch (err) {
        if (!/duplicate key name|already exists/i.test(String(err?.message || ""))) {
          console.warn("[Database] Notice creating index:", err.message);
        }
      }
    }

    // 5. Seed initial defaults & metadata
    seedDefaults(db, config);

    const userCount = db.prepare("SELECT COUNT(*) as count FROM users").get()?.count || 0;
    if (userCount === 0) {
      console.log("[Security] Platform initialized with 0 users. First user to register will be designated Master Administrator.");
    }

    console.log(`[Database] Schema validation complete: ${tableNames.length} tables verified & ready.`);
  } catch (fatalErr) {
    console.error("[Database] Critical error initializing schema:", fatalErr.message);
    throw fatalErr;
  }
}

export {
  TABLE_SCHEMAS,
  INDEXES,
  runColumnMigrations,
  seedDefaults,
  initSchema
};

export default {
  TABLE_SCHEMAS,
  INDEXES,
  runColumnMigrations,
  seedDefaults,
  initSchema,
  registerSchemaSeedHook
};
