/**
 * Smart Dam & Floodgate Monitor — Firmware Edge ESP32 (Wokwi)
 * -----------------------------------------------------------
 * Sensor   : HC-SR04 (Ultrasonik ketinggian permukaan air)
 * Aktuator : Servo (Pintu Air 0°-90°), Buzzer (Sirine Bahaya), 3x LED Status
 * Kontrol  : 2x Push Button untuk demo uji gangguan (Simulasi Offline & Payload Invalid)
 * Protokol : MQTT JSON (Telemetry, Command, Config, ACK, LWT Status)
 */

#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <ESP32Servo.h>
#include <time.h>

// ============================================================
// 1. KONFIGURASI LINGKUNGAN (SESUAIKAN DENGAN backend/.env)
// ============================================================
const char* WIFI_SSID      = "Wokwi-GUEST";
const char* WIFI_PASSWORD  = "";

// Broker MQTT publik gratis (untuk produksi/TLS gunakan HiveMQ Cloud / EMQX Cloud + WiFiClientSecure)
const char* MQTT_HOST      = "broker.emqx.io";
const int   MQTT_PORT      = 1883;
const char* MQTT_USER      = ""; // Isi jika broker memerlukan autentikasi
const char* MQTT_PASS      = "";

// Namespace unik agar topik tidak bertabrakan dengan pengguna broker publik lain.
// HARUS SAMA dengan nilai MQTT_NAMESPACE di file backend/.env!
const char* MQTT_NAMESPACE = "smartdam-bendungan-01";
const char* DEVICE_ID      = "dam-node-01";

// ============================================================
// 2. PEMETAAN PIN HARDWARE
// ============================================================
const int PIN_TRIG        = 5;
const int PIN_ECHO        = 18;
const int PIN_SERVO       = 19;
const int PIN_BUZZER      = 23;
const int PIN_LED_SAFE    = 25;
const int PIN_LED_WARN    = 26;
const int PIN_LED_DANGER  = 27;
const int PIN_BTN_OFFLINE = 32; // Tombol Merah: Toggle simulasi koneksi terputus
const int PIN_BTN_INVALID = 33; // Tombol Biru : Kirim payload tidak valid untuk uji validasi backend

// ============================================================
// 3. STATE SISTEM & AMBANG BATAS DEFAULT
// ============================================================
float sensorHeightCm = 200.0f; // Ketinggian pemasangan sensor dari dasar bendungan (cm)
float warningCm      = 100.0f; // Batas status WASPADA (cm)
float dangerCm       = 150.0f; // Batas status BAHAYA (cm)

String controlMode   = "AUTO"; // "AUTO" atau "MANUAL"
int    manualAngle   = 0;      // Sudut target pintu air saat mode MANUAL (0..90)
int    currentAngle  = 0;      // Sudut pintu air aktual saat ini
bool   buzzerMuted   = false;
bool   buzzerActive  = false;
String alertLevel    = "SAFE"; // "SAFE", "WARNING", "DANGER"

unsigned long msgSequence      = 0;
unsigned long lastTelemetryMs  = 0;
unsigned long lastReconnectMs  = 0;
const unsigned long TELEMETRY_INTERVAL_MS = 3000;
const unsigned long RECONNECT_INTERVAL_MS = 4000;

// State simulasi gangguan (uji ketahanan)
bool simulateOfflineMode = false;
unsigned long lastBtnOfflineMs = 0;
unsigned long lastBtnInvalidMs = 0;

// Topik MQTT (dibangun di setup)
String topicTelemetry;
String topicCommand;
String topicConfig;
String topicAck;
String topicStatus;

WiFiClient   wifiClient;
PubSubClient mqttClient(wifiClient);
Servo        floodgateServo;

// ============================================================
// 4. UTILITAS WAKTU & PEMBACAAN SENSOR
// ============================================================
String getIsoTimestamp() {
  struct tm timeinfo;
  if (getLocalTime(&timeinfo, 10)) {
    char buf[30];
    strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%SZ", &timeinfo);
    return String(buf);
  }
  return "";
}

float readDistanceCm() {
  digitalWrite(PIN_TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(PIN_TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(PIN_TRIG, LOW);

  long duration = pulseIn(PIN_ECHO, HIGH, 30000); // timeout 30ms (~500cm)
  if (duration == 0) {
    return sensorHeightCm; // fallback jika tidak ada pantulan
  }
  float distance = duration * 0.0343f / 2.0f;
  if (distance < 2.0f) distance = 2.0f;
  if (distance > 400.0f) distance = 400.0f;
  return distance;
}

float computeWaterLevelCm(float distanceCm) {
  float level = sensorHeightCm - distanceCm;
  if (level < 0.0f) level = 0.0f;
  if (level > sensorHeightCm) level = sensorHeightCm;
  return level;
}

// ============================================================
// 5. KENDALI AKTUATOR & FAIL-SAFE LOKAL
// ============================================================
void applyActuators(float waterLevelCm) {
  if (waterLevelCm >= dangerCm) {
    alertLevel = "DANGER";
  } else if (waterLevelCm >= warningCm) {
    alertLevel = "WARNING";
  } else {
    alertLevel = "SAFE";
  }

  digitalWrite(PIN_LED_SAFE,   alertLevel == "SAFE"    ? HIGH : LOW);
  digitalWrite(PIN_LED_WARN,   alertLevel == "WARNING" ? HIGH : LOW);
  digitalWrite(PIN_LED_DANGER, alertLevel == "DANGER"  ? HIGH : LOW);

  int targetAngle = currentAngle;
  if (controlMode == "AUTO") {
    if (alertLevel == "DANGER") {
      targetAngle = 90;
    } else if (alertLevel == "WARNING") {
      targetAngle = 45;
    } else {
      targetAngle = 0;
    }
  } else {
    targetAngle = constrain(manualAngle, 0, 90);
  }

  if (targetAngle != currentAngle) {
    currentAngle = targetAngle;
    floodgateServo.write(currentAngle);
    Serial.printf("[AKTUATOR] Pintu air bergerak ke %d derajat (Mode: %s, Status: %s)\n",
                  currentAngle, controlMode.c_str(), alertLevel.c_str());
  }

  if (alertLevel == "DANGER" && !buzzerMuted) {
    buzzerActive = true;
    tone(PIN_BUZZER, 1200, 350);
  } else {
    buzzerActive = false;
    noTone(PIN_BUZZER);
  }
}

// ============================================================
// 6. PUBLIKASI TELEMETRI & ACK KE BACKEND
// ============================================================
void publishAck(const char* commandId, bool applied, const char* detail) {
  if (!mqttClient.connected() || simulateOfflineMode) return;

  StaticJsonDocument<256> doc;
  doc["schema_version"] = "1.0";
  doc["device_id"]      = DEVICE_ID;
  doc["command_id"]     = commandId;
  doc["applied"]        = applied;
  doc["detail"]         = detail;
  doc["mode"]           = controlMode;
  doc["gate_angle"]     = currentAngle;
  String ts = getIsoTimestamp();
  if (ts.length() > 0) doc["timestamp"] = ts;

  char buffer[256];
  serializeJson(doc, buffer);
  mqttClient.publish(topicAck.c_str(), buffer);
  Serial.printf("[MQTT -> ACK] %s\n", buffer);
}

void publishTelemetry(float distanceCm, float waterLevelCm) {
  if (!mqttClient.connected() || simulateOfflineMode) return;

  msgSequence++;
  float pct = (sensorHeightCm > 0.0f) ? (waterLevelCm / sensorHeightCm) * 100.0f : 0.0f;

  StaticJsonDocument<512> doc;
  doc["schema_version"] = "1.0";
  doc["device_id"]      = DEVICE_ID;
  doc["msg_id"]         = String(DEVICE_ID) + "-" + String(msgSequence);
  doc["seq"]            = msgSequence;
  doc["uptime_ms"]      = millis();

  String ts = getIsoTimestamp();
  if (ts.length() > 0) {
    doc["timestamp"] = ts;
  }

  JsonObject metrics = doc.createNestedObject("metrics");
  metrics["distance_cm"]      = round(distanceCm * 10.0f) / 10.0f;
  metrics["water_level_cm"]   = round(waterLevelCm * 10.0f) / 10.0f;
  metrics["water_level_pct"]  = round(pct * 10.0f) / 10.0f;
  metrics["sensor_height_cm"] = sensorHeightCm;

  JsonObject actuator = doc.createNestedObject("actuator");
  actuator["mode"]          = controlMode;
  actuator["gate_angle"]    = currentAngle;
  actuator["buzzer_active"] = buzzerActive;
  actuator["buzzer_muted"]  = buzzerMuted;

  JsonObject thresholds = doc.createNestedObject("thresholds");
  thresholds["warning_cm"] = warningCm;
  thresholds["danger_cm"]  = dangerCm;

  doc["alert_level"] = alertLevel;
  doc["rssi_dbm"]    = WiFi.RSSI();

  char payload[512];
  serializeJson(doc, payload);

  bool ok = mqttClient.publish(topicTelemetry.c_str(), payload);
  Serial.printf("[MQTT -> TELEMETRY #%lu] %s (%s)\n", msgSequence, payload, ok ? "OK" : "FAIL");
}

void publishInvalidPayloadForTesting() {
  if (!mqttClient.connected() || simulateOfflineMode) {
    Serial.println("[TEST] Tidak dapat mengirim payload invalid saat offline.");
    return;
  }
  const char* badPayload = "{\"device_id\":\"dam-node-01\",\"metrics\":{\"water_level_cm\":-999,\"distance_cm\":\"CORRUPT\"},\"alert_level\":\"UNKNOWN\"}";
  mqttClient.publish(topicTelemetry.c_str(), badPayload);
  Serial.printf("[TEST -> INVALID PAYLOAD] %s\n", badPayload);
}

// ============================================================
// 7. HANDLER PESAN MASUK DARI BACKEND (COMMAND & CONFIG)
// ============================================================
void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  if (simulateOfflineMode) return;

  String message;
  message.reserve(length + 1);
  for (unsigned int i = 0; i < length; i++) {
    message += (char)payload[i];
  }

  Serial.printf("[MQTT <- %s] %s\n", topic, message.c_str());

  StaticJsonDocument<512> doc;
  DeserializationError err = deserializeJson(doc, message);
  if (err) {
    Serial.printf("[ERROR] Gagal parse JSON masuk: %s\n", err.c_str());
    return;
  }

  String topicStr = String(topic);

  if (topicStr == topicCommand) {
    const char* cmdId = doc["command_id"] | "unknown";
    const char* action = doc["action"] | "";

    if (strcmp(action, "SET_MODE") == 0) {
      String newMode = doc["mode"] | "";
      if (newMode == "AUTO" || newMode == "MANUAL") {
        controlMode = newMode;
        if (doc.containsKey("gate_angle")) {
          manualAngle = constrain(doc["gate_angle"].as<int>(), 0, 90);
        }
        publishAck(cmdId, true, "Mode kendali diperbarui");
      } else {
        publishAck(cmdId, false, "Mode tidak valid");
      }
    } else if (strcmp(action, "SET_GATE") == 0) {
      int angle = doc["gate_angle"] | -1;
      if (angle >= 0 && angle <= 90) {
        controlMode = "MANUAL";
        manualAngle = angle;
        publishAck(cmdId, true, "Sudut pintu air diperbarui (mode MANUAL)");
      } else {
        publishAck(cmdId, false, "Sudut di luar rentang 0-90");
      }
    } else if (strcmp(action, "MUTE_BUZZER") == 0) {
      buzzerMuted = doc["muted"] | true;
      publishAck(cmdId, true, buzzerMuted ? "Buzzer dibisukan" : "Buzzer diaktifkan kembali");
    } else {
      publishAck(cmdId, false, "Aksi tidak dikenali");
    }

    float dist = readDistanceCm();
    float lvl  = computeWaterLevelCm(dist);
    applyActuators(lvl);
    publishTelemetry(dist, lvl);
  } else if (topicStr == topicConfig) {
    const char* cmdId = doc["command_id"] | "cfg-update";
    float newWarn   = doc["warning_cm"]       | warningCm;
    float newDanger = doc["danger_cm"]        | dangerCm;
    float newHeight = doc["sensor_height_cm"] | sensorHeightCm;

    if (newHeight >= 50.0f && newHeight <= 400.0f && newWarn > 0.0f && newWarn < newDanger && newDanger <= newHeight) {
      sensorHeightCm = newHeight;
      warningCm      = newWarn;
      dangerCm       = newDanger;
      publishAck(cmdId, true, "Ambang batas diperbarui di edge ESP32");

      float dist = readDistanceCm();
      float lvl  = computeWaterLevelCm(dist);
      applyActuators(lvl);
      publishTelemetry(dist, lvl);
    } else {
      publishAck(cmdId, false, "Konfigurasi ambang batas tidak valid");
    }
  }
}

// ============================================================
// 8. KONEKSI WIFI & MQTT (DENGAN LWT & AUTO-RECONNECT)
// ============================================================
void ensureWiFiConnected() {
  if (WiFi.status() == WL_CONNECTED) return;

  Serial.printf("[WIFI] Menghubungkan ke %s", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  int retries = 0;
  while (WiFi.status() != WL_CONNECTED && retries < 25) {
    delay(250);
    Serial.print(".");
    retries++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("\n[WIFI] Terhubung! IP: %s\n", WiFi.localIP().toString().c_str());
    configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  } else {
    Serial.println("\n[WIFI] Gagal terhubung, akan dicoba ulang...");
  }
}

void ensureMqttConnected() {
  if (simulateOfflineMode) return;
  if (mqttClient.connected()) return;
  if (millis() - lastReconnectMs < RECONNECT_INTERVAL_MS) return;

  lastReconnectMs = millis();
  String clientId = String(DEVICE_ID) + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  String lwtPayload = "{\"device_id\":\"" + String(DEVICE_ID) + "\",\"status\":\"offline\"}";

  Serial.printf("[MQTT] Menghubungkan ke %s:%d sebagai %s...\n", MQTT_HOST, MQTT_PORT, clientId.c_str());

  bool connected = false;
  if (strlen(MQTT_USER) > 0) {
    connected = mqttClient.connect(clientId.c_str(), MQTT_USER, MQTT_PASS, topicStatus.c_str(), 1, true, lwtPayload.c_str());
  } else {
    connected = mqttClient.connect(clientId.c_str(), topicStatus.c_str(), 1, true, lwtPayload.c_str());
  }

  if (connected) {
    Serial.println("[MQTT] Terhubung ke broker!");
    mqttClient.subscribe(topicCommand.c_str(), 1);
    mqttClient.subscribe(topicConfig.c_str(), 1);
    String onlinePayload = "{\"device_id\":\"" + String(DEVICE_ID) + "\",\"status\":\"online\"}";
    mqttClient.publish(topicStatus.c_str(), onlinePayload.c_str(), true);
    Serial.printf("[MQTT] Subscribe: %s & %s\n", topicCommand.c_str(), topicConfig.c_str());
  } else {
    Serial.printf("[MQTT] Gagal konek (rc=%d), mencoba ulang...\n", mqttClient.state());
  }
}

// ============================================================
// 9. TOMBOL SIMULASI GANGGUAN (DEMO UJI KETAHANAN)
// ============================================================
void handleFaultSimulationButtons() {
  unsigned long now = millis();

  if (digitalRead(PIN_BTN_OFFLINE) == LOW && (now - lastBtnOfflineMs > 500)) {
    lastBtnOfflineMs = now;
    simulateOfflineMode = !simulateOfflineMode;
    if (simulateOfflineMode) {
      Serial.println("\n[SIMULASI GANGGUAN] >>> MODE OFFLINE AKTIF! Koneksi MQTT diputus sengaja.");
      Serial.println("[FAIL-SAFE] Kendali pintu air lokal tetap aktif saat offline!\n");
      mqttClient.disconnect();
    } else {
      Serial.println("\n[SIMULASI GANGGUAN] >>> MODE OFFLINE DIMATIKAN! Menyambungkan ulang ke broker...\n");
      lastReconnectMs = 0;
    }
  }

  if (digitalRead(PIN_BTN_INVALID) == LOW && (now - lastBtnInvalidMs > 500)) {
    lastBtnInvalidMs = now;
    publishInvalidPayloadForTesting();
  }
}

// ============================================================
// 10. SETUP & LOOP UTAMA
// ============================================================
void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println("\n================================================");
  Serial.println("  SMART DAM & FLOODGATE MONITOR — ESP32 EDGE");
  Serial.println("================================================");

  pinMode(PIN_TRIG, OUTPUT);
  pinMode(PIN_ECHO, INPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_LED_SAFE, OUTPUT);
  pinMode(PIN_LED_WARN, OUTPUT);
  pinMode(PIN_LED_DANGER, OUTPUT);
  pinMode(PIN_BTN_OFFLINE, INPUT_PULLUP);
  pinMode(PIN_BTN_INVALID, INPUT_PULLUP);

  floodgateServo.setPeriodHertz(50);
  floodgateServo.attach(PIN_SERVO, 500, 2400);
  floodgateServo.write(0);

  String baseTopic = "smartdam/" + String(MQTT_NAMESPACE);
  topicTelemetry   = baseTopic + "/telemetry";
  topicCommand     = baseTopic + "/cmd";
  topicConfig      = baseTopic + "/config";
  topicAck         = baseTopic + "/ack";
  topicStatus      = baseTopic + "/status";

  ensureWiFiConnected();
  mqttClient.setServer(MQTT_HOST, MQTT_PORT);
  mqttClient.setBufferSize(1024);
  mqttClient.setCallback(onMqttMessage);
}

void loop() {
  handleFaultSimulationButtons();

  if (!simulateOfflineMode) {
    ensureWiFiConnected();
    ensureMqttConnected();
    mqttClient.loop();
  }

  unsigned long now = millis();
  if (now - lastTelemetryMs >= TELEMETRY_INTERVAL_MS) {
    lastTelemetryMs = now;
    float distanceCm   = readDistanceCm();
    float waterLevelCm = computeWaterLevelCm(distanceCm);

    applyActuators(waterLevelCm);
    publishTelemetry(distanceCm, waterLevelCm);
  }
}
