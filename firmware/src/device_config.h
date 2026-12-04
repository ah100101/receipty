#pragma once
#include <Arduino.h>
#include <vector>

extern String deviceServiceUrl, deviceTransportUrl, deviceRootPem, deviceBenchBypass, deviceId, hotspotName, hotspotKey;
void loadDeviceConfig();
bool readSetupReceipt(std::vector<uint8_t> &out);
