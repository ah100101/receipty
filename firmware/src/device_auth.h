#pragma once
#include <Stream.h>
#include <esp_err.h>
#include <functional>

using PrintHttpBody = std::function<bool(Stream &, size_t)>;
esp_err_t runDeviceAuth(const std::function<bool()> &printerReady, const PrintHttpBody &printBody);
