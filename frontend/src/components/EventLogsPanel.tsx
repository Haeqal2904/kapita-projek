import { useState } from 'react';
import { AlertOctagon, ClipboardList, Database } from 'lucide-react';
import type {
  CommandRecord,
  DeviceSnapshot,
  ReadingRecord,
  RejectedPayloadRecord,
} from '../types';

interface Props {
  readings: ReadingRecord[];
  commands: CommandRecord[];
  rejected: RejectedPayloadRecord[];
  snapshot: DeviceSnapshot | null;
}

type TabKey = 'readings' | 'commands' | 'rejected';

function formatDateTime(iso: string | null): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function EventLogsPanel({ readings, commands, rejected, snapshot }: Props) {
  const [tab, setTab] = useState<TabKey>('readings');
  const latestReadings = [...readings].reverse().slice(0, 30);

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2>Inspeksi Riwayat, Audit Kontrol &amp; Anomali</h2>
          <p className="card-desc">
            Total tersimpan: <strong>{snapshot?.stats.total_readings ?? 0}</strong> &bull; Duplikat diabaikan:{' '}
            <strong>{snapshot?.stats.duplicate_ignored ?? 0}</strong> &bull; Payload ditolak:{' '}
            <strong>{snapshot?.stats.rejected_count ?? 0}</strong>
          </p>
        </div>

        <div className="segmented">
          <button
            type="button"
            className={tab === 'readings' ? 'active' : ''}
            onClick={() => setTab('readings')}
          >
            <Database size={13} /> Pembacaan ({readings.length})
          </button>
          <button
            type="button"
            className={tab === 'commands' ? 'active' : ''}
            onClick={() => setTab('commands')}
          >
            <ClipboardList size={13} /> Perintah &amp; ACK ({commands.length})
          </button>
          <button
            type="button"
            className={tab === 'rejected' ? 'active' : ''}
            onClick={() => setTab('rejected')}
          >
            <AlertOctagon size={13} /> Payload Ditolak ({rejected.length})
          </button>
        </div>
      </div>

      <div className="table-wrap">
        {tab === 'readings' && (
          <table>
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Msg ID</th>
                <th>Tinggi Air</th>
                <th>Jarak</th>
                <th>Pintu Air</th>
                <th>Mode</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {latestReadings.length === 0 ? (
                <tr>
                  <td colSpan={7} className="empty-cell">
                    Belum ada riwayat pembacaan.
                  </td>
                </tr>
              ) : (
                latestReadings.map((r) => (
                  <tr key={r.msg_id}>
                    <td>{formatDateTime(r.received_at)}</td>
                    <td>
                      <code>{r.msg_id}</code>
                    </td>
                    <td>
                      <strong>{r.water_level_cm.toFixed(1)} cm</strong> ({r.water_level_pct.toFixed(0)}%)
                    </td>
                    <td>{r.distance_cm.toFixed(1)} cm</td>
                    <td>{r.gate_angle}°</td>
                    <td>{r.mode}</td>
                    <td>
                      <span className={`tag tag-${r.alert_level.toLowerCase()}`}>{r.alert_level}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {tab === 'commands' && (
          <table>
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Command ID</th>
                <th>Aksi</th>
                <th>Status ACK</th>
                <th>Keterangan Edge</th>
              </tr>
            </thead>
            <tbody>
              {commands.length === 0 ? (
                <tr>
                  <td colSpan={5} className="empty-cell">
                    Belum ada perintah kontrol atau konfigurasi yang dikirim.
                  </td>
                </tr>
              ) : (
                commands.map((c) => (
                  <tr key={c.command_id}>
                    <td>{formatDateTime(c.created_at)}</td>
                    <td>
                      <code>{c.command_id}</code>
                    </td>
                    <td>
                      <strong>{c.action}</strong>
                    </td>
                    <td>
                      <span className={`tag tag-cmd-${c.status.toLowerCase()}`}>{c.status}</span>
                    </td>
                    <td>{c.ack_detail ?? 'Menunggu konfirmasi ESP32...'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {tab === 'rejected' && (
          <table>
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Topik</th>
                <th>Alasan Penolakan Validator</th>
                <th>Cuplikan Payload</th>
              </tr>
            </thead>
            <tbody>
              {rejected.length === 0 ? (
                <tr>
                  <td colSpan={4} className="empty-cell">
                    Belum ada payload tidak valid yang terdeteksi. Tekan tombol biru di Wokwi atau &ldquo;Uji Payload Invalid&rdquo; untuk menguji.
                  </td>
                </tr>
              ) : (
                rejected.map((rej) => (
                  <tr key={rej.id}>
                    <td>{formatDateTime(rej.received_at)}</td>
                    <td>
                      <code>{rej.topic}</code>
                    </td>
                    <td className="reason-cell">{rej.reason}</td>
                    <td>
                      <code className="raw-snippet">{rej.raw_payload}</code>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
