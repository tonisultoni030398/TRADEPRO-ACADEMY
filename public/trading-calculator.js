(function (root) {
  function calculateTradePlan({ balance, riskPercent, stopLossPips, pipValuePerLot, riskReward }) {
    const values = [balance, riskPercent, stopLossPips, pipValuePerLot, riskReward];
    if (!values.every(Number.isFinite) || values.some(value => value <= 0) || riskPercent > 100) {
      throw new RangeError('Masukkan angka positif yang valid; risiko saldo maksimal 100%.');
    }

    const riskBudget = balance * riskPercent / 100;
    const rawLots = riskBudget / (stopLossPips * pipValuePerLot);
    const lotUnits = rawLots * 100;
    if (!Number.isFinite(riskBudget) || !Number.isFinite(lotUnits)) {
      throw new RangeError('Angka terlalu besar untuk dihitung.');
    }

    const lots = Math.floor(lotUnits + 1e-10) / 100;
    const actualRisk = lots * stopLossPips * pipValuePerLot;
    const targetPips = stopLossPips * riskReward;
    const targetReward = actualRisk * riskReward;
    if (![actualRisk, targetPips, targetReward].every(Number.isFinite)) {
      throw new RangeError('Angka terlalu besar untuk dihitung.');
    }

    return {
      lots,
      riskBudget,
      actualRisk,
      targetPips,
      targetReward,
      belowMinimumLot: lots < 0.01
    };
  }

  root.calculateTradePlan = calculateTradePlan;
  if (typeof module !== 'undefined' && module.exports) module.exports = { calculateTradePlan };
})(typeof window === 'undefined' ? globalThis : window);
