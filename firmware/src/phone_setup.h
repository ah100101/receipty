#pragma once
#include <functional>
#include "esp_err.h"

esp_err_t connectWithPhoneSetup(bool &newlyConnected, const std::function<esp_err_t()> &printWelcome);

#ifdef PROVISIONED_DEVICE
void startWifiResetButton();
void applyRequestedWifiReset();
#endif
