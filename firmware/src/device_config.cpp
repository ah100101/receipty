#ifdef PROVISIONED_DEVICE
#include "device_config.h"
#include <Preferences.h>

static constexpr size_t maxSetupReceiptLength = 24576;

String deviceServiceUrl, deviceTransportUrl, deviceRootPem, deviceBenchBypass, deviceId, hotspotName, hotspotKey;

void loadDeviceConfig() {
    Preferences factory;
    if (!factory.begin("device", true, "provision")) {
        Serial.println("Missing device provisioning. Run scripts/flash.py.");
        ESP_ERROR_CHECK(ESP_ERR_NOT_FOUND);
    }
    hotspotName = factory.getString("hotspot");
    hotspotKey = factory.getString("hotspot_key");
    size_t setupReceiptLength = factory.getBytesLength("welcome");
    if (hotspotName.isEmpty() || hotspotKey.length() < 8 ||
        !setupReceiptLength || setupReceiptLength > maxSetupReceiptLength) {
        ESP_ERROR_CHECK(ESP_ERR_INVALID_SIZE);
    }
    if (factory.isKey("url")) {
        deviceServiceUrl = factory.getString("url");
        deviceTransportUrl = deviceServiceUrl;
        if (factory.isKey("bench_url") || factory.isKey("bench_bypass")) {
            deviceTransportUrl = factory.getString("bench_url");
            deviceBenchBypass = factory.getString("bench_bypass");
            if (!factory.isKey("device_id") || deviceBenchBypass.length() != 32)
                ESP_ERROR_CHECK(ESP_ERR_INVALID_STATE);
        }
        // Optional CA override for local/self-signed benches. When omitted, TLS uses esp_crt_bundle.
        if (factory.isKey("ca")) {
            deviceRootPem = factory.getString("ca");
            if (deviceRootPem.isEmpty()) {
                ESP_ERROR_CHECK(ESP_ERR_INVALID_STATE);
            }
        } else {
            deviceRootPem = String();
        }
        deviceId = factory.getString("device_id");
        if (!deviceServiceUrl.startsWith("https://") || !deviceTransportUrl.startsWith("https://") || deviceId.isEmpty()) {
            ESP_ERROR_CHECK(ESP_ERR_INVALID_STATE);
        }
    } else if (factory.isKey("device_id") || factory.isKey("ca") || factory.isKey("bench_url") || factory.isKey("bench_bypass")) {
        ESP_ERROR_CHECK(ESP_ERR_INVALID_STATE);
    }
    factory.end();
}

bool readSetupReceipt(std::vector<uint8_t> &out) {
    Preferences factory;
    if (!factory.begin("device", true, "provision")) return false;
    size_t length = factory.getBytesLength("welcome");
    if (!length || length > maxSetupReceiptLength) {
        factory.end();
        return false;
    }
    out.resize(length);
    bool ok = factory.getBytes("welcome", out.data(), length) == length;
    factory.end();
    if (!ok) out.clear();
    return ok;
}
#endif
