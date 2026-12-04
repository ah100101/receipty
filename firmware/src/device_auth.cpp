#ifdef PROVISIONED_DEVICE
#include "device_auth.h"
#include "device_config.h"
#include "phone_setup.h"
#include <Arduino.h>
#include <Preferences.h>
#include <WiFi.h>
#include <algorithm>
#include <cJSON.h>
#include <climits>
#include <esp_http_client.h>
#include <esp_system.h>
#include <esp_task_wdt.h>
#include <mbedtls/base64.h>
#include <mbedtls/pk.h>
#include <mbedtls/sha256.h>
#include <strings.h>

// Declared directly to avoid Arduino-ESP32's WiFiClientSecure/src/esp_crt_bundle.h shadowing IDF's header.
extern "C" esp_err_t esp_crt_bundle_attach(void *conf);

static int hardwareRandom(void *, unsigned char *destination, size_t length) {
    esp_fill_random(destination, length);
    return 0;
}

static bool loadSigningKey(Preferences &storage, mbedtls_pk_context &key) {
    uint8_t der[192] = {};
    bool success = false;
    if (storage.isKey("signing_key")) {
        size_t size = storage.getBytesLength("signing_key");
        success = size && size <= sizeof(der) && storage.getBytes("signing_key", der, size) == size &&
                  mbedtls_pk_parse_key(&key, der, size, nullptr, 0) == 0;
    } else if (mbedtls_pk_setup(&key, mbedtls_pk_info_from_type(MBEDTLS_PK_ECKEY)) == 0 &&
               mbedtls_ecp_gen_key(MBEDTLS_ECP_DP_SECP256R1, mbedtls_pk_ec(key), hardwareRandom, nullptr) == 0) {
        int size = mbedtls_pk_write_key_der(&key, der, sizeof(der));
        success = size > 0 && storage.putBytes("signing_key", der + sizeof(der) - size, size) == size;
    }
    mbedtls_platform_zeroize(der, sizeof(der));
    return success;
}

static String base64Url(const uint8_t *bytes, size_t size) {
    unsigned char encoded[256] = {};
    size_t length = 0;
    if (mbedtls_base64_encode(encoded, sizeof(encoded), &length, bytes, size) != 0) return {};
    while (length && encoded[length - 1] == '=') --length;
    encoded[length] = 0;
    String result(reinterpret_cast<char *>(encoded));
    result.replace('+', '-');
    result.replace('/', '_');
    return result;
}

static String signProof(mbedtls_pk_context &key, const char *operation, const String &nonce) {
    String message = "receipty-v1\n" + deviceServiceUrl + "\n" + operation + "\n" + deviceId + "\n" + nonce;
    uint8_t digest[32], signature[MBEDTLS_PK_SIGNATURE_MAX_SIZE];
    size_t size = 0;
    if (mbedtls_sha256_ret(reinterpret_cast<const uint8_t *>(message.c_str()), message.length(), digest, 0) ||
        mbedtls_pk_sign(&key, MBEDTLS_MD_SHA256, digest, sizeof(digest), signature, &size, hardwareRandom, nullptr)) return {};
    return base64Url(signature, size);
}

struct ResponseHeaders {
    String contentType;
    String receiptyLease;
    String receiptyBytes;
    String contentEncoding;
    bool hasContentLength = false;
};

static esp_err_t collectResponseHeader(esp_http_client_event_t *event) {
    if (event->event_id != HTTP_EVENT_ON_HEADER || !event->user_data || !event->header_key || !event->header_value) {
        return ESP_OK;
    }
    auto *headers = static_cast<ResponseHeaders *>(event->user_data);
    if (strcasecmp(event->header_key, "Content-Type") == 0) {
        headers->contentType = event->header_value;
    } else if (strcasecmp(event->header_key, "Receipty-Lease") == 0) {
        headers->receiptyLease = event->header_value;
    } else if (strcasecmp(event->header_key, "Receipty-Bytes") == 0) {
        headers->receiptyBytes = event->header_value;
    } else if (strcasecmp(event->header_key, "Content-Encoding") == 0) {
        headers->contentEncoding = event->header_value;
    } else if (strcasecmp(event->header_key, "Content-Length") == 0) {
        headers->hasContentLength = true;
    }
    return ESP_OK;
}

struct HttpClientGuard {
    esp_http_client_handle_t handle = nullptr;
    ~HttpClientGuard() {
        if (handle) {
            esp_http_client_close(handle);
            esp_http_client_cleanup(handle);
        }
    }
};

static bool openServiceRequest(HttpClientGuard &client, const char *path, const String &body, const String &token,
                               ResponseHeaders *headers = nullptr) {
    esp_task_wdt_reset();
    String url = deviceTransportUrl + path;
    esp_http_client_config_t config = {};
    config.url = url.c_str();
    config.method = body.isEmpty() ? HTTP_METHOD_GET : HTTP_METHOD_POST;
    config.timeout_ms = 15000;
    config.disable_auto_redirect = true;
    config.buffer_size = 2048;
    config.buffer_size_tx = 1024;
    if (headers) {
        config.event_handler = collectResponseHeader;
        config.user_data = headers;
    }
    if (!deviceRootPem.isEmpty()) {
        config.cert_pem = deviceRootPem.c_str();
    } else {
        config.crt_bundle_attach = esp_crt_bundle_attach;
    }
    client.handle = esp_http_client_init(&config);
    if (!client.handle) return false;
    esp_http_client_set_header(client.handle, "Accept-Encoding", "identity");
    if (!deviceBenchBypass.isEmpty()) {
        esp_http_client_set_header(client.handle, "x-vercel-protection-bypass", deviceBenchBypass.c_str());
    }
    if (!token.isEmpty()) {
        String auth = "Bearer " + token;
        esp_http_client_set_header(client.handle, "Authorization", auth.c_str());
    }
    if (!body.isEmpty()) {
        esp_http_client_set_header(client.handle, "Content-Type", "application/json");
    }
    if (esp_http_client_open(client.handle, body.length()) != ESP_OK) return false;
    size_t written = 0;
    while (written < body.length()) {
        esp_task_wdt_reset();
        int sent = esp_http_client_write(client.handle, body.c_str() + written, body.length() - written);
        if (sent <= 0) return false;
        written += static_cast<size_t>(sent);
    }
    return true;
}

static int serviceRequest(const char *path, const String &body, String *reply = nullptr, const String &token = {}) {
    HttpClientGuard client;
    if (!openServiceRequest(client, path, body, token)) {
        Serial.printf("%s HTTP -1\n", path);
        return -1;
    }
    if (esp_http_client_fetch_headers(client.handle) < 0) {
        Serial.printf("%s HTTP -1\n", path);
        return -1;
    }
    int status = esp_http_client_get_status_code(client.handle);
    if (reply && status == 200) {
        *reply = "";
        char buffer[256];
        constexpr size_t maxReplyBytes = 4096;
        for (;;) {
            esp_task_wdt_reset();
            int got = esp_http_client_read(client.handle, buffer, sizeof(buffer));
            if (got < 0) {
                status = -1;
                break;
            }
            if (got == 0) break;
            if (reply->length() + static_cast<size_t>(got) > maxReplyBytes) {
                status = -1;
                break;
            }
            reply->concat(buffer, got);
        }
    }
    Serial.printf("%s HTTP %d\n", path, status);
    return status;
}

static String readSecret(const String &reply, const char *field) {
    cJSON *json = cJSON_Parse(reply.c_str());
    const char *value = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(json, field));
    String secret(value ? value : "");
    cJSON_Delete(json);
    if (secret.length() != 43 || strspn(secret.c_str(),
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-") != 43) return {};
    return secret;
}

static bool openSession(mbedtls_pk_context &key, Preferences &storage, Preferences &household,
                        const String &publicKey, String &token, bool &claimDue) {
    const String identity = "{\"deviceId\":\"" + deviceId + "\"";
    String reply;
    int status = serviceRequest("/api/device/challenge", identity + "}", &reply);
    // Check for an existing registration first if a previous enrollment response was lost.
    if (status == 401 && storage.isKey("grant")) {
        String grant = storage.getString("grant");
        String signature = signProof(key, "enroll", grant);
        if (signature.isEmpty()) return false;
        String body = identity + ",\"grant\":\"" + grant + "\",\"publicKey\":\"" + publicKey +
                      "\",\"signature\":\"" + signature + "\"}";
        if (serviceRequest("/api/device/enroll", body) != 204) return false;
        status = serviceRequest("/api/device/challenge", identity + "}", &reply);
    }
    if (status != 200) return false;
    String challenge = readSecret(reply, "challenge");
    if (challenge.isEmpty()) return false;
    String signature = signProof(key, "session", challenge);
    if (signature.isEmpty()) return false;
    String body = identity + ",\"challenge\":\"" + challenge + "\",\"signature\":\"" + signature + "\"}";
    if (serviceRequest("/api/device/session", body, &reply) != 200) return false;
    token = readSecret(reply, "token");
    if (token.isEmpty()) return false;
    if (storage.isKey("grant")) {
        // Persist claim_due before removing the consumed enrollment grant so a newly flashed board
        // always asks for its initial claim slip even if power is lost immediately after enrolling.
        if (!claimDue) {
            if (!household.putUChar("claim_due", 1)) {
                token = "";
                return false;
            }
            claimDue = true;
        }
        if (!storage.remove("grant")) {
            Serial.println("Could not remove the consumed enrollment grant.");
            token = "";
            return false;
        }
    }
    return true;
}

static String jsonField(const char *name, const String &value) {
    cJSON *object = cJSON_CreateObject();
    char *encoded = cJSON_AddStringToObject(object, name, value.c_str()) ? cJSON_PrintUnformatted(object) : nullptr;
    String result(encoded ? encoded : "");
    cJSON_free(encoded);
    cJSON_Delete(object);
    return result;
}

// USB needs an exact byte count. Validate Receipty-Bytes against Content-Length when present, and refuse compressed bodies.
static int receiptLength(const ResponseHeaders &headers, int fetchedLength) {
    if (!headers.contentEncoding.isEmpty() && !headers.contentEncoding.equalsIgnoreCase("identity")) return -1;
    const int httpLength = headers.hasContentLength ? fetchedLength : -1;
    const String &declared = headers.receiptyBytes;
    if (declared.isEmpty()) return httpLength;
    if (declared.length() > 10 || strspn(declared.c_str(), "0123456789") != declared.length()) return -1;
    const long long length = strtoll(declared.c_str(), nullptr, 10);
    if (length <= 0 || length > INT_MAX || (httpLength >= 0 && httpLength != length)) return -1;
    return static_cast<int>(length);
}

static bool readExactHttpBytes(esp_http_client_handle_t client, uint8_t *destination, size_t count) {
    size_t received = 0;
    while (received < count) {
        esp_task_wdt_reset();
        int got = esp_http_client_read(client, reinterpret_cast<char *>(destination + received), count - received);
        if (got <= 0) return false;
        received += static_cast<size_t>(got);
    }
    return true;
}

static int deliverJob(const String &pollReply, const String &token, const PrintHttpBody &printBody) {
    cJSON *json = cJSON_Parse(pollReply.c_str());
    const char *rawId = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(json, "jobId"));
    String id(rawId ? rawId : "");
    cJSON_Delete(json);
    if (id.isEmpty() || id.length() > 2048) return -1;
    String lease;
    {
        ResponseHeaders headers;
        HttpClientGuard client;
        String payload = jsonField("jobId", id);
        if (payload.isEmpty() || !openServiceRequest(client, "/api/device/download", payload, token, &headers)) return -1;
        int fetchedLength = esp_http_client_fetch_headers(client.handle);
        if (fetchedLength < 0) return -1;
        int status = esp_http_client_get_status_code(client.handle);
        int length = receiptLength(headers, fetchedLength);
        Serial.printf("/api/device/download HTTP %d, %d bytes.\n", status, length);
        if (status != 200) return status;
        lease = headers.receiptyLease;
        bool printed = !lease.isEmpty() && length > 0 && headers.contentType.equalsIgnoreCase("application/octet-stream") &&
                       printBody([&](uint8_t *destination, size_t count) {
                           return readExactHttpBytes(client.handle, destination, count);
                       }, static_cast<size_t>(length));
        if (!printed) return -1;
    }
    String acknowledgment = jsonField("lease", lease);
    if (acknowledgment.isEmpty()) return -1;
    return serviceRequest("/api/device/acknowledge", acknowledgment, nullptr, token);
}

struct SigningKeyGuard {
    mbedtls_pk_context key;
    SigningKeyGuard() { mbedtls_pk_init(&key); }
    ~SigningKeyGuard() { mbedtls_pk_free(&key); }
};

esp_err_t runDeviceAuth(const std::function<bool()> &printerReady, const PrintHttpBody &printBody) {
    Preferences storage;
    if (!storage.begin("device", false, "provision")) return ESP_FAIL;
    SigningKeyGuard signing;
    if (!loadSigningKey(storage, signing.key)) return ESP_FAIL;
    uint8_t der[128];
    int size = mbedtls_pk_write_pubkey_der(&signing.key, der, sizeof(der));
    String publicKey = size > 0 ? base64Url(der + sizeof(der) - size, size) : String();
    if (publicKey.isEmpty()) return ESP_FAIL;
    Preferences household;
    if (!household.begin("receipty", false)) return ESP_FAIL;
    bool claimDue = household.getUChar("claim_due", 0) != 0;
    // Set by a 30-second hold before the restart, and kept until the service confirms it.
    bool ownerResetDue = household.getUChar("owner_reset", 0) != 0;
    String token;
    bool reachable = false;
    uint32_t retryDelay = 1000;
    uint32_t lastReconnectAt = 0;
    for (;;) {
        esp_task_wdt_reset();
        applyRequestedReset();
        bool shouldBackOff = false;
        if (WiFi.status() != WL_CONNECTED) {
            if (lastReconnectAt == 0 || millis() - lastReconnectAt >= 15000) {
                Serial.println("Wi-Fi disconnected; reconnecting.");
                WiFi.reconnect();
                lastReconnectAt = millis();
            }
            shouldBackOff = true;
        } else {
            lastReconnectAt = 0;
            if (!reachable) reachable = serviceRequest("/api/health", "") == 200;
            if (!reachable) {
                shouldBackOff = true;
            } else if (printerReady()) {
                if (token.isEmpty() && !openSession(signing.key, storage, household, publicKey, token, claimDue)) {
                    shouldBackOff = true;
                }
                if (!token.isEmpty() && ownerResetDue) {
                    int resetStatus = serviceRequest("/api/device/ownership-reset", "{}", nullptr, token);
                    if (resetStatus == 204) {
                        // The old household's period is closed. Ask for the next household's claim slip.
                        if (!household.putUChar("claim_due", 1) || !household.remove("owner_reset")) return ESP_FAIL;
                        ownerResetDue = false;
                        claimDue = true;
                    } else {
                        if (resetStatus == 401) token = "";
                        shouldBackOff = true;
                    }
                }
                // Never request a claim slip or poll jobs while an ownership reset is still pending.
                if (!ownerResetDue && !token.isEmpty() && claimDue) {
                    int claimStatus = serviceRequest("/api/device/claim", "{}", nullptr, token);
                    if (claimStatus == 204 || claimStatus == 409) {
                        if (!household.remove("claim_due")) return ESP_FAIL;
                        claimDue = false;
                    } else {
                        if (claimStatus == 401) token = "";
                        shouldBackOff = true;
                    }
                }
                if (!ownerResetDue && !claimDue && !token.isEmpty()) {
                    String reply;
                    int status = serviceRequest("/api/device/poll", "{}", &reply, token);
                    bool delivered = false;
                    if (status == 200 && printerReady()) {
                        status = deliverJob(reply, token, printBody);
                        delivered = (status == 204);
                    }
                    if (status == 401) token = "";
                    if (delivered) {
                        // Check promptly for back-to-back strips (e.g., Photo Booth), then settle to 5s on empty poll.
                        retryDelay = 1000;
                    } else if (status == 204) {
                        retryDelay = 5000;
                    } else {
                        shouldBackOff = true;
                    }
                }
            }
        }
        for (uint32_t elapsed = 0; elapsed < retryDelay; elapsed += 100) {
            esp_task_wdt_reset();
            applyRequestedReset();
            delay(100);
        }
        if (shouldBackOff || token.isEmpty()) {
            retryDelay = std::min<uint32_t>(std::max<uint32_t>(retryDelay, 1000) * 2, 30000);
        }
    }
}
#endif
