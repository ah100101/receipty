#pragma once
#include <Arduino.h>
#include <cstddef>
#include <cstdint>
#include <esp_err.h>
#include <esp_http_client.h>
#include <functional>

using ReadHttpBytes = std::function<bool(uint8_t *destination, size_t count)>;
using PrintHttpBody = std::function<bool(const ReadHttpBytes &readBytes, size_t length)>;

#ifdef PROVISIONED_DEVICE
struct DeviceResponseHeaders {
    String contentType;
    String receiptyLease;
    String receiptyBytes;
    String contentEncoding;
    bool hasContentLength = false;
};

struct DeviceHttpClient {
    esp_http_client_handle_t handle = nullptr;
    ~DeviceHttpClient() {
        if (handle) {
            esp_http_client_close(handle);
            esp_http_client_cleanup(handle);
        }
    }
};

bool openDeviceHttpRequest(DeviceHttpClient &client, const char *path, const String &body, const String &token,
                           DeviceResponseHeaders *headers = nullptr, int timeoutMs = 15000);
int validatedContentLength(const DeviceResponseHeaders &headers, int fetchedLength);
#endif

esp_err_t runDeviceAuth(const std::function<bool()> &printerReady, const PrintHttpBody &printBody);
