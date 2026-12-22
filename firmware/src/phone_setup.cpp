#ifdef PROVISIONED_DEVICE
#include "phone_setup.h"
#include "device_config.h"
#include <algorithm>
#include <atomic>
#include <vector>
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

struct ScannedNetwork {
    String ssid;
    int32_t rssi;
    bool open;
};

static constexpr char portalHeadPrefix[] = R"html(<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">)html";

static constexpr char portalHeadStyle[] = R"html(<title>Receipty Wi-Fi</title><style>
:root{color-scheme:light dark;--paper:#f1ede4;--paper-deep:#e7e2d7;--surface:#fffdf8;--ink:#1c1b18;--ink-inverse:#fffdf8;--ink-muted:#5f5b52;--rule:#cfc8b9;--line:#d6cfc0;--line-strong:#b9b2a3;--deadline:#b3311b;--ring:rgb(28 27 24 / .55)}
@media (prefers-color-scheme:dark){:root{--paper:#151412;--paper-deep:#1f1d1a;--surface:#23211e;--ink:#efece5;--ink-inverse:#151412;--ink-muted:#a8a295;--rule:#3a3731;--line:#36332d;--line-strong:#4d483f;--deadline:#ee6e57;--ring:rgb(239 236 229 / .45)}}
*{box-sizing:border-box}
body{margin:0;min-height:100svh;background:var(--paper);color:var(--ink);font:400 15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
.wrap{width:100%;max-width:420px;margin:0 auto;padding:24px 16px 40px}
.brand{display:flex;align-items:center;gap:10px;margin-bottom:24px}
.mark{display:inline-grid;place-items:center;width:34px;height:34px;border-radius:10px;background:var(--ink);color:var(--ink-inverse);flex:none}
.mark svg{width:21px;height:21px}
.wordmark{font:400 18px/1.33 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.02em}
.card{background:var(--surface);border:1px solid var(--line);border-radius:20px;padding:24px 20px}
h1{margin:0 0 8px;font-size:28px;line-height:34px;letter-spacing:-.01em;font-weight:600}
.lede{margin:0 0 20px;color:var(--ink-muted)}
.rule{border:0;border-top:1px dashed var(--rule);margin:20px 0}
.alert{margin:0 0 18px;padding:12px 14px;border:1px solid var(--deadline);border-radius:12px;color:var(--deadline);font-size:14px;line-height:1.4}
.alert strong{display:block;font-weight:600;margin-bottom:2px}
.field{margin-bottom:16px}
label{display:block;margin-bottom:6px;font-size:13px;line-height:18px;color:var(--ink-muted)}
input,select{display:block;width:100%;min-height:44px;padding:10px 14px;border:1px solid var(--line);border-radius:12px;background:var(--paper);color:var(--ink);font:400 16px/1.35 inherit}
input:focus-visible,select:focus-visible,button:focus-visible,a:focus-visible{outline:2px solid var(--ring);outline-offset:1px}
.pw-row{display:flex;gap:8px;align-items:stretch}
.pw-row input{flex:1 1 auto;min-width:0}
.pw-toggle{flex:none;min-width:68px;min-height:44px;padding:0 14px;border:1px solid var(--line-strong);border-radius:12px;background:transparent;color:var(--ink);font:400 14px/1 inherit;cursor:pointer}
.hint{margin:6px 0 0;font-size:13px;line-height:18px;color:var(--ink-muted)}
.primary,.secondary{display:inline-flex;align-items:center;justify-content:center;width:100%;min-height:44px;margin-top:8px;padding:10px 20px;border-radius:999px;font:600 15px/1.2 inherit;cursor:pointer;text-decoration:none}
.primary{border:0;background:var(--ink);color:var(--ink-inverse)}
.secondary{border:1px solid var(--line-strong);background:transparent;color:var(--ink)}
.steps{margin:0;padding-left:20px;color:var(--ink-muted)}
.steps li{margin-bottom:8px}
.steps li:last-child{margin-bottom:0}
.foot{margin:16px 4px 0;font-size:13px;line-height:18px;color:var(--ink-muted)}
.hidden{display:none}
</style><noscript><style>.pw-toggle{display:none}</style></noscript></head><body><main class="wrap"><header class="brand"><span class="mark" aria-hidden="true"><svg viewBox="0 0 7 7" shape-rendering="crispEdges"><path d="M0 0h7v6H0zM1 1h5v1H1zM1 3h3v1H1zM0 6h1v1H0zM2 6h1v1H2zM4 6h1v1H4zM6 6h1v1H6z" fill="currentColor" fill-rule="evenodd"/></svg></span><span class="wordmark">Receipty</span></header>)html";

static constexpr char portalFooter[] = R"html(<p class="foot">Receipty setup network &#183; Offline local page (192.168.4.1)</p></main></body></html>)html";

static constexpr char portalFormScript[] = R"html(<script>
(function(){
var n=document.getElementById("net"),m=document.getElementById("manual-ssid-field"),s=document.getElementById("ssid"),
p=document.getElementById("pw"),t=document.getElementById("pw-toggle"),l=document.getElementById("pw-label"),h=document.getElementById("pw-hint");
function sync(){
if(!n)return;
var other=n.value==="";
m.classList.toggle("hidden",!other);
s.required=other;
var o=n.options[n.selectedIndex],isOpen=o&&o.getAttribute("data-open")==="1";
l.textContent=isOpen?"Wi-Fi password (optional)":"Wi-Fi password";
h.textContent=isOpen?"This network looks open. Leave blank unless it requires a password.":"Leave blank only for an open network with no password.";
}
if(n){n.addEventListener("change",sync);sync();}
if(t&&p){t.addEventListener("click",function(){var show=p.type==="text";p.type=show?"password":"text";t.textContent=show?"Show":"Hide";t.setAttribute("aria-pressed",String(!show));});}
})();
</script>)html";

static String htmlEscape(const String &raw) {
    String escaped;
    escaped.reserve(raw.length() + 16);
    for (size_t i = 0; i < raw.length(); ++i) {
        char c = raw[i];
        if (c == '&') escaped += "&amp;";
        else if (c == '<') escaped += "&lt;";
        else if (c == '>') escaped += "&gt;";
        else if (c == '"') escaped += "&quot;";
        else if (c == '\'') escaped += "&#39;";
        else escaped += c;
    }
    return escaped;
}

static bool isUsableSsid(const String &ssid) {
    const size_t len = ssid.length();
    if (!len || len > 32) return false;
    const auto *bytes = reinterpret_cast<const uint8_t *>(ssid.c_str());
    for (size_t i = 0; i < len;) {
        uint8_t b = bytes[i];
        if (b < 0x20 || b == 0x7f) return false;
        if (b < 0x80) {
            ++i;
        } else if ((b & 0xe0) == 0xc0) {
            if (i + 1 >= len || (bytes[i + 1] & 0xc0) != 0x80 || b < 0xc2) return false;
            i += 2;
        } else if ((b & 0xf0) == 0xe0) {
            if (i + 2 >= len || (bytes[i + 1] & 0xc0) != 0x80 || (bytes[i + 2] & 0xc0) != 0x80) return false;
            if ((b == 0xe0 && bytes[i + 1] < 0xa0) || (b == 0xed && bytes[i + 1] >= 0xa0)) return false;
            i += 3;
        } else if ((b & 0xf8) == 0xf0) {
            if (i + 3 >= len || (bytes[i + 1] & 0xc0) != 0x80 || (bytes[i + 2] & 0xc0) != 0x80 || (bytes[i + 3] & 0xc0) != 0x80) return false;
            if ((b == 0xf0 && bytes[i + 1] < 0x90) || b > 0xf4 || (b == 0xf4 && bytes[i + 1] >= 0x90)) return false;
            i += 4;
        } else {
            return false;
        }
    }
    return true;
}

static const char *signalQualityLabel(int32_t rssi) {
    if (rssi >= -60) return "Strong";
    if (rssi >= -75) return "Good";
    return "Weak";
}

static std::vector<ScannedNetwork> scanNearbyNetworks() {
    std::vector<ScannedNetwork> networks;
    esp_task_wdt_reset();
    int count = WiFi.scanNetworks(false, false);
    esp_task_wdt_reset();
    if (count > 0) {
        for (int i = 0; i < count; ++i) {
            String ssid = WiFi.SSID(i);
            if (!isUsableSsid(ssid)) continue;
            int32_t rssi = WiFi.RSSI(i);
            bool open = WiFi.encryptionType(i) == WIFI_AUTH_OPEN;
            auto existing = std::find_if(networks.begin(), networks.end(),
                                         [&](const ScannedNetwork &entry) { return entry.ssid == ssid; });
            if (existing != networks.end()) {
                if (rssi > existing->rssi) {
                    existing->rssi = rssi;
                    existing->open = open;
                }
            } else {
                networks.push_back({ssid, rssi, open});
            }
        }
        std::sort(networks.begin(), networks.end(),
                  [](const ScannedNetwork &a, const ScannedNetwork &b) { return a.rssi > b.rssi; });
        if (networks.size() > 20) networks.resize(20);
    }
    WiFi.scanDelete();
    return networks;
}

static String renderPortalPage(const String &cardHtml, const String &extraHead = "", const String &extraBody = "") {
    String page;
    page.reserve(6144);
    page += portalHeadPrefix;
    page += extraHead;
    page += portalHeadStyle;
    page += cardHtml;
    page += extraBody;
    page += portalFooter;
    return page;
}

static String renderSetupFormPage(const std::vector<ScannedNetwork> &networks, bool failed,
                                  const char *unreachableSavedSsid) {
    String card;
    card.reserve(2560);
    card += "<section class=\"card\"><h1>Connect your printer</h1><p class=\"lede\">";
    if (unreachableSavedSsid && unreachableSavedSsid[0]) {
        card += "Could not reach <strong>";
        card += htmlEscape(String(unreachableSavedSsid));
        card += "</strong>. Choose a 2.4 GHz Wi-Fi network to reconnect your printer.";
    } else {
        card += deviceServiceUrl.isEmpty()
                    ? "Choose your 2.4 GHz Wi-Fi network to connect your printer locally."
                    : "Choose your 2.4 GHz Wi-Fi network so your personal paper agent can get online.";
    }
    card += "</p>";
    if (failed) {
        card += "<div class=\"alert\" role=\"alert\"><strong>Could not join that network.</strong>"
                "Check the Wi-Fi name and password, make sure it is 2.4 GHz, and try again.</div>";
    }
    card += "<form method=\"post\" action=\"/join\">";
    if (!networks.empty()) {
        card += "<div class=\"field\"><label for=\"net\">Wi-Fi network</label><select id=\"net\" name=\"picked\">";
        for (const auto &entry : networks) {
            String escaped = htmlEscape(entry.ssid);
            card += "<option value=\"";
            card += escaped;
            card += "\"";
            if (entry.open) card += " data-open=\"1\"";
            card += ">";
            card += escaped;
            card += " (";
            card += signalQualityLabel(entry.rssi);
            if (entry.open) card += " &#183; Open";
            card += ")</option>";
        }
        card += "<option value=\"\">Other network...</option></select></div>";
        card += "<div class=\"field\" id=\"manual-ssid-field\"><label for=\"ssid\">Or enter a network name</label>"
                "<input id=\"ssid\" name=\"ssid\" maxlength=\"32\" autocomplete=\"off\" autocapitalize=\"none\" "
                "spellcheck=\"false\" placeholder=\"Exact 2.4 GHz network name\"></div>";
    } else {
        card += "<div class=\"field\"><label for=\"ssid\">Wi-Fi network name</label>"
                "<input id=\"ssid\" name=\"ssid\" maxlength=\"32\" required autocomplete=\"off\" autocapitalize=\"none\" "
                "spellcheck=\"false\" placeholder=\"Exact 2.4 GHz network name\"></div>";
    }
    card += "<div class=\"field\"><label for=\"pw\" id=\"pw-label\">Wi-Fi password</label><div class=\"pw-row\">"
            "<input id=\"pw\" name=\"password\" type=\"password\" maxlength=\"64\" autocomplete=\"off\" "
            "autocapitalize=\"none\" spellcheck=\"false\">"
            "<button type=\"button\" class=\"pw-toggle\" id=\"pw-toggle\" aria-pressed=\"false\" aria-controls=\"pw\">Show</button>"
            "</div><p class=\"hint\" id=\"pw-hint\">Leave blank only for an open network with no password.</p></div>"
            "<button class=\"primary\" type=\"submit\">Connect printer</button></form></section>";
    return renderPortalPage(card, "", portalFormScript);
}

static String renderConnectingPage(const String &ssid, int refreshSeconds) {
    String head = "<meta http-equiv=\"refresh\" content=\"" + String(refreshSeconds) + ";url=/\">";
    String card;
    card.reserve(1024);
    card += "<section class=\"card\"><h1>Connecting your printer</h1><p class=\"lede\">Trying to join ";
    card += htmlEscape(ssid);
    card += ". This setup network closes as soon as your printer connects.</p><hr class=\"rule\"><ol class=\"steps\">";
    if (deviceServiceUrl.isEmpty()) {
        card += "<li>Watch for the <strong>Connected to Wi-Fi</strong> slip to confirm setup.</li>";
    } else {
        card += "<li>Watch for <strong>Connected to Wi-Fi</strong>, followed by <strong>Make this printer yours</strong> if this printer is not claimed yet.</li>"
                "<li>Switch your phone back to your regular Wi-Fi or cellular and scan the claim slip.</li>";
    }
    card += "<li>If this setup network stays open after 25 seconds, this page returns to the form so you can try again.</li>"
            "</ol></section>";
    return renderPortalPage(card, head);
}

static String renderValidationErrorPage(const char *message) {
    String card;
    card.reserve(512);
    card += "<section class=\"card\"><h1>Check your Wi-Fi details</h1><div class=\"alert\" role=\"alert\">";
    card += message;
    card += "</div><a class=\"secondary\" href=\"/\">Back to setup form</a></section>";
    return renderPortalPage(card);
}

static void beginConnection(const HomeNetwork &home) {
    WiFi.begin(home.ssid, home.password[0] ? home.password : nullptr);
}

bool isHomeWifiConnected() {
    return WiFi.status() == WL_CONNECTED && WiFi.localIP() != IPAddress(0, 0, 0, 0);
}

bool WifiDisconnectMonitor::poll(const std::function<void()> &onReconnectAttempt) {
    constexpr uint32_t kWifiDisconnectRecoveryMs = 60000;
    constexpr uint32_t kWifiReconnectIntervalMs = 15000;
    if (isHomeWifiConnected()) {
        disconnected_ = false;
        return false;
    }
    uint32_t now = millis();
    if (!disconnected_) {
        disconnected_ = true;
        disconnectedSince_ = now;
        lastReconnectAt_ = now;
        if (onReconnectAttempt) onReconnectAttempt();
        WiFi.reconnect();
        return false;
    }
    if (now - disconnectedSince_ >= kWifiDisconnectRecoveryMs) {
        disconnected_ = false;
        return true;
    }
    if (now - lastReconnectAt_ >= kWifiReconnectIntervalMs) {
        lastReconnectAt_ = now;
        if (onReconnectAttempt) onReconnectAttempt();
        WiFi.reconnect();
    }
    return false;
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

bool hasSavedHomeWifi() {
    nvs_handle_t storage;
    if (nvs_open("receipty", NVS_READONLY, &storage) != ESP_OK) return false;
    HomeNetwork home = {};
    size_t length = sizeof(home);
    esp_err_t result = nvs_get_blob(storage, "home", &home, &length);
    nvs_close(storage);
    return result == ESP_OK && length == sizeof(home) && home.ssid[0] && !home.ssid[32] && !home.password[64];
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
    // Persist reset flags BEFORE erasing home Wi-Fi so a power loss mid-reset never drops owner_reset/claim_due.
    if (!deviceId.isEmpty()) {
        if (startOver) ESP_ERROR_CHECK(nvs_set_u8(storage, "owner_reset", 1));
        ESP_ERROR_CHECK(nvs_set_u8(storage, "claim_due", 1));
        ESP_ERROR_CHECK(nvs_commit(storage));
    }
    esp_err_t result = nvs_erase_key(storage, "home");
    if (result != ESP_ERR_NVS_NOT_FOUND) ESP_ERROR_CHECK(result);
    ESP_ERROR_CHECK(nvs_commit(storage));
    nvs_close(storage);
    Serial.println(startOver ? "Starting over. Home Wi-Fi cleared." : "Home Wi-Fi cleared. Restarting setup.");
    ESP.restart();
}

esp_err_t connectWithPhoneSetup(
    bool &newlyConnected,
    const std::function<bool()> &printerReady,
    const std::function<esp_err_t(const char *unreachableSavedSsid,
                                  bool &sentAnyBytes,
                                  const std::function<void()> &onWait)> &printSetupSlip) {
    constexpr uint32_t kInitialWifiAttemptTimeoutMs = 30000;
    constexpr uint32_t kSavedWifiBootGraceMs = 90000;
    constexpr uint32_t kPortalActivityGraceMs = 120000;
    constexpr uint8_t kMaxPassiveActivityExtensions = 2;
    constexpr uint32_t kFallbackRetryIntervalMs = 60000;
    constexpr uint32_t kFallbackRetryTimeoutMs = 30000;
    constexpr uint32_t kSlipRetryCooldownMs = 30000;

    newlyConnected = false;
    WiFi.persistent(false);
    if (!WiFi.mode(WIFI_STA)) return ESP_FAIL;
    nvs_handle_t storage;
    esp_err_t openResult = nvs_open("receipty", NVS_READWRITE, &storage);
    if (openResult != ESP_OK) return openResult;
    HomeNetwork savedHome = {};
    bool hasSavedHome = false;
    size_t length = sizeof(savedHome);
    esp_err_t result = nvs_get_blob(storage, "home", &savedHome, &length);
    if (result == ESP_OK) {
        if (length != sizeof(savedHome) || !savedHome.ssid[0] || savedHome.ssid[32] || savedHome.password[64]) {
            nvs_erase_key(storage, "home");
            nvs_commit(storage);
            Serial.println("Saved Wi-Fi record was corrupt; opening setup.");
        } else {
            hasSavedHome = true;
            // Give a rebooting router 90s to come back before opening the fallback setup hotspot.
            // Saved Wi-Fi stays in NVS so background retries still auto-recover after long outages.
            Serial.println("Connecting with saved Wi-Fi.");
            uint32_t bootGraceStartedAt = millis();
            while (millis() - bootGraceStartedAt < kSavedWifiBootGraceMs) {
                WiFi.disconnect();
                beginConnection(savedHome);
                uint32_t attemptStartedAt = millis();
                while (!isHomeWifiConnected() &&
                       millis() - attemptStartedAt < kInitialWifiAttemptTimeoutMs &&
                       millis() - bootGraceStartedAt < kSavedWifiBootGraceMs) {
                    esp_task_wdt_reset();
                    applyRequestedReset();
                    (void)printerReady();
                    delay(100);
                }
                if (isHomeWifiConnected()) {
                    nvs_close(storage);
                    Serial.println("Saved Wi-Fi reconnected.");
                    return ESP_OK;
                }
                Serial.println("Saved Wi-Fi not yet reachable; retrying.");
            }
            Serial.println("Saved Wi-Fi unreachable; opening fallback setup hotspot while keeping saved Wi-Fi.");
        }
    } else if (result != ESP_ERR_NVS_NOT_FOUND) {
        nvs_close(storage);
        return result;
    }

    WiFi.setAutoReconnect(false);
    WiFi.disconnect();
    delay(100);
    std::vector<ScannedNetwork> nearbyNetworks = scanNearbyNetworks();
    const char *setupNetwork = hotspotName.c_str();
    const char *setupPassword = hotspotKey.c_str();
    if (!WiFi.mode(WIFI_AP_STA) || !WiFi.softAP(setupNetwork, setupPassword)) {
        WiFi.setAutoReconnect(true);
        nvs_close(storage);
        return ESP_FAIL;
    }
    DNSServer dns;
    const IPAddress portalAddress = WiFi.softAPIP();
    if (!dns.start(53, "*", portalAddress)) {
        WiFi.softAPdisconnect(true);
        WiFi.setAutoReconnect(true);
        nvs_close(storage);
        return ESP_FAIL;
    }
    WebServer portal(80);
    HomeNetwork submittedHome = {};
    const char *unreachableSavedSsid = hasSavedHome ? savedHome.ssid : nullptr;
    bool joinPending = false;
    bool joining = false;
    bool failed = false;
    bool retryingSaved = false;
    bool slipPrinted = false;
    bool slipBlockedUntilReconnect = false;
    bool savedWifiRecovered = false;
    uint8_t prevStations = 0;
    uint8_t passiveActivityExtensions = 0;
    uint32_t joinSubmittedAt = 0;
    uint32_t joinStartedAt = 0;
    uint32_t lastPortalActivityAt = millis();
    uint32_t savedRetryPhaseAt = 0;
    uint32_t nextSlipRetryAt = 0;
    String activeSsid;
    // Bound passive pauses (station associations and GET / captive-portal probes) to two extensions
    // per background-retry cycle so an idle phone re-probing or re-associating at 3 AM cannot starve
    // recovery indefinitely; actual POST /join submissions always reset the budget.
    auto recordPortalActivity = [&](bool isExplicitSubmission) {
        if (isExplicitSubmission) {
            passiveActivityExtensions = 0;
        } else {
            if (passiveActivityExtensions >= kMaxPassiveActivityExtensions) return;
            ++passiveActivityExtensions;
        }
        lastPortalActivityAt = millis();
        if (retryingSaved) {
            WiFi.disconnect();
            retryingSaved = false;
            savedRetryPhaseAt = lastPortalActivityAt;
        }
    };
    auto onSetupNetwork = [&]() {
        if (portal.client().localIP() == portalAddress) return true;
        portal.send(403, "text/plain", "Join the printed setup network.");
        return false;
    };
    portal.on("/favicon.ico", HTTP_GET, [&]() { portal.send(204); });
    portal.on("/apple-touch-icon.png", HTTP_GET, [&]() { portal.send(204); });
    portal.on("/", HTTP_GET, [&]() {
        if (!onSetupNetwork()) return;
        recordPortalActivity(false);
        portal.sendHeader("Cache-Control", "no-store");
        if (joinPending || joining) {
            portal.send(200, "text/html; charset=utf-8", renderConnectingPage(activeSsid, 5));
            return;
        }
        portal.send(200, "text/html; charset=utf-8",
                    renderSetupFormPage(nearbyNetworks, failed, unreachableSavedSsid));
    });
    portal.on("/join", HTTP_POST, [&]() {
        if (!onSetupNetwork()) return;
        recordPortalActivity(true);
        portal.sendHeader("Cache-Control", "no-store");
        if (joinPending || joining) {
            portal.send(409, "text/html; charset=utf-8", renderConnectingPage(activeSsid, 5));
            return;
        }
        // Trim manual input for trailing phone-keyboard spaces, never scanned dropdown values or passwords.
        String picked = portal.arg("picked");
        String manual = portal.arg("ssid");
        manual.trim();
        String ssid = picked.length() ? picked : manual;
        String password = portal.arg("password");
        if (!ssid.length() || ssid.length() > 32) {
            portal.send(400, "text/html; charset=utf-8",
                        renderValidationErrorPage("Wi-Fi network name must be between 1 and 32 bytes."));
            return;
        }
        if (password.length() > 64 || (password.length() && password.length() < 8)) {
            portal.send(400, "text/html; charset=utf-8",
                        renderValidationErrorPage("Wi-Fi password must be blank (for open networks) or 8 to 64 characters."));
            return;
        }
        submittedHome = {};
        ssid.toCharArray(submittedHome.ssid, sizeof(submittedHome.ssid));
        password.toCharArray(submittedHome.password, sizeof(submittedHome.password));
        activeSsid = ssid;
        portal.sendHeader("Connection", "close");
        portal.send(200, "text/html; charset=utf-8", renderConnectingPage(activeSsid, 25));
        // Wait 500 ms so lwIP finishes delivering the connecting page before the radio leaves the SoftAP channel.
        joinPending = true;
        failed = false;
        joinSubmittedAt = millis();
        Serial.println("Phone submitted Wi-Fi settings.");
    });
    portal.onNotFound([&]() {
        if (!onSetupNetwork()) return;
        portal.sendHeader("Location", "http://" + portalAddress.toString() + "/");
        portal.send(302, "text/plain", "");
    });
    portal.begin();
    Serial.printf("Setup hotspot ready: %s at %s (%u nearby networks%s)\n",
                  setupNetwork, portalAddress.toString().c_str(), static_cast<unsigned>(nearbyNetworks.size()),
                  hasSavedHome ? ", fallback mode" : "");
    result = ESP_FAIL;
    for (;;) {
        esp_task_wdt_reset();
        applyRequestedReset();
        dns.processNextRequest();
        portal.handleClient();

        if (joinPending && millis() - joinSubmittedAt >= 500) {
            joinPending = false;
            joining = true;
            joinStartedAt = millis();
            WiFi.disconnect();
            beginConnection(submittedHome);
        }
        if (joining && isHomeWifiConnected()) {
            // Persist claim_due BEFORE saving home Wi-Fi so a power blip never strands an unclaimed board.
            result = ESP_OK;
            if (!deviceId.isEmpty()) {
                result = nvs_set_u8(storage, "claim_due", 1);
                if (result == ESP_OK) result = nvs_commit(storage);
            }
            if (result == ESP_OK) result = nvs_set_blob(storage, "home", &submittedHome, sizeof(submittedHome));
            if (result == ESP_OK) result = nvs_commit(storage);
            break;
        }
        if (joining && millis() - joinStartedAt > 20000) {
            WiFi.disconnect();
            failed = true;
            joining = false;
            lastPortalActivityAt = millis();
            Serial.println("Wi-Fi join timed out. Setup form available for retry.");
        }
        if (retryingSaved && isHomeWifiConnected()) {
            savedWifiRecovered = true;
            result = ESP_OK;
            break;
        }

        const uint8_t stations = WiFi.softAPgetStationNum();
        if (stations > prevStations) {
            bool wasRetrying = retryingSaved;
            recordPortalActivity(false);
            if (wasRetrying && !retryingSaved) {
                Serial.println("Paused saved Wi-Fi retry for newly connected setup client.");
            }
        }
        prevStations = stations;

        bool printerConnected = printerReady();
        if (!printerConnected) {
            slipBlockedUntilReconnect = false;
            nextSlipRetryAt = 0;
        }
        const bool slipCooldownElapsed =
            nextSlipRetryAt == 0 || static_cast<int32_t>(millis() - nextSlipRetryAt) >= 0;
        if (!slipPrinted && printerConnected && !slipBlockedUntilReconnect &&
            !joinPending && !joining && !retryingSaved && slipCooldownElapsed) {
            bool sentAnyBytes = false;
            esp_err_t printErr = printSetupSlip(unreachableSavedSsid, sentAnyBytes, [&]() {
                dns.processNextRequest();
                portal.handleClient();
            });
            if (printErr == ESP_OK) {
                slipPrinted = true;
                nextSlipRetryAt = 0;
                Serial.println(hasSavedHome ? "Printed fallback Wi-Fi setup slip." : "Printed Wi-Fi setup slip.");
            } else if (sentAnyBytes) {
                slipBlockedUntilReconnect = true;
                Serial.printf("Setup slip stopped after partial send (%s); waiting for printer reconnect.\n",
                              esp_err_to_name(printErr));
            } else {
                nextSlipRetryAt = millis() + kSlipRetryCooldownMs;
                Serial.printf("Setup slip print deferred (%s).\n", esp_err_to_name(printErr));
            }
        }

        // Evaluate portalActive AFTER printSetupSlip's onWait callbacks so fresh HTTP activity isn't stale.
        const bool portalActive = joinPending || joining ||
                                  (millis() - lastPortalActivityAt < kPortalActivityGraceMs);
        if (hasSavedHome && !joinPending && !joining) {
            if (retryingSaved) {
                if (millis() - savedRetryPhaseAt >= kFallbackRetryTimeoutMs) {
                    WiFi.disconnect();
                    retryingSaved = false;
                    savedRetryPhaseAt = millis();
                    passiveActivityExtensions = 0;
                }
            } else if (!portalActive &&
                       (savedRetryPhaseAt == 0 || millis() - savedRetryPhaseAt >= kFallbackRetryIntervalMs)) {
                Serial.println("Retrying saved Wi-Fi in background.");
                WiFi.disconnect();
                beginConnection(savedHome);
                retryingSaved = true;
                savedRetryPhaseAt = millis();
            }
        }
        delay(2);
    }
    portal.stop();
    dns.stop();
    WiFi.softAPdisconnect(true);
    WiFi.setAutoReconnect(true);
    nvs_close(storage);
    if (result == ESP_OK) {
        if (savedWifiRecovered) {
            newlyConnected = false;
            Serial.println("Saved Wi-Fi recovered. Fallback hotspot closed.");
        } else {
            newlyConnected = true;
            Serial.println("Home Wi-Fi saved. Setup hotspot closed.");
        }
    }
    return result;
}
#endif
