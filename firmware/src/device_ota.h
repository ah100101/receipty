#pragma once
#ifdef PROVISIONED_DEVICE
#include <Arduino.h>
#include <Preferences.h>
#include <cstdint>
#include <functional>

enum class OtaApplyOutcome {
    NotAnUpdate,
    Unauthorized,
    RetryLater,
};

// Inspects running & inactive OTA partition state on boot and updates the NVS circuit breaker
// (requires 2 consecutive bootloader rollbacks before blacklisting a build in `ota_bad`).
void otaInspectBootState(Preferences &household);

// True while the current slot is still pending bootloader rollback verification.
bool otaIsPendingVerify();

// Marks the running OTA partition valid and clears `ota_try` / `ota_fails`.
bool otaConfirmRunningApp(Preferences &household);

// Non-zero when a blacklisted build should be reported to `/api/device/session` once.
uint32_t otaPendingFailedBuild(Preferences &household);
void otaClearReportedFailedBuild(Preferences &household);

// Parses, verifies signature & anti-rollback, streams into the inactive OTA slot, sets boot
// partition, and restarts on success. Returns Unauthorized on HTTP 401 so caller refreshes token.
OtaApplyOutcome otaApplyFromPollReply(
    const String &pollReply,
    const String &token,
    Preferences &household,
    const std::function<void()> &serviceUsb);
#endif
