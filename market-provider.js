const symbols = [
  { symbol: 'XAUUSD', providerSymbol: 'XAU/USD' },
  { symbol: 'EURUSD', providerSymbol: 'EUR/USD' },
  { symbol: 'GBPUSD', providerSymbol: 'GBP/USD' },
  { symbol: 'BTCUSD', providerSymbol: 'BTC/USD' },
  { symbol: 'USDJPY', providerSymbol: 'USD/JPY' },
  { symbol: 'WTI', providerSymbol: 'WTI' }
];

async function fetchTwelveDataMarket(apiKey, fetchImpl = fetch) {
  const results = await Promise.all(symbols.map(async item => {
    try {
      const url = new URL('https://api.twelvedata.com/quote');
      url.search = new URLSearchParams({ symbol: item.providerSymbol, apikey: apiKey }).toString();
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(7000) });
      const data = await response.json();
      if (!response.ok || data.status === 'error' || data.code) {
        throw new Error(data.message || `HTTP ${response.status}`);
      }

      const value = Number(data.close ?? data.price);
      if (!Number.isFinite(value)) throw new Error('Harga tidak tersedia untuk simbol ini.');

      const percentChange = Number(data.percent_change);
      return {
        item: {
          symbol: item.symbol,
          price: String(data.close ?? data.price),
          change: Number.isFinite(percentChange) ? `${percentChange > 0 ? '+' : ''}${percentChange.toFixed(2)}%` : '',
          direction: Number.isFinite(percentChange) ? (percentChange > 0 ? 'up' : percentChange < 0 ? 'down' : 'flat') : 'flat'
        }
      };
    } catch (error) {
      const message = String(error.message || 'Koneksi ke penyedia gagal.')
        .replaceAll(apiKey, '[redacted]')
        .slice(0, 160);
      return {
        item: { symbol: item.symbol, price: '—', change: '', direction: 'flat' },
        error: `${item.symbol}: ${message}`
      };
    }
  }));

  const items = results.map(result => result.item);
  const errors = results.filter(result => result.error).map(result => result.error);
  const live = items.some(item => item.price !== '—');

  return {
    live,
    message: live
      ? (errors.length ? 'Sebagian simbol tidak tersedia dari Twelve Data.' : '')
      : `Twelve Data gagal memuat harga. ${errors[0] || 'Periksa pengaturan API.'}`,
    items
  };
}

module.exports = { fetchTwelveDataMarket };
