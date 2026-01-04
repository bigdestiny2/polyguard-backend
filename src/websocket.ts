import WebSocket from 'ws';

interface WebSocketConfig {
  proxyUrl: string;
  maxMarkets: number;
  onTrade: (trade: any) => void;
  onStatusChange?: (status: string) => void;
}

interface MarketInfo {
  id: string;
  name: string;
  category: string;
  tokenIds: string[];
}

export class PolymarketWebSocket {
  private ws: WebSocket | null = null;
  private config: WebSocketConfig;
  private tokenIds: string[] = [];
  private markets: MarketInfo[] = [];
  private reconnectAttempts = 0;
  private isRunning = false;
  
  private heartbeatInterval: any = null;
  private reconnectTimeout: any = null;
  private healthCheckInterval: any = null;
  private marketRefreshInterval: any = null;
  
  private connectedAt: Date | null = null;
  private lastMessageAt: Date | null = null;
  private messagesReceived = 0;
  private tradesReceived = 0;
  private totalReconnects = 0;

  constructor(config: WebSocketConfig) {
    this.config = config;
  }

  async connect(): Promise<void> {
    console.log('[WS] Fetching markets...');
    console.log(`[WS] Using proxy: ${this.config.proxyUrl}`);
    
    await this.refreshMarkets();
    
    if (this.tokenIds.length === 0) {
      throw new Error('No market tokens found - check proxy URL');
    }
    
    console.log(`[WS] Loaded ${this.tokenIds.length} tokens from ${this.markets.length} markets`);
    
    this.isRunning = true;
    this.createConnection();
    this.startHealthCheck();
    this.startMarketRefresh();
  }

  private async refreshMarkets(): Promise<void> {
    const CATEGORIES = [
      { name: 'politics', tagId: 2 },
      { name: 'finance', tagId: 120 },
      { name: 'tech', tagId: 1401 },
    ];
    
    const allMarkets: MarketInfo[] = [];
    const allTokens: string[] = [];
    
    for (const cat of CATEGORIES) {
      try {
        const url = `${this.config.proxyUrl}/gamma/events?tag_id=${cat.tagId}&closed=false&active=true&order=volume24hr&ascending=false&limit=150`;
        
        console.log(`[WS] Fetching ${cat.name}...`);
        
        const response = await fetch(url, {
          headers: { 'Accept': 'application/json' },
        });
        
        if (!response.ok) {
          console.error(`[WS] Failed to fetch ${cat.name}: HTTP ${response.status}`);
          continue;
        }
        
        const events = await response.json() as any[];
        
        events.forEach((event: any) => {
          const markets = event.markets || [];
          markets.forEach((market: any) => {
            let tokenIds: string[] = [];
            
            if (market.clobTokenIds) {
              try {
                tokenIds = typeof market.clobTokenIds === 'string' 
                  ? JSON.parse(market.clobTokenIds) 
                  : market.clobTokenIds;
              } catch (e) {}
            }
            
            if (tokenIds.length > 0) {
              allMarkets.push({
                id: market.id || tokenIds[0],
                name: market.groupItemTitle || market.question || event.title || 'Unknown',
                category: cat.name,
                tokenIds,
              });
              allTokens.push(...tokenIds);
            }
          });
        });
        
        console.log(`[WS] ${cat.name}: ${events.length} events loaded`);
      } catch (err: any) {
        console.error(`[WS] Failed to fetch ${cat.name}:`, err.message);
      }
    }
    
    this.markets = allMarkets.slice(0, this.config.maxMarkets);
    this.tokenIds = [...new Set(allTokens)].slice(0, 450);
  }

  private createConnection(): void {
    if (!this.isRunning) return;
    
    this.cleanup();
    this.config.onStatusChange?.('CONNECTING');
    
    console.log('[WS] Connecting to Polymarket WebSocket...');
    
    try {
      this.ws = new WebSocket('wss://ws-subscriptions-clob.polymarket.com/ws/market');
      
      this.ws.on('open', () => {
        console.log('[WS] ✅ Connected to Polymarket');
        this.connectedAt = new Date();
        this.reconnectAttempts = 0;
        this.config.onStatusChange?.('CONNECTED');
        
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({
            type: 'market',
            assets_ids: this.tokenIds,
          }));
          console.log(`[WS] ✅ Subscribed to ${this.tokenIds.length} tokens`);
        }
        
        this.startHeartbeat();
      });
      
      this.ws.on('message', (data: any) => {
        this.lastMessageAt = new Date();
        this.messagesReceived++;
        
        try {
          const parsed = JSON.parse(data.toString());
          const eventType = parsed.event_type || parsed.type;
          
          if (['last_trade_price', 'fill', 'trade', 'price_change'].includes(eventType)) {
            this.tradesReceived++;
            
            const assetId = parsed.asset_id || parsed.token_id;
            const market = this.markets.find(m => m.tokenIds.includes(assetId));
            
            this.config.onTrade({
              ...parsed,
              marketName: market?.name || 'Unknown',
              marketCategory: market?.category || 'Unknown',
            });
          }
        } catch (e) {}
      });
      
      this.ws.on('error', (err: any) => {
        console.error('[WS] ❌ Error:', err.message);
      });
      
      this.ws.on('close', (code: number, reason: any) => {
        console.log(`[WS] Connection closed: ${code} - ${reason || 'No reason'}`);
        this.config.onStatusChange?.('DISCONNECTED');
        this.scheduleReconnect();
      });
      
    } catch (err: any) {
      console.error('[WS] Connection error:', err.message);
      this.scheduleReconnect();
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    
    this.heartbeatInterval = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ type: 'ping' }));
        } catch (e) {}
      }
    }, 15000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }

  private startHealthCheck(): void {
    this.healthCheckInterval = setInterval(() => {
      if (this.lastMessageAt) {
        const staleMs = Date.now() - this.lastMessageAt.getTime();
        if (staleMs > 90000) {
          console.log(`[WS] ⚠️ Stale connection (${Math.round(staleMs/1000)}s without data)`);
          this.forceReconnect();
          return;
        }
      }
      
      const uptime = this.connectedAt 
        ? Math.round((Date.now() - this.connectedAt.getTime()) / 1000)
        : 0;
      
      console.log(`[WS] 📊 Stats: uptime=${this.formatDuration(uptime)}, messages=${this.messagesReceived}, trades=${this.tradesReceived}, reconnects=${this.totalReconnects}`);
      
    }, 60000);
  }

  private startMarketRefresh(): void {
    this.marketRefreshInterval = setInterval(async () => {
      console.log('[WS] 🔄 Refreshing market list...');
      await this.refreshMarkets();
      
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({
          type: 'market',
          assets_ids: this.tokenIds,
        }));
        console.log(`[WS] ✅ Resubscribed to ${this.tokenIds.length} tokens`);
      }
    }, 30 * 60 * 1000);
  }

  private formatDuration(seconds: number): string {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    
    if (hours > 0) return `${hours}h ${minutes}m`;
    if (minutes > 0) return `${minutes}m ${secs}s`;
    return `${secs}s`;
  }

  private scheduleReconnect(): void {
    if (!this.isRunning) return;
    
    this.reconnectAttempts++;
    this.totalReconnects++;
    
    const delay = Math.min(1000 * Math.pow(1.5, this.reconnectAttempts - 1), 30000);
    console.log(`[WS] 🔄 Reconnecting in ${Math.round(delay/1000)}s (attempt ${this.reconnectAttempts})`);
    
    this.config.onStatusChange?.('RECONNECTING');
    
    this.reconnectTimeout = setTimeout(() => {
      this.createConnection();
    }, delay);
  }

  private forceReconnect(): void {
    console.log('[WS] 🔄 Force reconnecting...');
    this.cleanup();
    this.reconnectAttempts = 0;
    this.createConnection();
  }

  private cleanup(): void {
    this.stopHeartbeat();
    
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
    
    if (this.ws) {
      this.ws.removeAllListeners();
      if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
        try { this.ws.close(); } catch (e) {}
      }
      this.ws = null;
    }
  }

  close(): void {
    console.log('[WS] Closing permanently');
    this.isRunning = false;
    
    if (this.healthCheckInterval) clearInterval(this.healthCheckInterval);
    if (this.marketRefreshInterval) clearInterval(this.marketRefreshInterval);
    
    this.cleanup();
  }

  getStats() {
    return {
      connected: this.ws?.readyState === WebSocket.OPEN,
      status: this.ws?.readyState === WebSocket.OPEN ? 'CONNECTED' : 'DISCONNECTED',
      connectedAt: this.connectedAt?.toISOString() || null,
      lastMessageAt: this.lastMessageAt?.toISOString() || null,
      uptimeSeconds: this.connectedAt ? Math.round((Date.now() - this.connectedAt.getTime()) / 1000) : 0,
      messagesReceived: this.messagesReceived,
      tradesReceived: this.tradesReceived,
      totalReconnects: this.totalReconnects,
      tokenCount: this.tokenIds.length,
      marketCount: this.markets.length,
    };
  }

  getMarkets() {
    return this.markets;
  }
}
