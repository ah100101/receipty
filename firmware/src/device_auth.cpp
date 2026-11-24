#ifdef PROVISIONED_DEVICE
#include "device_auth.h"
#include "device_config.h"
#include "phone_setup.h"
#include <HTTPClient.h>
#include <Preferences.h>
#include <WiFiClientSecure.h>
#include <cJSON.h>
#include <esp_system.h>
#include <mbedtls/base64.h>
#include <mbedtls/pk.h>
#include <mbedtls/sha256.h>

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
    String message = "printswarm-v1\n" + deviceServiceUrl + "\n" + operation + "\n" + deviceId + "\n" + nonce;
    uint8_t digest[32], signature[MBEDTLS_PK_SIGNATURE_MAX_SIZE];
    size_t size = 0;
    if (mbedtls_sha256_ret(reinterpret_cast<const uint8_t *>(message.c_str()), message.length(), digest, 0) ||
        mbedtls_pk_sign(&key, MBEDTLS_MD_SHA256, digest, sizeof(digest), signature, &size, hardwareRandom, nullptr)) return {};
    return base64Url(signature, size);
}

static int serviceRequest(const char *path, const String &body, String *reply = nullptr, const String &token = {}) {
    WiFiClientSecure tls;
    tls.setCACert(deviceRootPem.c_str());
    HTTPClient request;
    if (!request.begin(tls, deviceTransportUrl + path)) return -1;
    request.setTimeout(10000);
    request.useHTTP10(true);
    if (!token.isEmpty()) request.addHeader("Authorization", "Bearer " + token);
    request.addHeader("Content-Type", "application/json");
    int status = body.isEmpty() ? request.GET() : request.POST(body);
    if (reply && status == 200) *reply = request.getString();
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

static bool openSession(mbedtls_pk_context &key, Preferences &storage, const String &publicKey, String &token) {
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
    if (storage.isKey("grant") && !storage.remove("grant")) {
        Serial.println("Could not remove the consumed enrollment grant.");
        token = "";
        return false;
    }
    return true;
}

esp_err_t runDeviceAuth() {
    Preferences storage;
    if (!storage.begin("device", false, "provision")) return ESP_FAIL;
    mbedtls_pk_context key;
    mbedtls_pk_init(&key);
    if (!loadSigningKey(storage, key)) {
        mbedtls_pk_free(&key);
        return ESP_FAIL;
    }
    uint8_t der[128];
    int size = mbedtls_pk_write_pubkey_der(&key, der, sizeof(der));
    String publicKey = size > 0 ? base64Url(der + sizeof(der) - size, size) : String();
    if (publicKey.isEmpty()) {
        mbedtls_pk_free(&key);
        return ESP_FAIL;
    }
    String token;
    bool reachable = false;
    uint32_t retryDelay = 1000;
    for (;;) {
        applyRequestedWifiReset();
        if (!reachable) reachable = serviceRequest("/api/health", "") == 200;
        if (reachable && (token.length() || openSession(key, storage, publicKey, token))) {
            int status = serviceRequest("/api/device/poll", "{}", nullptr, token);
            if (status == 401) token = "";
            if (status == 204) retryDelay = 5000;
        }
        for (uint32_t elapsed = 0; elapsed < retryDelay; elapsed += 100) {
            applyRequestedWifiReset();
            delay(100);
        }
        if (token.isEmpty() && retryDelay < 30000) retryDelay = std::min<uint32_t>(retryDelay * 2, 30000);
    }
}
#endif
