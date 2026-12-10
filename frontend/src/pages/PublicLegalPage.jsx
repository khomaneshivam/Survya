import React from 'react';
import { ArrowLeft, ShieldCheck, FileText, RotateCcw } from 'lucide-react';
import usePageMeta from '../utils/usePageMeta';

const LEGAL_DOCS = {
  privacy: {
    path: '/privacy',
    title: 'Privacy Policy',
    icon: ShieldCheck,
    effectiveDate: 'December 1, 2026',
    summary: 'How SARVYA Technologies Private Limited collects, processes, and safeguards workspace and customer communication data under India\'s Digital Personal Data Protection (DPDP) Act, 2023.',
    sections: [
      {
        heading: '1. Data Controller & Processor Roles',
        body: 'Each business workspace acts as the Data Fiduciary for customer phone numbers, form submissions, bookings, and order records stored in its isolated tenant workspace. SARVYA processes this data strictly on documented merchant instructions to deliver WhatsApp Cloud API messaging, CRM pipelines, and web storefront functionality.'
      },
      {
        heading: '2. Categories of Data Processed',
        body: 'We process business account registration details (name, work email, phone number, workspace domain, and terms consent timestamps), WhatsApp Business credentials, customer conversation messages, hosted form submissions, and order or booking metadata generated within your workspace.'
      },
      {
        heading: '3. Consent, Opt-Outs & Data Protection',
        body: 'All public lead and inquiry forms capture explicit customer consent records with UTC timestamps. Inbound WhatsApp opt-out keywords (such as STOP or UNSUBSCRIBE) immediately record revocation events and halt marketing dispatches. Tenant workspaces are logically isolated, and credentials are protected with encryption at rest and scoped access policies.'
      },
      {
        heading: '4. Contact & Grievance Officer',
        body: 'For privacy, data export, or erasure requests, contact our compliance desk at privacy@sarvya.com.'
      }
    ]
  },
  terms: {
    path: '/terms',
    title: 'Terms of Service',
    icon: FileText,
    effectiveDate: 'December 1, 2026',
    summary: 'Commercial terms governing workspace access, direct Meta WhatsApp Cloud API integrations, and acceptable messaging conduct on the SARVYA platform.',
    sections: [
      {
        heading: '1. Platform Scope & Direct Meta Cloud API',
        body: 'SARVYA provides software tooling to connect your verified Meta WhatsApp Business Account (WABA), orchestrate automated workflows, manage customer conversations, and run hospitality or retail web experiences. WhatsApp conversation charges billed by Meta remain payable directly through your Meta Business Manager.'
      },
      {
        heading: '2. Acceptable Messaging & Anti-Spam Rules',
        body: 'Merchants must obtain verifiable opt-in consent before sending promotional templates, honor every STOP or opt-out request immediately, and comply with Meta WhatsApp Business Messaging Policies and local telecom regulations.'
      },
      {
        heading: '3. Merchant-Direct Payments',
        body: 'Customer bookings and ecommerce order payments configured via your payment gateway or UPI settle directly to your merchant account. Merchants remain solely responsible for statutory GST invoicing, product fulfillment, cancellations, and customer support.'
      },
      {
        heading: '4. Account Security & Termination',
        body: 'Workspace administrators are responsible for maintaining accurate team role assignments and safeguarding API tokens. Accounts violating anti-spam rules or applicable law may be suspended to protect platform deliverability.'
      }
    ]
  },
  refund: {
    path: '/refund-policy',
    title: 'Refund & Cancellation Policy',
    icon: RotateCcw,
    effectiveDate: 'December 1, 2026',
    summary: 'Subscription trial, cancellation, and GST billing refund policy for SARVYA SaaS workspaces.',
    sections: [
      {
        heading: '1. 7-Day Workspace Trial',
        body: 'Every new self-serve SaaS workspace receives a 7-day evaluation trial to configure catalogs, workflows, forms, and WhatsApp Business integration before committing to a paid subscription.'
      },
      {
        heading: '2. Subscription Cancellation',
        body: 'Workspaces may cancel recurring plan renewals at any time from Workspace Settings -> Subscription & Billing prior to the next billing cycle date. Access continues through the end of the already billed period.'
      },
      {
        heading: '3. Duplicate Charges & Dispute Resolution',
        body: 'If a duplicate subscription payment or billing error occurs, contact billing@sarvya.com within 7 business days with your workspace email and GST invoice number. Approved refunds are processed back to the original payment instrument within 5 to 7 business days. Third-party WhatsApp conversation fees paid directly to Meta are governed by Meta\'s billing terms.'
      }
    ]
  }
};

export default function PublicLegalPage({ docType = 'privacy' }) {
  const docKey = LEGAL_DOCS[docType] ? docType : 'privacy';
  const doc = LEGAL_DOCS[docKey];
  const IconComp = doc.icon;

  usePageMeta({
    title: `${doc.title} | SARVYA`,
    description: doc.summary,
    noindex: false,
    canonical: `https://sarvya.com${doc.path}`
  });

  return (
    <div style={{ minHeight: '100dvh', background: '#F8FAFC', color: '#0F172A' }}>
      <header style={{ background: '#FFFFFF', borderBottom: '1px solid #E2E8F0', position: 'sticky', top: 0, zIndex: 20 }}>
        <div style={{ maxWidth: '920px', marginInline: 'auto', padding: '14px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
          <a href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', textDecoration: 'none', color: '#0F172A', fontWeight: 700, fontSize: '14px' }}>
            <ArrowLeft size={16} />
            <span>Back to SARVYA</span>
          </a>
          <nav style={{ display: 'flex', gap: '14px', fontSize: '13px', fontWeight: 600 }}>
            <a href="/privacy" style={{ color: docKey === 'privacy' ? '#1D4ED8' : '#475569', textDecoration: 'none' }}>Privacy</a>
            <a href="/terms" style={{ color: docKey === 'terms' ? '#1D4ED8' : '#475569', textDecoration: 'none' }}>Terms</a>
            <a href="/refund-policy" style={{ color: docKey === 'refund' ? '#1D4ED8' : '#475569', textDecoration: 'none' }}>Refund Policy</a>
            <a href="/#signup" style={{ color: '#0F172A', textDecoration: 'underline', marginLeft: '6px' }}>Create Account</a>
          </nav>
        </div>
      </header>

      <main style={{ maxWidth: '820px', marginInline: 'auto', padding: '32px 20px 64px' }}>
        <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '28px 32px' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px 10px', borderRadius: '999px', background: '#EFF6FF', color: '#1D4ED8', fontSize: '12px', fontWeight: 700, marginBottom: '12px' }}>
            <IconComp size={14} />
            <span>Legal & Compliance</span>
          </div>
          <h1 style={{ margin: '0 0 8px 0', fontSize: '26px', fontWeight: 800, color: '#0F172A' }}>{doc.title}</h1>
          <p style={{ margin: '0 0 6px 0', fontSize: '13px', color: '#64748B' }}>Effective Date: {doc.effectiveDate}</p>
          <p style={{ margin: '0 0 24px 0', fontSize: '14.5px', color: '#334155', lineHeight: 1.6 }}>{doc.summary}</p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {doc.sections.map((sec) => (
              <section key={sec.heading} style={{ borderTop: '1px solid #F1F5F9', paddingTop: '16px' }}>
                <h2 style={{ margin: '0 0 8px 0', fontSize: '16px', fontWeight: 700, color: '#0F172A' }}>{sec.heading}</h2>
                <p style={{ margin: 0, fontSize: '14px', color: '#334155', lineHeight: 1.7 }}>{sec.body}</p>
              </section>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
