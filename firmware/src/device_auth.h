#pragma once
#include <cstddef>
#include <cstdint>
#include <esp_err.h>
#include <functional>

using ReadHttpBytes = std::function<bool(uint8_t *destination, size_t count)>;
using PrintHttpBody = std::function<bool(const ReadHttpBytes &readBytes, size_t length)>;
esp_err_t runDeviceAuth(const std::function<bool()> &printerReady, const PrintHttpBody &printBody);
