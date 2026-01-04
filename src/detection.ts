import { Database } from './database';
import { AlertManager } from './alerts';

export class DetectionEngine {
  private db: Database;
  private alerts: AlertManager;
  private recentTrades: Map<string, any[]> = new Map();
  private tradeCount = 0;

  constructor(db: Database, alerts: AlertManager) {
    this.db = db;
    this.alerts = alerts;
  }

  async analyze(trade: any): Promise<void> {
    this.tradeCount++;
    
    const txId = this.db.saveTransaction(trade);
    
    const wallet = trade.maker || trade.taker || trade.user || 'unknown';
    const price = parseFloat(trade.price) || 0;
    const size = parseFloat(trade.size) || 0;
    const amount = price * size;
    const marketId = trade.asset_id || trade.market_id || 'unknown';
    const marketName = trade.marketName || 'Unknown';
    
    if (!this.recentTrades.has(wallet)) {
      this.recentTrades.set(wallet, []);
    }
    const walletTrades = this.recentTrades.get(wallet)!;
    walletTrades.push({ ...trade, txId, amount, timestamp: Date.now() });
    
    const tenMinutesAgo = Date.now() - 10 * 60 * 1000;
    this.recentTrades.set(wallet, walletTrades.filter(t => t.timestamp > tenMinutesAgo));
    
    if (this.tradeCount % 1000 === 0) {
      this.cleanupWalletCache();
    }
    
    const anomalies: any[] = [];
    
    // Rule 1: Large trade
    if (amount >= 10000) {
      anomalies.push({
        id: `anomaly_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        timestamp: Date.now(),
        type: 'LARGE_TRADE',
        severity: amount >= 50000 ? 'HIGH' : amount >= 25000 ? 'MEDIUM' : 'LOW',
        description: `Large trade: $${amount.toFixed(2)} on ${marketName}`,
        transactionId: txId,
        walletAddress: wallet,
        marketId,
        marketName,
        amount,
        metadata: { price, size, side: trade.side },
      });
    }
    
    // Rule 2: Rapid trading
    const recentWalletTrades = this.recentTrades.get(wallet) || [];
    const fiveMinutesAgo = Date.now() - 5 * 60 * 1000;
    const recentCount = recentWalletTrades.filter(t => t.timestamp > fiveMinutesAgo).length;
    
    if (recentCount >= 5 && recentCount % 5 === 0) {
      const totalVolume = recentWalletTrades
        .filter(t => t.timestamp > fiveMinutesAgo)
        .reduce((sum, t) => sum + (t.amount || 0), 0);
      
      anomalies.push({
        id: `anomaly_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        timestamp: Date.now(),
        type: 'RAPID_TRADING',
        severity: recentCount >= 10 ? 'HIGH' : 'MEDIUM',
        description: `Rapid trading: ${recentCount} trades in 5min, volume $${totalVolume.toFixed(2)}`,
        transactionId: txId,
        walletAddress: wallet,
        marketId,
        marketName,
        amount: totalVolume,
        metadata: { tradeCount: recentCount },
      });
    }
    
    // Rule 3: High conviction
    if ((price > 0.90 || price < 0.10) && amount >= 5000) {
      anomalies.push({
        id: `anomaly_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        timestamp: Date.now(),
        type: 'HIGH_CONVICTION',
        severity: amount >= 20000 ? 'HIGH' : 'MEDIUM',
        description: `High conviction: $${amount.toFixed(2)} at ${(price * 100).toFixed(1)}%`,
        transactionId: txId,
        walletAddress: wallet,
        marketId,
        marketName,
        amount,
        metadata: { price, size, side: trade.side },
      });
    }
    
    for (const anomaly of anomalies) {
      this.db.saveAnomaly(anomaly);
      
      if (anomaly.severity !== 'LOW') {
        await this.alerts.sendAlert(anomaly);
      }
      
      console.log(`[ALERT] ${anomaly.severity}: ${anomaly.type} - ${anomaly.description}`);
    }
    
    if (this.tradeCount % 100 === 0) {
      console.log(`[Detection] Processed ${this.tradeCount} trades, tracking ${this.recentTrades.size} wallets`);
    }
  }

  private cleanupWalletCache(): void {
    const tenMinutesAgo = Date.now() - 10 * 60 * 1000;
    let cleaned = 0;
    
    for (const [wallet, trades] of this.recentTrades.entries()) {
      const recent = trades.filter(t => t.timestamp > tenMinutesAgo);
      if (recent.length === 0) {
        this.recentTrades.delete(wallet);
        cleaned++;
      } else {
        this.recentTrades.set(wallet, recent);
      }
    }
    
    if (cleaned > 0) {
      console.log(`[Detection] Cleaned ${cleaned} inactive wallets from cache`);
    }
  }
}
