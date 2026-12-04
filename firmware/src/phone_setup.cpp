#ifdef PROVISIONED_DEVICE
#include "phone_setup.h"
#include "device_config.h"
#include <atomic>
#include <Arduino.h>
#include <DNSServer.h>
#include <WebServer.h>
#include <WiFi.h>
#include <esp_task_wdt.h>
#include <nvs.h>

struct HomeNetwork {
    char ssid[33];
    char password[65];
};

static constexpr char setupForm[] = R"html(<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Receipty Wi-Fi</title><style>
body{font:18px system-ui,sans-serif;max-width:26rem;margin:3rem auto;padding:0 1rem;color:#17261c;background:#fafaf6}
h1{font-size:1.7rem}input,button{box-sizing:border-box;font:inherit;width:100%;padding:.65rem;margin:.3rem 0 1rem}
button{background:#225c40;color:white;border:0;border-radius:.4rem}
</style><h1>Connect your printer</h1><p>Enter the name and password of your 2.4 GHz Wi-Fi network.</p>
<form method="post" action="/join"><label>Wi-Fi name<input name="ssid" maxlength="32" required autocomplete="off" autocapitalize="none" spellcheck="false"></label>
<label>Wi-Fi password<input name="password" type="password" maxlength="64"></label><button>Connect printer</button></form></html>)html";

static void beginConnection(const HomeNetwork &home) {
    WiFi.begin(home.ssid, home.password[0] ? home.password : nullptr);
}

static bool connected() {
    return WiFi.status() == WL_CONNECTED && WiFi.localIP() != IPAddress(0, 0, 0, 0);
}

static std::atomic<bool> wifiResetRequested{false};
static std::atomic<bool> startOverRequested{false};

// Held for 5 seconds, BOOT changes Wi-Fi. Held for 30, it starts over.
static void watchBootButton(void *) {
    constexpr int bootButton = 0;
    pinMode(bootButton, INPUT_PULLUP);
    for (;;) {
        while (digitalRead(bootButton) == HIGH) delay(25);
        uint32_t pressedAt = millis();
        while (digitalRead(bootButton) == LOW) delay(25);
        uint32_t heldFor = millis() - pressedAt;
        if (heldFor >= 30000) startOverRequested.store(true);
        else if (heldFor >= 5000) wifiResetRequested.store(true);
    }
}

void startResetButton() {
    if (xTaskCreate(watchBootButton, "wifi-reset", 2048, nullptr, 1, nullptr) != pdPASS) {
        ESP_ERROR_CHECK(ESP_ERR_NO_MEM);
    }
}

// Changing Wi-Fi forgets the home network, and the printer keeps its household. Starting over also ends the
// household: the board keeps that request until the service confirms it, then asks for a claim slip. Both
// restart into Wi-Fi setup, so the next step is always the printed Wi-Fi slip.
void applyRequestedReset() {
    bool startOver = startOverRequested.exchange(false);
    bool changeWifi = wifiResetRequested.exchange(false);
    if (!startOver && !changeWifi) return;
    nvs_handle_t storage;
    ESP_ERROR_CHECK(nvs_open("receipty", NVS_READWRITE, &storage));
    esp_err_t result = nvs_erase_key(storage, "home");
    if (result != ESP_ERR_NVS_NOT_FOUND) ESP_ERROR_CHECK(result);
    if (!deviceId.isEmpty()) {
        if (startOver) ESP_ERROR_CHECK(nvs_set_u8(storage, "owner_reset", 1));
        ESP_ERROR_CHECK(nvs_set_u8(storage, "claim_due", 1));
    }
    ESP_ERROR_CHECK(nvs_commit(storage));
    nvs_close(storage);
    Serial.println(startOver ? "Starting over. Home Wi-Fi cleared." : "Home Wi-Fi cleared. Restarting setup.");
    ESP.restart();
}

esp_err_t connectWithPhoneSetup(bool &newlyConnected, const std::function<esp_err_t()> &printWelcome) {
    newlyConnected = false;
    WiFi.persistent(false);
    if (!WiFi.mode(WIFI_STA)) return ESP_FAIL;
    nvs_handle_t storage;
    esp_err_t openResult = nvs_open("receipty", NVS_READWRITE, &storage);
    if (openResult != ESP_OK) return openResult;
    HomeNetwork home = {};
    size_t length = sizeof(home);
    esp_err_t result = nvs_get_blob(storage, "home", &home, &length);
    if (result == ESP_OK) {
        if (length != sizeof(home) || !home.ssid[0] || home.ssid[32] || home.password[64]) {
            // Corrupt saved network record: erase it and fall through to phone setup.
            nvs_erase_key(storage, "home");
            nvs_commit(storage);
            Serial.println("Saved Wi-Fi record was corrupt; opening setup.");
        } else {
            // Retry saved Wi-Fi indefinitely so a slow router boot after a power outage never strands
            // the board in SoftAP setup. Holding BOOT for 5 seconds clears saved Wi-Fi on demand.
            Serial.println("Connecting with saved Wi-Fi.");
            for (;;) {
                WiFi.disconnect();
                beginConnection(home);
                uint32_t start = millis();
                while (!connected() && millis() - start < 30000) {
                    esp_task_wdt_reset();
                    applyRequestedReset();
                    delay(100);
                }
                if (connected()) {
                    nvs_close(storage);
                    Serial.println("Saved Wi-Fi reconnected.");
                    return ESP_OK;
                }
                Serial.println("Saved Wi-Fi not yet reachable; retrying (hold BOOT 5s to change Wi-Fi).");
            }
        }
    } else if (result != ESP_ERR_NVS_NOT_FOUND) {
        nvs_close(storage);
        return result;
    }
    WiFi.disconnect();
    const char *setupNetwork = hotspotName.c_str();
    const char *setupPassword = hotspotKey.c_str();
    if (!WiFi.mode(WIFI_AP_STA) || !WiFi.softAP(setupNetwork, setupPassword)) {
        nvs_close(storage);
        return ESP_FAIL;
    }
    DNSServer dns;
    const IPAddress portalAddress = WiFi.softAPIP();
    if (!dns.start(53, "*", portalAddress)) {
        nvs_close(storage);
        return ESP_FAIL;
    }
    WebServer portal(80);
    bool joining = false;
    bool failed = false;
    uint32_t joinStarted = 0;
    auto onSetupNetwork = [&]() {
        if (portal.client().localIP() == portalAddress) return true;
        portal.send(403, "text/plain", "Join the printed setup network.");
        return false;
    };
    portal.on("/", HTTP_GET, [&]() {
        if (!onSetupNetwork()) return;
        portal.sendHeader("Cache-Control", "no-store");
        String page = setupForm;
        if (failed) page.replace("<form", "<p>Could not join that network. Check the name and password and try again.</p><form");
        portal.send(200, "text/html; charset=utf-8", page);
    });
    portal.on("/join", HTTP_POST, [&]() {
        if (!onSetupNetwork()) return;
        if (joining) {
            portal.send(409, "text/plain", "Connection in progress.");
            return;
        }
        String ssid = portal.arg("ssid");
        // Phone keyboards add a space after a suggested word. Passwords stay as typed: spaces are valid in them.
        ssid.trim();
        String password = portal.arg("password");
        if (!ssid.length() || ssid.length() > 32 || password.length() > 64 ||
            (password.length() && password.length() < 8)) {
            portal.send(400, "text/html", "Check the Wi-Fi name and password. <a href='/'>Try again</a>");
            return;
        }
        ssid.toCharArray(home.ssid, sizeof(home.ssid));
        password.toCharArray(home.password, sizeof(home.password));
        portal.send(200, "text/html", "<meta name='viewport' content='width=device-width,initial-scale=1'><meta http-equiv='refresh' content='25;url=/'><h1>Connecting your printer</h1><p>The setup network closes after connection. If it stays open, this page will return to the form.</p>");
        WiFi.disconnect();
        beginConnection(home);
        joining = true;
        failed = false;
        joinStarted = millis();
        Serial.println("Phone submitted Wi-Fi settings.");
    });
    portal.onNotFound([&]() {
        if (!onSetupNetwork()) return;
        portal.sendHeader("Location", "http://" + portalAddress.toString() + "/");
        portal.send(302, "text/plain", "");
    });
    portal.begin();
    result = printWelcome();
    if (result == ESP_OK) {
        Serial.printf("Setup hotspot ready: %s at %s\n", setupNetwork, portalAddress.toString().c_str());
        for (;;) {
            esp_task_wdt_reset();
            applyRequestedReset();
            dns.processNextRequest();
            portal.handleClient();
            if (joining && connected()) {
                result = nvs_set_blob(storage, "home", &home, sizeof(home));
                // Request a claim slip after first Wi-Fi setup. If this printer already belongs to a
                // household (e.g., after a 5-second Wi-Fi change), the service answers 409 and clears it.
                if (result == ESP_OK && !deviceId.isEmpty()) result = nvs_set_u8(storage, "claim_due", 1);
                if (result == ESP_OK) result = nvs_commit(storage);
                break;
            }
            if (joining && millis() - joinStarted > 20000) {
                WiFi.disconnect();
                failed = true;
                joining = false;
                Serial.println("Wi-Fi join timed out. Setup form available for retry.");
            }
            delay(2);
        }
    }
    portal.stop();
    dns.stop();
    WiFi.softAPdisconnect(true);
    nvs_close(storage);
    if (result == ESP_OK) {
        newlyConnected = true;
        Serial.println("Home Wi-Fi saved. Setup hotspot closed.");
    }
    return result;
}
#endif
