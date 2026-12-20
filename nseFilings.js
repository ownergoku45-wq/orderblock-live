/**
 * server/nseFilings.js
 * Fetches official NSE Corporate Announcements & classifies them using the
 * Top 5 Bullish News Tricks (Order Wins, Earnings Beats, Buybacks/Approvals,
 * Sector Tailwinds, Price/VWAP confirmation).
 */

const CATALYST_RULES = [
  { type: '"Surprise + Size" Order Wins & Contracts', regex: /order|contract|award|epc|bagged|letter of intent|loi/i },
  { type: 'Earnings Beats, Margin Expansion & Guidance', regex: /financial results|ebitda|margin|guidance|revenue growth/i },
  { type: 'Regulatory Approvals, USFDA & Buybacks', regex: /usfda|approval|clearance|buyback|bonus|dividend|patent/i },
  { type: 'Expansion, Capex & Strategic JV', regex: /capex|expansion|commissioning|joint venture|acquisition/i }
];

async function fetchNseAnnouncements() {
  const url = 'https://www.nseindia.com/api/corporate-announcements?index=equities';
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
    'Accept': 'application/json',
    'Referer': 'https://www.nseindia.com/companies-listing/corporate-filings-announcements'
  };

  try {
    // Step 1: Warm NSE session cookie
    const homeRes = await fetch('https://www.nseindia.com', { headers });
    const cookies = homeRes.headers.get('set-cookie') || '';
    // Step 2: Fetch announcements JSON
    const res = await fetch(url, { headers: { ...headers, Cookie: cookies } });
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];

    return data.slice(0, 60).map(item => {
      const text = `${item.desc || ''} ${item.attchmntText || ''}`.trim();
      const matched = CATALYST_RULES.find(r => r.regex.test(text));
      return {
        symbol: item.symbol,
        time: item.an_dt,
        newsType: matched ? matched.type : 'Corporate Filing',
        newsText: text.slice(0, 180)
      };
    });
  } catch (err) {
    console.warn('[NSE Filings] Poll skipped:', err.message);
    return [];
  }
}

module.exports = { fetchNseAnnouncements };
