interface AlertConfig {
  telegramToken?: string;
  telegramChatId?: string;
  discordWebhook?: string;
}

export class AlertManager {
  private config: AlertConfig;
  private alertCount = 0;

  constructor(config: AlertConfig) {
    this.config = config;
    
    if (config.telegramToken && config.telegramChatId) {
      console.log('[Alerts] ✅ Telegram notifications enabled');
    }
    if (config.discordWebhook) {
      console.log('[Alerts] ✅ Discord notifications enabled');
    }
    if (!config.telegramToken && !config.discordWebhook) {
      console.log('[Alerts] ⚠️ No notification channels configured');
    }
  }

  async sendAlert(anomaly: any): Promise<void> {
    this.alertCount++;
    
    await Promise.allSettled([
      this.sendTelegram(anomaly),
      this.sendDiscord(anomaly),
    ]);
  }

  private async sendTelegram(anomaly: any): Promise<void> {
    if (!this.config.telegramToken || !this.config.telegramChatId) return;
    
    const emoji = anomaly.severity === 'HIGH' ? '🚨' 
                : anomaly.severity === 'MEDIUM' ? '⚠️' 
                : 'ℹ️';
    
    const message = `${emoji} *POLYGUARD ALERT*

*Type:* ${anomaly.type}
*Severity:* ${anomaly.severity}
*Market:* ${anomaly.marketName || 'Unknown'}
*Wallet:* \`${anomaly.walletAddress?.slice(0, 10)}...\`
*Amount:* $${anomaly.amount?.toFixed(2) || 'N/A'}

${anomaly.description || ''}`;
    
    try {
      await fetch(
        `https://api.telegram.org/bot${this.config.telegramToken}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: this.config.telegramChatId,
            text: message,
            parse_mode: 'Markdown',
          }),
        }
      );
    } catch (err: any) {
      console.error('[Alerts] Telegram failed:', err.message);
    }
  }

  private async sendDiscord(anomaly: any): Promise<void> {
    if (!this.config.discordWebhook) return;
    
    const color = anomaly.severity === 'HIGH' ? 0xFF0000 
                : anomaly.severity === 'MEDIUM' ? 0xFFA500 
                : 0x00FF00;
    
    try {
      await fetch(this.config.discordWebhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          embeds: [{
            title: `${anomaly.severity}: ${anomaly.type}`,
            description: anomaly.description,
            color,
            fields: [
              { name: 'Market', value: anomaly.marketName || 'Unknown', inline: true },
              { name: 'Amount', value: `$${anomaly.amount?.toFixed(2) || 'N/A'}`, inline: true },
              { name: 'Wallet', value: `${anomaly.walletAddress?.slice(0, 10)}...`, inline: true },
            ],
            footer: { text: 'PolyGuard Backend' },
          }],
        }),
      });
    } catch (err: any) {
      console.error('[Alerts] Discord failed:', err.message);
    }
  }

  getStats() {
    return {
      alertsSent: this.alertCount,
      telegramEnabled: !!(this.config.telegramToken && this.config.telegramChatId),
      discordEnabled: !!this.config.discordWebhook,
    };
  }
}
