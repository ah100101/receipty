#ifdef PROVISIONED_DEVICE
#include "device_config.h"
#include <Preferences.h>

String deviceServiceUrl, deviceTransportUrl, deviceRootPem, deviceBenchBypass, deviceToken, deviceId, hotspotName, hotspotKey;
uint8_t setupReceipt[24576];
size_t setupReceiptLength;

void loadDeviceConfig() {
    Preferences factory;
    if (!factory.begin("device", true, "provision")) {
        Serial.println("Missing device provisioning. Run scripts/flash.py.");
        ESP_ERROR_CHECK(ESP_ERR_NOT_FOUND);
    }
    hotspotName = factory.getString("hotspot");
    hotspotKey = factory.getString("hotspot_key");
    setupReceiptLength = factory.getBytesLength("welcome");
    if (hotspotName.isEmpty() || hotspotKey.length() < 8 ||
        !setupReceiptLength || setupReceiptLength > sizeof(setupReceipt) ||
        factory.getBytes("welcome", setupReceipt, setupReceiptLength) != setupReceiptLength) {
        ESP_ERROR_CHECK(ESP_ERR_INVALID_SIZE);
    }
    if (factory.isKey("url")) {
        deviceServiceUrl = factory.getString("url");
        deviceTransportUrl = factory.isKey("relay_url") ? factory.getString("relay_url") : deviceServiceUrl;
        if (factory.isKey("bench_url") || factory.isKey("bench_bypass")) {
            deviceTransportUrl = factory.getString("bench_url");
            deviceBenchBypass = factory.getString("bench_bypass");
            if (!factory.isKey("device_id") || factory.isKey("relay_url") || deviceBenchBypass.length() != 32)
                ESP_ERROR_CHECK(ESP_ERR_INVALID_STATE);
        }
        deviceRootPem = factory.getString("ca");
        if (factory.isKey("device_id")) deviceId = factory.getString("device_id");
        else deviceToken = factory.getString("token");
        if (!deviceServiceUrl.startsWith("https://") || !deviceTransportUrl.startsWith("https://") || deviceRootPem.isEmpty() || (deviceId.isEmpty() && deviceToken.isEmpty())) {
            ESP_ERROR_CHECK(ESP_ERR_INVALID_STATE);
        }
    }
    factory.end();
}
#endif
