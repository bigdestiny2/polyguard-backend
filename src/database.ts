import initSqlJs from 'sql.js';

let db: any = null;
let cleanupInterval: any = null;

export class Database {
  async initialize(): Promise<void> {
    const SQL = await initSqlJs();
    db = new SQL.Database();
    
    console.log('[DB] Using in-memory SQLite database');
    
    db.run(`
      CREATE TABLE IF NOT EXISTS transactions (
        id TEXT PRIMARY KEY,
        timestamp INTEGER NOT NULL,
        wallet_address TEXT,
        market_id TEXT,
        market_name TEXT,
        market_category TEXT,
        amount REAL,
        size REAL,
        side TEXT,
        price REAL,
        raw_data TEXT,
        created_at INTEGER
      )
    `);
    
    db.run(`CREATE INDEX IF NOT EXISTS idx_tx_timestamp ON transactions(timestamp)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_tx_wallet ON transactions(wallet_address)`);
    
    db.run(`
      CREATE TABLE IF NOT EXISTS anomalies (
        id TEXT PRIMARY KEY,
        timestamp INTEGER NOT NULL,
        type TEXT NOT NULL,
        severity TEXT NOT NULL,
        description TEXT,
        transaction_id TEXT,
        wallet_address TEXT,
        market_id TEXT,
        market_name TEXT,
        amount REAL,
        metadata TEXT,
        created_at INTEGER
      )
    `);
    
    db.run(`CREATE INDEX IF NOT EXISTS idx_anomaly_timestamp ON anomalies(timestamp)`);
    db.run(`CREATE INDEX IF NOT EXISTS idx_anomaly_severity ON anomalies(severity)`);
    
    // Cleanup every 5 minutes
    cleanupInterval = setInterval(() => this.cleanup(), 5 * 60 * 1000);
  }

  saveTransaction(trade: any): string {
    const id = trade.id || `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const timestamp = trade.timestamp || Date.now();
    const price = parseFloat(trade.price) || 0;
    const size = parseFloat(trade.size) || 0;
    
    db.run(
      `INSERT OR REPLACE INTO transactions 
       (id, timestamp, wallet_address, market_id, market_name, market_category, amount, size, side, price, raw_data, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        timestamp,
        trade.maker || trade.taker || trade.user || 'unknown',
        trade.asset_id || trade.market_id || 'unknown',
        trade.marketName || 'Unknown',
        trade.marketCategory || 'Unknown',
        price * size,
        size,
        trade.side || 'UNKNOWN',
        price,
        JSON.stringify(trade),
        Date.now()
      ]
    );
    
    return id;
  }

  saveAnomaly(anomaly: any): void {
    db.run(
      `INSERT OR REPLACE INTO anomalies 
       (id, timestamp, type, severity, description, transaction_id, wallet_address, market_id, market_name, amount, metadata, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        anomaly.id,
        anomaly.timestamp,
        anomaly.type,
        anomaly.severity,
        anomaly.description,
        anomaly.transactionId,
        anomaly.walletAddress,
        anomaly.marketId,
        anomaly.marketName,
        anomaly.amount,
        JSON.stringify(anomaly.metadata || {}),
        Date.now()
      ]
    );
  }

  private queryAll(sql: string, params: any[] = []): any[] {
    const stmt = db.prepare(sql);
    if (params.length > 0) {
      stmt.bind(params);
    }
    
    const results: any[] = [];
    while (stmt.step()) {
      const row = stmt.getAsObject();
      results.push(row);
    }
    stmt.free();
    
    return results;
  }

  private queryOne(sql: string, params: any[] = []): any {
    const results = this.queryAll(sql, params);
    return results[0] || null;
  }

  getRecentTransactions(limit: number = 100): any[] {
    return this.queryAll(`SELECT * FROM transactions ORDER BY timestamp DESC LIMIT ?`, [limit]);
  }

  getTransactions24h(): any[] {
    const cutoff = Date.now() - (24 * 60 * 60 * 1000);
    return this.queryAll(`SELECT * FROM transactions WHERE timestamp > ? ORDER BY timestamp DESC`, [cutoff]);
  }

  getTransactionsByWallet(wallet: string, limit: number = 100): any[] {
    return this.queryAll(`SELECT * FROM transactions WHERE wallet_address = ? ORDER BY timestamp DESC LIMIT ?`, [wallet, limit]);
  }

  getTransactionsByMarket(marketId: string, limit: number = 100): any[] {
    return this.queryAll(`SELECT * FROM transactions WHERE market_id = ? ORDER BY timestamp DESC LIMIT ?`, [marketId, limit]);
  }

  getAllAnomalies(): any[] {
    return this.queryAll(`SELECT * FROM anomalies ORDER BY timestamp DESC`);
  }

  getAnomaliesBySeverity(severity: string): any[] {
    return this.queryAll(`SELECT * FROM anomalies WHERE severity = ? ORDER BY timestamp DESC`, [severity]);
  }

  getStats() {
    const txCount = this.queryOne('SELECT COUNT(*) as count FROM transactions');
    const cutoff = Date.now() - (24 * 60 * 60 * 1000);
    const tx24hCount = this.queryOne('SELECT COUNT(*) as count FROM transactions WHERE timestamp > ?', [cutoff]);
    const anomalyCount = this.queryOne('SELECT COUNT(*) as count FROM anomalies');
    const highSeverityCount = this.queryOne("SELECT COUNT(*) as count FROM anomalies WHERE severity = 'HIGH'");
    
    return {
      totalTransactions: txCount?.count || 0,
      transactions24h: tx24hCount?.count || 0,
      totalAnomalies: anomalyCount?.count || 0,
      highSeverityAnomalies: highSeverityCount?.count || 0,
    };
  }

  private cleanup(): void {
    const cutoff = Date.now() - (24 * 60 * 60 * 1000);
    db.run('DELETE FROM transactions WHERE timestamp < ?', [cutoff]);
    
    const remaining = this.queryOne('SELECT COUNT(*) as count FROM transactions');
    console.log(`[DB] Cleanup complete. Transactions: ${remaining?.count || 0}`);
  }

  async close(): Promise<void> {
    if (cleanupInterval) {
      clearInterval(cleanupInterval);
    }
    if (db) {
      db.close();
    }
  }
}
