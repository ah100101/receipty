#pragma once
#include <Arduino.h>

extern String deviceServiceUrl, deviceTransportUrl, deviceRootPem, deviceBenchBypass, deviceToken, deviceId, hotspotName, hotspotKey;
extern uint8_t setupReceipt[24576];
extern size_t setupReceiptLength;
void loadDeviceConfig();
