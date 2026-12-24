// Content type recognition. It only labels content; it never changes it.
const TYPE_NAMES = { text: 'Text', number: 'Number', phone: 'Phone number', email: 'Email address', url: 'Link', code: 'Code' };
/** @param {string} text @returns {keyof typeof TYPE_NAMES} */
function detectType(text) {
  const t = text.trim();
  if (!t) return 'text';
  if (!t.includes('\n')) {
    if (/^https?:\/\/\S+$/i.test(t)) return 'url';
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t)) return 'email';
    const digits = t.replace(/\D/g, '').length;
    if (/^(\+\d|\(\d|\d+[ -])[\d ()-]*\d$/.test(t) && digits >= 7 && digits <= 15) return 'phone';
    if (/^[-+]?(\d{1,3}(,\d{2,3})+|\d+)(\.\d+)?$/.test(t)) return 'number';
  }
  const signs = [
    /^\s*(const|let|var|function|class|import|export|def|public|private|#include|SELECT|INSERT|UPDATE)\b/m,
    /[;{}]\s*$/m, /=>|===|!==|::|<\/[a-z]+>/i, /^\s*(if|for|while)\s*\(/m, /^\s*(npm|git|sudo|cd|docker|pip) \S+/m
  ].filter(r => r.test(t)).length;
  return signs >= 2 || /^\s*(npm|git|sudo|docker|pip) \S+/.test(t) ? 'code' : 'text';
}
if (typeof module !== 'undefined') module.exports = { detectType, TYPE_NAMES };
