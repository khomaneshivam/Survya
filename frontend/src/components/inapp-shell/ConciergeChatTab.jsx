import React, { useState, useEffect, useRef } from 'react';
import { Send, Sparkles, Loader2, HelpCircle } from 'lucide-react';

export default function ConciergeChatTab({
  experience = {},
  sessionToken = null,
  slug = '',
  primaryColor = '#2F5219',
  businessPhone = null
}) {
  const faqs = Array.isArray(experience?.faqs) ? experience.faqs : [];
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [faqReplies, setFaqReplies] = useState([]);
  const endRef = useRef(null);

  useEffect(() => {
    if (!sessionToken || !slug) {
      setLoadingHistory(false);
      return;
    }
    let active = true;
    fetch(`/api/v1/public/x/${slug}/messages?sessionToken=${encodeURIComponent(sessionToken)}`)
      .then((r) => r.json())
      .then((res) => {
        if (active && res?.success && Array.isArray(res.data)) {
          setMessages(res.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingHistory(false);
      });
    return () => { active = false; };
  }, [slug, sessionToken]);

  useEffect(() => {
    if (!sessionToken || !slug) return undefined;
    let es = null;
    try {
      es = new EventSource(`/api/v1/public/x/${slug}/stream?sessionToken=${encodeURIComponent(sessionToken)}`);
      es.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data);
          if (parsed.type === 'chat_message' && parsed.data) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === parsed.data.id || (m.wa_message_id && m.wa_message_id === parsed.data.wa_message_id))) {
                return prev;
              }
              return [...prev, parsed.data];
            });
          }
        } catch (_) {}
      };
    } catch (_) {}
    return () => { if (es) es.close(); };
  }, [slug, sessionToken]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, faqReplies.length]);

  const handleFaqTap = (faq) => {
    setFaqReplies((prev) => [
      ...prev,
      { id: `faq_${Date.now()}`, question: faq.question, answer: faq.answer }
    ]);
  };

  const handleSend = async (e) => {
    e.preventDefault();
    const text = inputText.trim();
    if (!text || sending || !sessionToken) return;

    setSending(true);
    setInputText('');
    const tempId = `tmp_${Date.now()}`;
    setMessages((prev) => [...prev, { id: tempId, message_body: text, source: 'INAPP_CHAT', received_at: new Date().toISOString() }]);

    try {
      const res = await fetch(`/api/v1/public/x/${slug}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionToken, message: text })
      });
      const data = await res.json();
      if (res.ok && data.success && data.data) {
        setMessages((prev) => prev.map((m) => (m.id === tempId ? data.data : m)));
      }
    } catch (_) {} finally {
      setSending(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100dvh - 180px)', minHeight: '420px', background: '#FFFFFF', borderRadius: '16px', border: '1px solid #E2E8F0', overflow: 'hidden' }}>
      {/* Chat Header */}
      <div style={{ padding: '12px 14px', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontSize: '14px', fontWeight: 800, color: '#0F172A' }}>Live Concierge Chat</div>
          <div style={{ fontSize: '11px', color: '#16A34A', fontWeight: 600 }}>Synced directly with {experience.name || 'Team'} Inbox</div>
        </div>
        {businessPhone && (
          <a
            href={`https://wa.me/${String(businessPhone).replace(/\D/g, '')}`}
            target="_blank"
            rel="noopener noreferrer"
            style={{ fontSize: '11.5px', fontWeight: 700, color: primaryColor, textDecoration: 'none', padding: '5px 9px', borderRadius: '8px', border: `1px solid ${primaryColor}40` }}
          >
            WhatsApp
          </a>
        )}
      </div>

      {/* Quick FAQ Chips */}
      {faqs.length > 0 && (
        <div style={{ padding: '8px 12px', borderBottom: '1px solid #F1F5F9', display: 'flex', gap: '6px', overflowX: 'auto', flexShrink: 0, background: '#FAFAFA' }}>
          {faqs.map((faq) => (
            <button
              key={faq.id || faq.question}
              type="button"
              onClick={() => handleFaqTap(faq)}
              style={{
                flexShrink: 0,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '5px 10px',
                borderRadius: '999px',
                border: `1px solid ${primaryColor}35`,
                background: '#FFFFFF',
                color: '#1E293B',
                fontSize: '11.5px',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              <HelpCircle size={11} color={primaryColor} />
              <span>{faq.question}</span>
            </button>
          ))}
        </div>
      )}

      {/* Messages Feed */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px', background: '#F8FAFC' }}>
        {loadingHistory ? (
          <div style={{ textAlign: 'center', padding: '20px', color: '#64748B', fontSize: '12.5px' }}>
            <Loader2 size={16} style={{ verticalAlign: 'middle', marginRight: '6px' }} /> Loading messages...
          </div>
        ) : (
          <>
            {messages.length === 0 && faqReplies.length === 0 && (
              <div style={{ padding: '14px', borderRadius: '12px', background: '#FFFFFF', border: '1px solid #E2E8F0', fontSize: '12.5px', color: '#475569' }}>
                <Sparkles size={13} color={primaryColor} style={{ verticalAlign: 'middle', marginRight: '5px' }} />
                Tap a quick FAQ above or send a message below — our team sees your message live in Conversations.
              </div>
            )}

            {faqReplies.map((item) => (
              <div key={item.id} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ alignSelf: 'flex-end', maxWidth: '82%', background: primaryColor, color: '#FFFFFF', padding: '8px 12px', borderRadius: '14px 14px 4px 14px', fontSize: '12.5px' }}>
                  {item.question}
                </div>
                <div style={{ alignSelf: 'flex-start', maxWidth: '86%', background: '#FFFFFF', color: '#0F172A', padding: '9px 12px', borderRadius: '14px 14px 14px 4px', border: '1px solid #E2E8F0', fontSize: '12.5px', lineHeight: 1.45 }}>
                  {item.answer}
                </div>
              </div>
            ))}

            {messages.map((m) => (
              <div key={m.id} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {m.message_body && (
                  <div style={{ alignSelf: 'flex-end', maxWidth: '82%', background: primaryColor, color: '#FFFFFF', padding: '8px 12px', borderRadius: '14px 14px 4px 14px', fontSize: '12.5px', lineHeight: 1.4 }}>
                    {m.message_body}
                  </div>
                )}
                {m.reply_text && (
                  <div style={{ alignSelf: 'flex-start', maxWidth: '86%', background: '#FFFFFF', color: '#0F172A', padding: '9px 12px', borderRadius: '14px 14px 14px 4px', border: '1px solid #E2E8F0', fontSize: '12.5px', lineHeight: 1.4 }}>
                    {m.reply_text}
                  </div>
                )}
              </div>
            ))}
          </>
        )}
        <div ref={endRef} />
      </div>

      {/* Composer */}
      <form onSubmit={handleSend} style={{ padding: '10px 12px', background: '#FFFFFF', borderTop: '1px solid #E2E8F0', display: 'flex', gap: '8px', alignItems: 'center' }}>
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder="Message concierge team..."
          style={{
            flex: 1,
            padding: '9px 12px',
            borderRadius: '999px',
            border: '1px solid #CBD5E1',
            fontSize: '13px',
            outline: 'none'
          }}
        />
        <button
          type="submit"
          disabled={!inputText.trim() || sending || !sessionToken}
          style={{
            width: '38px',
            height: '38px',
            borderRadius: '50%',
            border: 'none',
            background: primaryColor,
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: inputText.trim() && !sending ? 'pointer' : 'not-allowed',
            opacity: inputText.trim() && !sending ? 1 : 0.55
          }}
        >
          <Send size={15} />
        </button>
      </form>
    </div>
  );
}
