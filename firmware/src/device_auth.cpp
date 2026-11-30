#ifdef PROVISIONED_DEVICE
#include "device_auth.h"
#include "device_config.h"
#include "phone_setup.h"
#include <HTTPClient.h>
#include <Preferences.h>
#include <climits>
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

static bool beginServiceRequest(HTTPClient &request, WiFiClientSecure &tls, const char *path, const String &token) {
    static const char *protocols[] = {"http/1.1", nullptr};
    tls.setAlpnProtocols(protocols);
    tls.setCACert(deviceRootPem.c_str());
    if (!request.begin(tls, deviceTransportUrl + path)) return false;
    request.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
    request.setTimeout(10000);
    request.useHTTP10(true);
    if (!deviceBenchBypass.isEmpty()) request.addHeader("x-vercel-protection-bypass", deviceBenchBypass);
    if (!token.isEmpty()) request.addHeader("Authorization", "Bearer " + token);
    request.addHeader("Content-Type", "application/json");
    return true;
}

static int serviceRequest(const char *path, const String &body, String *reply = nullptr, const String &token = {}) {
    WiFiClientSecure tls;
    HTTPClient request;
    if (!beginServiceRequest(request, tls, path, token)) return -1;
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

static String jsonField(const char *name, const String &value) {
    cJSON *object = cJSON_CreateObject();
    char *encoded = cJSON_AddStringToObject(object, name, value.c_str()) ? cJSON_PrintUnformatted(object) : nullptr;
    String result(encoded ? encoded : "");
    cJSON_free(encoded);
    cJSON_Delete(object);
    return result;
}

// HTTP/1.0 may delimit a body by closing the connection. USB still needs an exact byte count.
static int receiptLength(HTTPClient &request) {
    if (request.header("Transfer-Encoding").length() ||
        (request.hasHeader("Content-Encoding") && !request.header("Content-Encoding").equalsIgnoreCase("identity"))) return -1;
    const int httpLength = request.getSize();
    const String declared = request.header("X-Printswarm-Bytes");
    if (declared.isEmpty()) return httpLength;
    if (declared.length() > 10 || strspn(declared.c_str(), "0123456789") != declared.length()) return -1;
    const long long length = strtoll(declared.c_str(), nullptr, 10);
    if (length <= 0 || length > INT_MAX || (httpLength >= 0 && httpLength != length)) return -1;
    return static_cast<int>(length);
}

static int deliverJob(const String &pollReply, const String &token, const PrintHttpBody &printBody) {
    cJSON *json = cJSON_Parse(pollReply.c_str());
    const char *rawId = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(json, "jobId"));
    String id(rawId ? rawId : "");
    cJSON_Delete(json);
    if (id.isEmpty() || id.length() > 2048) return -1;
    String lease;
    {
        WiFiClientSecure tls;
        HTTPClient request;
        if (!beginServiceRequest(request, tls, "/api/device/download", token)) return -1;
        const char *headers[] = {"Content-Type", "X-Printswarm-Lease", "X-Printswarm-Bytes", "Transfer-Encoding", "Content-Encoding"};
        request.collectHeaders(headers, sizeof(headers) / sizeof(headers[0]));
        String payload = jsonField("jobId", id);
        if (payload.isEmpty()) return -1;
        int status = request.POST(payload);
        int length = receiptLength(request);
        Serial.printf("/api/device/download HTTP %d, %d bytes.\n", status, length);
        if (status != 200) return status;
        lease = request.header("X-Printswarm-Lease");
        if (lease.isEmpty() || length <= 0 || request.header("Content-Type") != "application/octet-stream" ||
            !printBody(*request.getStreamPtr(), length)) return -1;
    }
    String acknowledgment = jsonField("lease", lease);
    if (acknowledgment.isEmpty()) return -1;
    return serviceRequest("/api/device/acknowledge", acknowledgment, nullptr, token);
}

esp_err_t runDeviceAuth(const std::function<bool()> &printerReady, const PrintHttpBody &printBody) {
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
    Preferences household;
    if (!household.begin("printswarm", false)) return ESP_FAIL;
    bool claimDue = household.getUChar("claim_due", 0) != 0;
    // Kept until the service confirms it, so a reset asked for offline still happens.
    bool ownerResetDue = household.getUChar("owner_reset", 0) != 0;
    String token;
    bool reachable = false;
    uint32_t retryDelay = 1000;
    for (;;) {
        applyRequestedWifiReset();
        if (takeOwnershipResetRequest()) {
            if (!household.putUChar("owner_reset", 1)) return ESP_FAIL;
            ownerResetDue = true;
            Serial.println("Ownership reset requested.");
        }
        if (!reachable) reachable = serviceRequest("/api/health", "") == 200;
        if (reachable && printerReady() && (token.length() || openSession(key, storage, publicKey, token))) {
            if (ownerResetDue) {
                int resetStatus = serviceRequest("/api/device/ownership-reset", "{}", nullptr, token);
                if (resetStatus == 204) {
                    // The old household's period is closed. Ask for the next household's claim slip.
                    if (!household.putUChar("claim_due", 1) || !household.remove("owner_reset")) return ESP_FAIL;
                    ownerResetDue = false;
                    claimDue = true;
                } else if (resetStatus == 401) token = "";
            }
            if (claimDue) {
                int claimStatus = serviceRequest("/api/device/claim", "{}", nullptr, token);
                if (claimStatus == 204 || claimStatus == 409) {
                    if (!household.remove("claim_due")) return ESP_FAIL;
                    claimDue = false;
                } else if (claimStatus == 401) token = "";
            }
            String reply;
            int status = serviceRequest("/api/device/poll", "{}", &reply, token);
            if (status == 200 && printerReady()) status = deliverJob(reply, token, printBody);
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
