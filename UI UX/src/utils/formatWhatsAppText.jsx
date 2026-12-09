import React from 'react';

/**
 * Renders WhatsApp-style *bold*, _italic_, ~strike~, `code`, and URLs safely
 * as React nodes without innerHTML injection, preserving line breaks.
 */
export function formatWhatsAppText(text) {
  if (!text) return '';
  const str = String(text);
  const lines = str.split('\n');

  return lines.map((line, lineIdx) => {
    const parts = [];
    let matchIdx = 0;
    const regex = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|`[^`\n]+`|https?:\/\/[^\s]+)/g;
    let lastIndex = 0;
    let match;

    while ((match = regex.exec(line)) !== null) {
      if (match.index > lastIndex) {
        parts.push(line.slice(lastIndex, match.index));
      }
      const token = match[0];
      if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
        parts.push(<strong key={`b_${lineIdx}_${matchIdx++}`}>{token.slice(1, -1)}</strong>);
      } else if (token.startsWith('_') && token.endsWith('_') && token.length > 2) {
        parts.push(<em key={`i_${lineIdx}_${matchIdx++}`}>{token.slice(1, -1)}</em>);
      } else if (token.startsWith('~') && token.endsWith('~') && token.length > 2) {
        parts.push(<del key={`s_${lineIdx}_${matchIdx++}`}>{token.slice(1, -1)}</del>);
      } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
        parts.push(
          <code
            key={`c_${lineIdx}_${matchIdx++}`}
            style={{ background: 'rgba(15,23,42,0.06)', padding: '1px 4px', borderRadius: '4px', fontSize: '0.9em' }}
          >
            {token.slice(1, -1)}
          </code>
        );
      } else if (token.startsWith('http://') || token.startsWith('https://')) {
        parts.push(
          <a
            key={`a_${lineIdx}_${matchIdx++}`}
            href={token}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'inherit', textDecoration: 'underline', fontWeight: 600 }}
          >
            {token}
          </a>
        );
      }
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < line.length) {
      parts.push(line.slice(lastIndex));
    }

    return (
      <React.Fragment key={lineIdx}>
        {parts.length > 0 ? parts : ' '}
        {lineIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

export default formatWhatsAppText;
