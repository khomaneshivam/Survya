import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const currentFilename = fileURLToPath(import.meta.url);
const currentDirname = path.dirname(currentFilename);
const ROOT = path.join(currentDirname, "..");
const FRONTEND = path.join(ROOT, 'frontend', 'src');

describe('SARVYA Master UI/UX Design System Verification', () => {
  it('defines all required SARVYA color tokens and CSS cascade layers without global margin reset', () => {
    const css = fs.readFileSync(path.join(FRONTEND, 'index.css'), 'utf8');

    assert.match(css, /@layer reset, base, theme, components, utilities;/);
    assert.ok(!/\*\s*\{[^}]*(margin|padding)\s*:\s*0/m.test(css), 'Must not use global * margin/padding reset');

    const requiredHexTokens = [
      '#F5F5F6',
      '#FFFFFF',
      '#171719',
      '#67676B',
      '#96969C',
      '#E5E5E8',
      '#2876B8',
      '#B0DBF6',
      '#C3D1AC',
      '#EFB0F6',
      '#FDB1AF',
      '#8E7B7A'
    ];

    for (const hex of requiredHexTokens) {
      assert.ok(css.includes(hex), `Expected SARVYA token ${hex} in index.css`);
    }

    assert.match(css, /dialog\.sarvya-dialog:modal[\s\S]*overscroll-behavior:\s*contain/);
    assert.match(css, /dialog\.sarvya-dialog::backdrop[\s\S]*overscroll-behavior:\s*contain/);
    assert.match(css, /\.table-wrapper[\s\S]*container-type:\s*inline-size/);
  });

  it('uses accessible Material UI Dialog with labelled title and close control in Modal component', () => {
    const modalCode = fs.readFileSync(path.join(FRONTEND, 'components', 'ui', 'Modal.jsx'), 'utf8');
    assert.match(modalCode, /<Dialog\b/);
    assert.match(modalCode, /DialogTitle/);
    assert.match(modalCode, /aria-labelledby=/);
    assert.match(modalCode, /aria-label="Close dialog"/);
  });

  it('uses accessible focusable table-wrapper and ARIA tabs in UI primitives', () => {
    const tableCode = fs.readFileSync(path.join(FRONTEND, 'components', 'ui', 'DataTable.jsx'), 'utf8');
    assert.match(tableCode, /className="table-wrapper"/);
    assert.match(tableCode, /tabIndex=\{0\}/);
    assert.match(tableCode, /role="region"/);

    const tabsCode = fs.readFileSync(path.join(FRONTEND, 'components', 'ui', 'Tabs.jsx'), 'utf8');
    assert.match(tabsCode, /MuiTabs|<Tabs/);
    assert.match(tabsCode, /<Tab\b/);
    assert.match(tabsCode, /aria-label=/);
  });

  it('wires all required SARVYA ecosystem modules in Sidebar and App router', () => {
    const sidebar = fs.readFileSync(path.join(FRONTEND, 'components', 'Sidebar.jsx'), 'utf8');
    const app = fs.readFileSync(path.join(FRONTEND, 'App.jsx'), 'utf8');

    for (const label of ['Overview', 'CRM', 'Flow Builder', 'Conversations', 'Campaigns', 'Chat Links', 'SARVYA AI', 'Insights', 'Connect', 'Hospitality']) {
      assert.ok(sidebar.includes(label), `Sidebar must expose "${label}"`);
    }

    const pageSystemPath = path.join(FRONTEND, 'components', 'PageSystem.jsx');
    const pageSystemCode = fs.existsSync(pageSystemPath) ? fs.readFileSync(pageSystemPath, 'utf8') : '';
    const routerCode = app + pageSystemCode;

    for (const tabId of ['dashboard', 'enquiries', 'flows', 'automation', 'inbox', 'broadcast', 'links', 'ai', 'reports', 'connect', 'settings', 'inventory']) {
      assert.ok(routerCode.includes(`'${tabId}'`) || routerCode.includes(`"${tabId}"`), `App / PageSystem must render module view for "${tabId}"`);
    }
    assert.ok(fs.existsSync(path.join(ROOT, 'docs', 'SARVYA_CONNECT_PRD.md')), 'SARVYA_CONNECT_PRD.md must exist in docs/');
  });

  it('enforces 3-tier role separation (Platform Super-Admin, Workspace Owner, Employee) & team UI wiring', () => {
    const authCode = fs.readFileSync(path.join(FRONTEND, 'context', 'AuthProvider.jsx'), 'utf8');
    const sidebarCode = fs.readFileSync(path.join(FRONTEND, 'components', 'Sidebar.jsx'), 'utf8');
    const pageSystemCode = fs.readFileSync(path.join(FRONTEND, 'components', 'PageSystem.jsx'), 'utf8');
    const settingsCode = fs.readFileSync(path.join(FRONTEND, 'pages', 'SettingsPage.jsx'), 'utf8');

    assert.match(authCode, /isPlatformAdmin/);
    assert.match(authCode, /isWorkspaceAdmin/);
    assert.match(authCode, /isEmployee/);
    assert.match(sidebarCode, /Platform Governance/);
    assert.match(sidebarCode, /Workspace Controls/);
    assert.match(pageSystemCode, /platformAdminOnly/);
    assert.match(pageSystemCode, /workspaceAdminOnly/);
    assert.match(settingsCode, /\/api\/v1\/workspace\/users/);
  });

  it('eliminates dark gradient banners and legacy Emerald accents from pages', () => {
    const filesToCheck = [
      'App.jsx',
      'components/Sidebar.jsx',
      'components/Topbar.jsx',
      'components/TemplateBuilderModal.jsx',
      'pages/ChatLinksPage.jsx',
      'pages/SarvyaConnectPage.jsx',
      'pages/DashboardPage.jsx',
      'pages/EnquiriesPage.jsx',
      'pages/AiAssistantPage.jsx',
      'pages/FlowBuilderPage.jsx',
      'pages/InventoryCalendarPage.jsx',
      'pages/SettingsPage.jsx',
      'pages/SystemAdminPanel.jsx',
      'pages/LandingPage.jsx',
      'pages/LoginPage.jsx',
      'pages/RegisterPage.jsx'
    ];

    for (const rel of filesToCheck) {
      const code = fs.readFileSync(path.join(FRONTEND, rel), 'utf8');
      assert.ok(!/linear-gradient/i.test(code), `${rel} should not contain unnecessary gradients`);
      assert.ok(!/#10B981|#059669|#128C7E/i.test(code), `${rel} should not retain legacy emerald accents`);
    }
  });
});

