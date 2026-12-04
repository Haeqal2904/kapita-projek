import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import type { AppConfig } from './config.js';
import type { DamMonitoringService } from './service.js';

export function createApp(config: AppConfig, service: DamMonitoringService) {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',').map((s) => s.trim()),
      methods: ['GET', 'POST', 'PUT', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-API-Key'],
    })
  );
  app.use(express.json({ limit: '32kb' }));

  // Rate limiter sederhana per IP untuk endpoint mutasi (maks 40 req/menit)
  const writeHits = new Map<string, number[]>();
  const rateLimitWrite = (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || 'local';
    const now = Date.now();
    const windowMs = 60_000;
    const recent = (writeHits.get(ip) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= 40) {
      return res.status(429).json({ error: 'Terlalu banyak permintaan kontrol. Coba lagi sebentar.' });
    }
    recent.push(now);
    writeHits.set(ip, recent);
    return next();
  };

  // Autentikasi API Key untuk endpoint kontrol & konfigurasi
  const requireApiKey = (req: Request, res: Response, next: NextFunction) => {
    const provided = req.header('X-API-Key') || '';
    if (!provided || provided !== config.apiKey) {
      return res.status(401).json({
        error: 'Akses ditolak: X-API-Key tidak valid atau kosong.',
      });
    }
    return next();
  };

  app.get('/api/health', (_req, res) => {
    const snapshot = service.getSnapshot();
    res.json({
      status: 'ok',
      service: 'smart-dam-backend',
      mqtt_namespace: config.mqttNamespace,
      mqtt_broker_connected: snapshot.mqtt_broker_connected,
      device_connection: snapshot.connection_status,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/state', (_req, res) => {
    res.json(service.getSnapshot());
  });

  app.get('/api/readings', (req, res) => {
    const limit = Number.parseInt(String(req.query.limit ?? '100'), 10);
    const minutes = req.query.minutes ? Number.parseInt(String(req.query.minutes), 10) : undefined;
    const safeLimit = Number.isFinite(limit) ? limit : 100;
    const safeMinutes = minutes && Number.isFinite(minutes) ? minutes : undefined;
    res.json({
      items: service.getReadings(safeLimit, safeMinutes),
    });
  });

  app.get('/api/commands', (req, res) => {
    const limit = Number.parseInt(String(req.query.limit ?? '50'), 10);
    res.json({
      items: service.getCommands(Number.isFinite(limit) ? limit : 50),
    });
  });

  app.get('/api/rejected', (req, res) => {
    const limit = Number.parseInt(String(req.query.limit ?? '50'), 10);
    res.json({
      items: service.getRejectedPayloads(Number.isFinite(limit) ? limit : 50),
    });
  });

  app.post('/api/commands', rateLimitWrite, requireApiKey, (req, res) => {
    const result = service.sendCommand(req.body);
    if (!result.ok) {
      return res.status(400).json({ error: result.error });
    }
    return res.status(202).json({
      message: 'Perintah diproses dan dikirim ke perangkat edge',
      command: result.command,
    });
  });

  app.put('/api/config/thresholds', rateLimitWrite, requireApiKey, (req, res) => {
    const result = service.updateThresholds(req.body);
    if (!result.ok) {
      return res.status(400).json({ error: result.error });
    }
    return res.json({
      message: 'Ambang batas diperbarui dan disinkronkan ke perangkat edge',
      config: result.config,
      command: result.command,
    });
  });

  // Endpoint bantu untuk demo skenario uji gangguan dari dashboard (terproteksi API Key)
  app.post('/api/test/inject-invalid', rateLimitWrite, requireApiKey, (_req, res) => {
    const badJson = JSON.stringify({
      device_id: config.deviceId,
      metrics: { water_level_cm: -120, distance_cm: 'INVALID_STRING' },
      alert_level: 'UNKNOWN',
    });
    const outcome = service.handleIncomingTelemetry(
      `smartdam/${config.mqttNamespace}/telemetry`,
      badJson
    );
    return res.json({
      message: 'Payload tidak valid disimulasikan dan berhasil ditolak validator',
      rejected: outcome.rejected,
    });
  });

  app.post('/api/test/inject-duplicate', rateLimitWrite, requireApiKey, (_req, res) => {
    const latest = service.getSnapshot().latest_reading;
    if (!latest) {
      return res.status(409).json({
        error: 'Belum ada data pembacaan untuk diduplikasi. Jalankan Wokwi atau simulator terlebih dahulu.',
      });
    }
    const dupPayload = JSON.stringify({
      schema_version: '1.0',
      device_id: latest.device_id,
      msg_id: latest.msg_id,
      seq: latest.seq,
      metrics: {
        distance_cm: latest.distance_cm,
        water_level_cm: latest.water_level_cm,
        water_level_pct: latest.water_level_pct,
        sensor_height_cm: latest.sensor_height_cm,
      },
      actuator: {
        mode: latest.mode,
        gate_angle: latest.gate_angle,
        buzzer_active: latest.buzzer_active,
        buzzer_muted: latest.buzzer_muted,
      },
      alert_level: latest.alert_level,
    });
    const outcome = service.handleIncomingTelemetry(
      `smartdam/${config.mqttNamespace}/telemetry`,
      dupPayload
    );
    return res.json({
      message: outcome.duplicate
        ? `Pesan duplikat (${latest.msg_id}) terdeteksi dan diabaikan tanpa duplikasi state`
        : 'Pesan diproses',
      duplicate_ignored: outcome.duplicate ?? false,
      snapshot: service.getSnapshot(),
    });
  });

  // Penanganan JSON body rusak
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError) {
      return res.status(400).json({ error: 'Format JSON permintaan tidak valid' });
    }
    console.error('[HTTP ERROR]', err);
    return res.status(500).json({ error: 'Terjadi kesalahan internal server' });
  });

  return app;
}
