// Mở link rút gọn (me-qr, bit.ly…) ở phía máy chủ và tìm link Google Drive phía sau.
const MAX_HOPS = 6;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const DRIVE_RE = /https?:\/\/(?:drive|docs)\.google\.com\/(?:file\/d\/[\w-]+|open\?id=[\w-]+|uc\?[^"'\s<>]*id=[\w-]+)[^"'\s<>\\]*/i;

function safeUrl(raw) {
  let u;
  try { u = new URL(raw); } catch (e) { return null; }
  const allowLocal = process.env.RESOLVE_ALLOW_LOCAL === '1';
  if (!allowLocal) {
    if (u.protocol !== 'https:') return null;
    const h = u.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return null;
    if (/^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[')) return null; // chặn địa chỉ IP
  }
  return u;
}
const isDrive = (u) => /(^|\.)(drive|docs)\.google\.com$/i.test(new URL(u).hostname);
const json = (code, body) => ({
  statusCode: code,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300' },
  body: JSON.stringify(body),
});

exports.handler = async (event) => {
  const raw = (event.queryStringParameters || {}).u || '';
  let cur = safeUrl(raw);
  if (!cur) return json(400, { error: 'link không hợp lệ' });
  try {
    for (let i = 0; i < MAX_HOPS; i++) {
      if (isDrive(cur.href)) return json(200, { url: cur.href, drive: cur.href });
      const res = await fetch(cur.href, {
        redirect: 'manual',
        headers: { 'user-agent': UA, accept: 'text/html,*/*' },
        signal: AbortSignal.timeout(6000),
      });
      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        const next = safeUrl(new URL(loc, cur.href).href);
        if (!next) return json(200, { url: cur.href, drive: null });
        cur = next;
        continue;
      }
      // Trang trung gian: tìm link Drive trong nội dung (meta refresh, script chuyển hướng…)
      const text = (await res.text()).slice(0, 300000)
        .replace(/\\\//g, '/').replace(/\\u0026/g, '&').replace(/&amp;/g, '&');
      const m = text.match(DRIVE_RE);
      if (m) return json(200, { url: cur.href, drive: m[0] });
      return json(200, { url: cur.href, drive: null });
    }
    return json(200, { url: cur.href, drive: null });
  } catch (e) {
    return json(200, { url: raw, drive: null, error: String(e && e.message || e) });
  }
};
