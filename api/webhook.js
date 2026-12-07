// 柏輝木品 中繼 API - 轉發請求到 Apps Script
// v2（2026-12）：
//  1. Google 回傳的不是 JSON（錯誤頁、逾時、權限頁）一律回報「失敗」並說明原因，不再假裝成功
//     （舊版這種情況回 success:true，手機顯示送出成功、試算表卻沒有資料）
//  2. 紀錄檔不再寫入整包內容（裡面有客戶姓名、電話與金鑰），只記動作名稱與錯誤
//  3. 等 Apps Script 最多 55 秒（vercel.json 設 maxDuration 60）；逾時提醒先確認試算表再重送

const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbyPhOwgDzOovYi6uUByBsuuX7ZqgkOXpbLLDokjZPTN8RsG5vZKaVE0wxvE7IvuLeLhow/exec';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Method not allowed' });

  const body = (req.body && typeof req.body === 'object') ? req.body : {};
  const action = body.action || (body.data ? '新增訂單' : '未知動作');

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 55000);
    let response, text;
    try {
      response = await fetch(APPS_SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body),
        redirect: 'follow',
        signal: ctrl.signal
      });
      text = await response.text();
    } finally {
      clearTimeout(timer);
    }

    let parsed = null;
    try { parsed = JSON.parse(text); } catch (e) { parsed = null; }
    if (parsed && typeof parsed === 'object') {
      if (!parsed.success) console.warn(`[${action}] 系統回報失敗：${String(parsed.error || '').slice(0, 200)}`);
      return res.status(200).json(parsed);
    }

    // 不是 JSON：Google 的錯誤頁或登入頁
    const page = String(text || '');
    let hint = '系統暫時沒有回應，資料可能沒有寫入，請稍後再送一次';
    if (/accounts\.google\.com|ServiceLogin|登入/i.test(page)) hint = '系統權限設定有變動，資料沒有寫入，請通知管理者';
    else if (/timed out|timeout|exceeded|逾時/i.test(page)) hint = '系統忙碌逾時，請先確認試算表有沒有這筆，再決定要不要重送';
    console.error(`[${action}] 回傳不是 JSON（HTTP ${response.status}）：${page.replace(/\s+/g, ' ').slice(0, 150)}`);
    return res.status(200).json({ success: false, error: hint });

  } catch (err) {
    const timedOut = err && err.name === 'AbortError';
    console.error(`[${action}] 轉發錯誤：${err && err.message}`);
    return res.status(200).json({
      success: false,
      error: timedOut ? '系統忙碌逾時，請先確認試算表有沒有這筆，再決定要不要重送' : `連線失敗：${err && err.message}`
    });
  }
}
