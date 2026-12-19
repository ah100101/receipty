#pragma once
#include <functional>
#include "esp_err.h"

esp_err_t connectWithPhoneSetup(bool &newlyConnected, const std::function<esp_err_t()> &printWelcome);

#ifdef PROVISIONED_DEVICE
bool hasSavedHomeWifi();
void startResetButton();
// Applies a BOOT hold, if one happened: it clears the home Wi-Fi and restarts the board.
void applyRequestedReset();
#endif
