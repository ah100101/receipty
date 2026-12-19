#ifdef PROVISIONED_DEVICE
#include "device_ota.h"
#include "device_auth.h"
#include "phone_setup.h"
#include "release_signing_keys.h"
#include <cJSON.h>
#include <cstring>
#include <esp_http_client.h>
#include <esp_ota_ops.h>
#include <esp_system.h>
#include <esp_task_wdt.h>
#include <mbedtls/base64.h>
#include <mbedtls/ecp.h>
#include <mbedtls/pk.h>
#include <mbedtls/sha256.h>
#include <memory>

namespace {

constexpr uint32_t kMaxFirmwareBytes = 0x330000;
constexpr uint32_t kOtaChunkBytes = 4096;
constexpr uint32_t kOtaReadTimeoutMs = 10000;
constexpr uint32_t kOtaOverallDeadlineMs = 180000;
constexpr uint8_t kRollbackBlacklistThreshold = 2;

bool runningPendingVerify = false;

bool isValidVersionString(const String &version) {
    if (version.length() < 2 || version.length() > 32 || version[0] != 'v') return false;
    for (size_t i = 1; i < version.length(); ++i) {
        char c = version[i];
        bool ok = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || c == '.' || c == '-';
        if (!ok) return false;
    }
    return true;
}

bool isLowerHex64(const String &hex) {
    if (hex.length() != 64) return false;
    for (size_t i = 0; i < 64; ++i) {
        char c = hex[i];
        if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) return false;
    }
    return true;
}

bool decodeBase64Url(const String &encoded, uint8_t *out, size_t maxLen, size_t &outLen) {
    if (encoded.isEmpty() || encoded.length() > 160) return false;
    String stdB64 = encoded;
    stdB64.replace('-', '+');
    stdB64.replace('_', '/');
    while (stdB64.length() % 4 != 0) stdB64 += '=';
    return mbedtls_base64_decode(out, maxLen, &outLen,
                                 reinterpret_cast<const unsigned char *>(stdB64.c_str()),
                                 stdB64.length()) == 0;
}

bool verifyReleaseSignature(const String &version, uint32_t build, uint32_t bytes,
                            const String &sha256Hex, const String &signatureB64Url) {
    if (kReleaseSigningKeyCount == 0) {
        Serial.println("OTA rejected: no release signing public keys compiled in.");
        return false;
    }
    uint8_t sigDer[128] = {};
    size_t sigLen = 0;
    if (!decodeBase64Url(signatureB64Url, sigDer, sizeof(sigDer), sigLen) || sigLen == 0) {
        return false;
    }
    String message = String("receipty-ota-v1\nreceipty-s3-8mb\n") + version + "\n" +
                     String(build) + "\n" + String(bytes) + "\n" + sha256Hex;
    uint8_t digest[32] = {};
    if (mbedtls_sha256_ret(reinterpret_cast<const uint8_t *>(message.c_str()),
                           message.length(), digest, 0) != 0) {
        return false;
    }
    for (size_t i = 0; i < kReleaseSigningKeyCount; ++i) {
        const char *pem = kReleaseSigningKeysPem[i];
        if (!pem) continue;
        mbedtls_pk_context pk;
        mbedtls_pk_init(&pk);
        bool matched = false;
        if (mbedtls_pk_parse_public_key(&pk, reinterpret_cast<const unsigned char *>(pem), strlen(pem) + 1) == 0 &&
            mbedtls_pk_get_type(&pk) == MBEDTLS_PK_ECKEY &&
            mbedtls_pk_ec(pk)->grp.id == MBEDTLS_ECP_DP_SECP256R1 &&
            mbedtls_pk_verify(&pk, MBEDTLS_MD_SHA256, digest, sizeof(digest), sigDer, sigLen) == 0) {
            matched = true;
        }
        mbedtls_pk_free(&pk);
        if (matched) return true;
    }
    return false;
}

void formatHexDigest(const uint8_t digest[32], char outHex[65]) {
    static constexpr char digits[] = "0123456789abcdef";
    for (int i = 0; i < 32; ++i) {
        outHex[i * 2] = digits[(digest[i] >> 4) & 0x0f];
        outHex[i * 2 + 1] = digits[digest[i] & 0x0f];
    }
    outHex[64] = '\0';
}

struct ParsedOtaOffer {
    String version;
    uint32_t build = 0;
    uint32_t bytes = 0;
    String sha256;
    String signature;
};

bool parseOtaOffer(const String &pollReply, ParsedOtaOffer &offer) {
    cJSON *root = cJSON_Parse(pollReply.c_str());
    if (!root) return false;
    cJSON *update = cJSON_GetObjectItemCaseSensitive(root, "update");
    bool ok = false;
    if (cJSON_IsObject(update)) {
        const char *version = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(update, "version"));
        cJSON *buildItem = cJSON_GetObjectItemCaseSensitive(update, "build");
        cJSON *bytesItem = cJSON_GetObjectItemCaseSensitive(update, "bytes");
        const char *sha256 = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(update, "sha256"));
        const char *signature = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(update, "signature"));
        if (version && sha256 && signature && cJSON_IsNumber(buildItem) && cJSON_IsNumber(bytesItem) &&
            buildItem->valuedouble > 0 && buildItem->valuedouble <= 2147483647.0 &&
            bytesItem->valuedouble > 0 && bytesItem->valuedouble <= static_cast<double>(kMaxFirmwareBytes)) {
            offer.version = version;
            offer.build = static_cast<uint32_t>(buildItem->valuedouble);
            offer.bytes = static_cast<uint32_t>(bytesItem->valuedouble);
            offer.sha256 = sha256;
            offer.signature = signature;
            ok = isValidVersionString(offer.version) && isLowerHex64(offer.sha256) && !offer.signature.isEmpty();
        }
    }
    cJSON_Delete(root);
    return ok;
}

}  // namespace

void otaInspectBootState(Preferences &household) {
    const esp_partition_t *running = esp_ota_get_running_partition();
    esp_ota_img_states_t runningState = ESP_OTA_IMG_UNDEFINED;
    if (running && esp_ota_get_state_partition(running, &runningState) == ESP_OK) {
        runningPendingVerify = (runningState == ESP_OTA_IMG_PENDING_VERIFY);
    } else {
        runningPendingVerify = false;
    }

    uint32_t attemptedBuild = household.getULong("ota_try", 0);
    if (attemptedBuild == 0) return;

    if (attemptedBuild == static_cast<uint32_t>(RECEIPTY_FIRMWARE_BUILD)) {
        if (!runningPendingVerify) {
            household.remove("ota_try");
            household.remove("ota_fails");
        }
        return;
    }

    // Running build differs from `ota_try`. Check whether the inactive slot rolled back.
    const esp_partition_t *inactive = esp_ota_get_next_update_partition(nullptr);
    esp_ota_img_states_t inactiveState = ESP_OTA_IMG_UNDEFINED;
    bool rolledBack = inactive && esp_ota_get_state_partition(inactive, &inactiveState) == ESP_OK &&
                      (inactiveState == ESP_OTA_IMG_INVALID || inactiveState == ESP_OTA_IMG_ABORTED);
    household.remove("ota_try");
    if (!rolledBack) {
        household.remove("ota_fails");
        return;
    }

    uint8_t fails = household.getUChar("ota_fails", 0) + 1;
    Serial.printf("OTA build %u rolled back (%u/%u).\n",
                  static_cast<unsigned>(attemptedBuild),
                  static_cast<unsigned>(fails),
                  static_cast<unsigned>(kRollbackBlacklistThreshold));
    if (fails >= kRollbackBlacklistThreshold) {
        uint32_t existingBad = household.getULong("ota_bad", 0);
        if (attemptedBuild > existingBad) {
            household.putULong("ota_bad", attemptedBuild);
        }
        household.putULong("ota_bad_rep", attemptedBuild);
        household.remove("ota_fails");
        Serial.printf("Blacklisted OTA build %u after repeated rollbacks.\n", static_cast<unsigned>(attemptedBuild));
    } else {
        household.putUChar("ota_fails", fails);
    }
}

bool otaIsPendingVerify() {
    return runningPendingVerify;
}

bool otaConfirmRunningApp(Preferences &household) {
    if (runningPendingVerify) {
        esp_err_t err = esp_ota_mark_app_valid_cancel_rollback();
        if (err != ESP_OK) {
            Serial.printf("Failed to confirm OTA image: %s.\n", esp_err_to_name(err));
            return false;
        }
        runningPendingVerify = false;
        Serial.printf("Confirmed OTA image %s (build %d).\n", RECEIPTY_FIRMWARE_VERSION, RECEIPTY_FIRMWARE_BUILD);
    }
    if (household.isKey("ota_try")) household.remove("ota_try");
    if (household.isKey("ota_fails")) household.remove("ota_fails");
    return true;
}

uint32_t otaPendingFailedBuild(Preferences &household) {
    return household.getULong("ota_bad_rep", 0);
}

void otaClearReportedFailedBuild(Preferences &household) {
    if (household.isKey("ota_bad_rep")) household.remove("ota_bad_rep");
}

OtaApplyOutcome otaApplyFromPollReply(
    const String &pollReply,
    const String &token,
    Preferences &household,
    const std::function<void()> &serviceUsb) {
    ParsedOtaOffer offer;
    if (!parseOtaOffer(pollReply, offer)) {
        return OtaApplyOutcome::NotAnUpdate;
    }

    uint32_t blacklistedBuild = household.getULong("ota_bad", 0);
    if (offer.build <= static_cast<uint32_t>(RECEIPTY_FIRMWARE_BUILD) || offer.build <= blacklistedBuild) {
        Serial.printf("Skipping OTA %s (build %u; running %d, bad %u).\n",
                      offer.version.c_str(), static_cast<unsigned>(offer.build),
                      RECEIPTY_FIRMWARE_BUILD, static_cast<unsigned>(blacklistedBuild));
        return OtaApplyOutcome::RetryLater;
    }

    // Verify signature and free mbedtls_pk_context BEFORE opening TLS for download.
    if (!verifyReleaseSignature(offer.version, offer.build, offer.bytes, offer.sha256, offer.signature)) {
        Serial.printf("OTA %s rejected: invalid release signature.\n", offer.version.c_str());
        return OtaApplyOutcome::RetryLater;
    }

    const esp_partition_t *nextSlot = esp_ota_get_next_update_partition(nullptr);
    if (!nextSlot || nextSlot->size < offer.bytes) {
        Serial.println("OTA rejected: inactive OTA slot missing or too small.");
        return OtaApplyOutcome::RetryLater;
    }

    Serial.printf("Downloading OTA %s (build %u, %u bytes) into %s.\n",
                  offer.version.c_str(), static_cast<unsigned>(offer.build),
                  static_cast<unsigned>(offer.bytes), nextSlot->label);

    String path = "/api/device/firmware?version=" + offer.version;
    DeviceResponseHeaders headers;
    DeviceHttpClient client;
    if (!openDeviceHttpRequest(client, path.c_str(), "", token, &headers, kOtaReadTimeoutMs)) {
        Serial.println("OTA download could not connect.");
        return OtaApplyOutcome::RetryLater;
    }

    int fetchedLength = esp_http_client_fetch_headers(client.handle);
    int status = esp_http_client_get_status_code(client.handle);
    Serial.printf("/api/device/firmware HTTP %d\n", status);
    if (status == 401) {
        return OtaApplyOutcome::Unauthorized;
    }
    if (status != 200 || fetchedLength < 0) {
        return OtaApplyOutcome::RetryLater;
    }
    int declaredLength = validatedContentLength(headers, fetchedLength);
    if (!headers.contentType.equalsIgnoreCase("application/octet-stream") ||
        declaredLength != static_cast<int>(offer.bytes)) {
        Serial.printf("OTA rejected: unexpected content length %d (expected %u).\n",
                      declaredLength, static_cast<unsigned>(offer.bytes));
        return OtaApplyOutcome::RetryLater;
    }

    // Heap-allocate the 4 KiB staging buffer so the 8 KiB Arduino loop stack stays safe.
    std::unique_ptr<uint8_t[]> chunk(new (std::nothrow) uint8_t[kOtaChunkBytes]);
    if (!chunk) {
        Serial.println("OTA aborted: out of heap for staging buffer.");
        return OtaApplyOutcome::RetryLater;
    }

    esp_ota_handle_t otaHandle = 0;
    esp_err_t beginErr = esp_ota_begin(nextSlot, OTA_WITH_SEQUENTIAL_WRITES, &otaHandle);
    if (beginErr != ESP_OK) {
        Serial.printf("esp_ota_begin failed: %s.\n", esp_err_to_name(beginErr));
        return OtaApplyOutcome::RetryLater;
    }

    mbedtls_sha256_context sha;
    mbedtls_sha256_init(&sha);
    bool ok = (mbedtls_sha256_starts_ret(&sha, 0) == 0);
    uint32_t totalRead = 0;
    uint32_t startedAt = millis();

    while (ok && totalRead < offer.bytes) {
        esp_task_wdt_reset();
        applyRequestedReset();
        serviceUsb();
        if (millis() - startedAt > kOtaOverallDeadlineMs) {
            Serial.println("OTA aborted: overall download deadline exceeded.");
            ok = false;
            break;
        }
        uint32_t remaining = offer.bytes - totalRead;
        size_t want = remaining < kOtaChunkBytes ? remaining : kOtaChunkBytes;
        int got = esp_http_client_read(client.handle, reinterpret_cast<char *>(chunk.get()), want);
        esp_task_wdt_reset();
        applyRequestedReset();
        serviceUsb();
        if (got <= 0) {
            Serial.printf("OTA aborted: short read at %u of %u bytes.\n",
                          static_cast<unsigned>(totalRead), static_cast<unsigned>(offer.bytes));
            ok = false;
            break;
        }
        if (mbedtls_sha256_update_ret(&sha, chunk.get(), static_cast<size_t>(got)) != 0) {
            ok = false;
            break;
        }
        esp_err_t writeErr = esp_ota_write(otaHandle, chunk.get(), static_cast<size_t>(got));
        if (writeErr != ESP_OK) {
            Serial.printf("esp_ota_write failed: %s.\n", esp_err_to_name(writeErr));
            ok = false;
            break;
        }
        totalRead += static_cast<uint32_t>(got);
    }

    // Confirm exact EOF with no trailing bytes.
    if (ok) {
        char extra = 0;
        if (esp_http_client_read(client.handle, &extra, 1) != 0) {
            Serial.println("OTA aborted: trailing bytes past declared size.");
            ok = false;
        }
    }

    uint8_t actualDigest[32] = {};
    if (ok && mbedtls_sha256_finish_ret(&sha, actualDigest) != 0) ok = false;
    mbedtls_sha256_free(&sha);

    if (ok) {
        char actualHex[65];
        formatHexDigest(actualDigest, actualHex);
        if (!offer.sha256.equals(actualHex)) {
            Serial.println("OTA aborted: SHA-256 mismatch.");
            ok = false;
        }
    }

    if (!ok) {
        esp_ota_abort(otaHandle);
        return OtaApplyOutcome::RetryLater;
    }

    esp_err_t endErr = esp_ota_end(otaHandle);
    if (endErr != ESP_OK) {
        Serial.printf("esp_ota_end failed: %s.\n", esp_err_to_name(endErr));
        return OtaApplyOutcome::RetryLater;
    }

    if (household.putULong("ota_try", offer.build) == 0) {
        Serial.println("OTA aborted: could not persist ota_try in NVS.");
        return OtaApplyOutcome::RetryLater;
    }

    esp_err_t bootErr = esp_ota_set_boot_partition(nextSlot);
    if (bootErr != ESP_OK) {
        household.remove("ota_try");
        Serial.printf("esp_ota_set_boot_partition failed: %s.\n", esp_err_to_name(bootErr));
        return OtaApplyOutcome::RetryLater;
    }

    Serial.printf("OTA %s (build %u) staged on %s. Restarting.\n",
                  offer.version.c_str(), static_cast<unsigned>(offer.build), nextSlot->label);
    delay(200);
    ESP.restart();
    return OtaApplyOutcome::RetryLater;
}
#endif
