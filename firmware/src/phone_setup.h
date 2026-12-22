#pragma once
#include <cstdint>
#include <functional>
#include "esp_err.h"

esp_err_t connectWithPhoneSetup(
    bool &newlyConnected,
    const std::function<bool()> &printerReady,
    const std::function<esp_err_t(const char *unreachableSavedSsid,
                                  bool &sentAnyBytes,
                                  const std::function<void()> &onWait)> &printSetupSlip);

#ifdef PROVISIONED_DEVICE
bool hasSavedHomeWifi();
bool isHomeWifiConnected();
void startResetButton();
// Applies a BOOT hold, if one happened: it clears the home Wi-Fi and restarts the board.
void applyRequestedReset();

class WifiDisconnectMonitor {
public:
    // Returns true once Wi-Fi stays disconnected continuously for 60 seconds.
    bool poll(const std::function<void()> &onReconnectAttempt);
private:
    bool disconnected_ = false;
    uint32_t disconnectedSince_ = 0;
    uint32_t lastReconnectAt_ = 0;
};
#endif
