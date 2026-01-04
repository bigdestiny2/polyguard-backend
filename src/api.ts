import express from 'express';
import cors from 'cors';
import { Database } from './database';
import { PolymarketWebSocket } from './websocket';

export function createAPIServer(db: Database, ws: PolymarketWebSocket) {
  const app = express();
  
  app.use(cors({ origin: '*' }));
  app.use(express.json());
  
  app.get('/', (req, res) => {
    res.json({
      status: 'ok',
      service: 'polyguard-backend',
      version: '1.0.0',
      endpoints: [
        'GET /health',
        'GET /api/transactions',
        'GET /api/anomalies',
        'GET /api/stats',
        'GET /api/markets',
      ],
    });
  });
  
  app.get('/health', (req, res) => {
    const wsStats = ws.getStats();
    const dbStats = db.getStats();
    
    res.json({
      status: wsStats.connected ? 'healthy' : 'degraded',
      websocket: wsStats,
      database: dbStats,
    });
  });
  
  app.get('/api/transactions', (req, res) => {
    try {
      const limit = Math.min(parseInt(req.query.limit as string) || 100, 1000);
      const data = db.getRecentTransactions(limit);
      res.json({ success: true, count: data.length, data });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });
  
  app.get('/api/transactions/24h', (req, res) => {
    try {
      const data = db.getTransactions24h();
      res.json({ success: true, count: data.length, data });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });
  
  app.get('/api/transactions/wallet/:address', (req, res) => {
    try {
      const limit = Math.min(parseInt(req.query.limit as string) || 100, 500);
      const data = db.getTransactionsByWallet(req.params.address, limit);
      res.json({ success: true, count: data.length, data });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });
  
  app.get('/api/transactions/market/:id', (req, res) => {
    try {
      const limit = Math.min(parseInt(req.query.limit as string) || 100, 500);
      const data = db.getTransactionsByMarket(req.params.id, limit);
      res.json({ success: true, count: data.length, data });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });
  
  app.get('/api/anomalies', (req, res) => {
    try {
      const data = db.getAllAnomalies();
      res.json({ success: true, count: data.length, data });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });
  
  app.get('/api/anomalies/severity/:level', (req, res) => {
    try {
      const data = db.getAnomaliesBySeverity(req.params.level.toUpperCase());
      res.json({ success: true, count: data.length, data });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });
  
  app.get('/api/stats', (req, res) => {
    try {
      res.json({
        success: true,
        websocket: ws.getStats(),
        database: db.getStats(),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });
  
  app.get('/api/markets', (req, res) => {
    try {
      const data = ws.getMarkets();
      res.json({ success: true, count: data.length, data });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });
  
  return app;
}
