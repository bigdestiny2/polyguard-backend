import dotenv from 'dotenv';
dotenv.config();

import { PolymarketWebSocket } from './websocket';
import { Database } from './database';
import { DetectionEngine } from './detection';
import { AlertManager } from './alerts';
import { createAPIServer } from './api';

async function main() {
  console.log('🚀 PolyGuard Backend Starting...');
  console.log(`📅 ${new Date().toISOString()}`);
  console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
  
  // Initialize database
  const db = new Database();
  await db.initialize();
  console.log('✅ Database initialized');
  
  // Initialize alert manager
  const alerts = new AlertManager({
    telegramToken: process.env.TELEGRAM_BOT_TOKEN,
    telegramChatId: process.env.TELEGRAM_CHAT_ID,
    discordWebhook: process.env.DISCORD_WEBHOOK_URL,
  });
  
  // Initialize detection engine
  const detector = new DetectionEngine(db, alerts);
  
  // Initialize WebSocket
  const ws = new PolymarketWebSocket({
    proxyUrl: process.env.PROXY_URL || 'https://misty-hill-08bsda.bigdestiny-bd.workers.dev',
    maxMarkets: parseInt(process.env.MAX_MARKETS || '100'),
    onTrade: async (trade: any) => {
      await detector.analyze(trade);
    },
    onStatusChange: (status: string) => {
      console.log(`[WS] Status changed: ${status}`);
    },
  });
  
  // Connect WebSocket
  await ws.connect();
  console.log('✅ WebSocket connected');
  
  // Start API server
  const port = parseInt(process.env.PORT || '3001');
  const app = createAPIServer(db, ws);
  
  app.listen(port, '0.0.0.0', () => {
    console.log(`✅ API server running on port ${port}`);
    console.log('');
    console.log('═══════════════════════════════════════');
    console.log('🟢 PolyGuard Backend is now running 24/7!');
    console.log('═══════════════════════════════════════');
    console.log('');
  });
  
  // Graceful shutdown
  const shutdown = async () => {
    console.log('\n⏹️ Shutting down gracefully...');
    ws.close();
    await db.close();
    console.log('👋 Goodbye!');
    process.exit(0);
  };
  
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('❌ Fatal error:', err);
  process.exit(1);
});
