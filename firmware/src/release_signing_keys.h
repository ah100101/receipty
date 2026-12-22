#pragma once
#include <cstddef>
#include <cstdint>

#ifndef RECEIPTY_FIRMWARE_VERSION
#define RECEIPTY_FIRMWARE_VERSION "v0.6"
#endif

#ifndef RECEIPTY_FIRMWARE_BUILD
#define RECEIPTY_FIRMWARE_BUILD 6
#endif

#define RECEIPTY_STR_INNER(x) #x
#define RECEIPTY_STR(x) RECEIPTY_STR_INNER(x)

// Referenced at runtime on boot so --gc-sections preserves it for build_firmware.py verification.
static constexpr const char kFirmwareSentinel[] =
    "RECEIPTY_FW_SENTINEL:" RECEIPTY_FIRMWARE_VERSION ":build=" RECEIPTY_STR(RECEIPTY_FIRMWARE_BUILD);

// Pinned ECDSA P-256 release-signing public keys (SPKI PEM).
// Populated offline by `pnpm firmware init-key` in lockstep with `packages/shared/src/firmware-ota.ts`.
static constexpr const char *const kReleaseSigningKeysPem[] = {
    "-----BEGIN PUBLIC KEY-----\n"
    "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAETGmWZFIxZqT7D3BW8OSITI1PmKsN\n"
    "01qDkfCITpF4r3puA7wjiUKcUitRwuwiBl2+Q6yvAFhzH5c/uDxfACEEYg==\n"
    "-----END PUBLIC KEY-----\n",
};
static constexpr size_t kReleaseSigningKeyCount = 1;
