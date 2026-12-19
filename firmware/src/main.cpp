#include <Arduino.h>
#include <algorithm>
// Two builds share this file. Without PROVISIONED_DEVICE it prints one test receipt over USB.
// With it, the board joins Wi-Fi through phone setup and prints for the service as a signed device.
#ifdef PROVISIONED_DEVICE
#include <WiFi.h>
#include <esp_task_wdt.h>
#include <vector>
#include "device_config.h"
#include "device_auth.h"
#include "phone_setup.h"
#include "release_signing_keys.h"

// Prevent Arduino-ESP32 initArduino() from auto-canceling bootloader OTA rollback before
// Wi-Fi, NTP, /api/health, and /api/device/session have succeeded.
extern "C" bool verifyRollbackLater() {
    return true;
}
#endif
#include "usb/usb_host.h"
#include "usb/usb_helpers.h"

static usb_host_client_handle_t printerClient;
static uint8_t pendingDeviceAddress;
static usb_device_handle_t activePrinter;
static const usb_ep_desc_t *printerEndpoint;
static uint8_t printerInterface;
static bool printerDisconnected;
static bool updatePrinterConnection(TickType_t waitTicks);
static bool transferFinished;
static bool transferSucceeded;

static void feedWatchdog() {
#ifdef PROVISIONED_DEVICE
    esp_task_wdt_reset();
#endif
}

static void handleHostEvents(void *) {
    for (;;) {
        uint32_t eventFlags;
        esp_err_t result = usb_host_lib_handle_events(portMAX_DELAY, &eventFlags);
        if (result != ESP_OK && result != ESP_ERR_TIMEOUT) {
            Serial.printf("USB host library event error: %s.\n", esp_err_to_name(result));
            delay(50);
        }
    }
}

static void handleDeviceEvent(const usb_host_client_event_msg_t *event, void *) {
    if (event->event == USB_HOST_CLIENT_EVENT_NEW_DEV) {
        pendingDeviceAddress = event->new_dev.address;
    } else if (event->event == USB_HOST_CLIENT_EVENT_DEV_GONE && event->dev_gone.dev_hdl == activePrinter) {
        printerDisconnected = true;
        Serial.println("USB device disconnected.");
    }
}

static void handleTransfer(usb_transfer_t *transfer) {
    transferSucceeded = transfer->status == USB_TRANSFER_STATUS_COMPLETED &&
                        transfer->actual_num_bytes == transfer->num_bytes;
    if (!transferSucceeded) {
        Serial.printf("Bulk OUT status %d, accepted %d of %d bytes.\n",
                      transfer->status, transfer->actual_num_bytes, transfer->num_bytes);
    }
    transferFinished = true;
}

template<typename ReadChunk>
static esp_err_t streamReceipt(usb_device_handle_t printer, const usb_ep_desc_t *endpoint,
                               size_t receiptSize, ReadChunk readChunk) {
    const size_t chunkSize = 1024;
    constexpr uint32_t chunkTimeoutMs = 15000;
    usb_transfer_t *transfer;
    esp_err_t result = usb_host_transfer_alloc(chunkSize, 0, &transfer);
    if (result != ESP_OK) return result;
    transfer->device_handle = printer;
    transfer->bEndpointAddress = endpoint->bEndpointAddress;
    transfer->callback = handleTransfer;
    transfer->timeout_ms = chunkTimeoutMs;

    size_t acceptedBytes = 0;
    bool transferInFlight = false;
    while (acceptedBytes < receiptSize) {
        feedWatchdog();
        const size_t length = std::min(chunkSize, receiptSize - acceptedBytes);
        if (!readChunk(transfer->data_buffer, acceptedBytes, length)) {
            Serial.println("Receipt ended before the declared length.");
            result = ESP_ERR_INVALID_SIZE;
            break;
        }
        transfer->num_bytes = length;
        transferFinished = false;
        result = usb_host_transfer_submit(transfer);
        if (result != ESP_OK) break;
        transferInFlight = true;
        uint32_t submittedAt = millis();
        while (!transferFinished) {
            feedWatchdog();
#ifdef PROVISIONED_DEVICE
            applyRequestedReset();
#endif
            esp_err_t eventErr = usb_host_client_handle_events(printerClient, pdMS_TO_TICKS(100));
            if (eventErr != ESP_OK && eventErr != ESP_ERR_TIMEOUT) {
                Serial.printf("USB transfer event error: %s.\n", esp_err_to_name(eventErr));
                result = eventErr;
                break;
            }
            if (millis() - submittedAt > chunkTimeoutMs + 1000) {
                Serial.println("USB bulk OUT transfer timed out; flushing endpoint.");
                result = ESP_ERR_TIMEOUT;
                break;
            }
        }
        // Never free an in-flight URB: halt, flush, clear and drain the cancel callback first.
        if (!transferFinished) {
            usb_host_endpoint_halt(printer, endpoint->bEndpointAddress);
            usb_host_endpoint_flush(printer, endpoint->bEndpointAddress);
            usb_host_endpoint_clear(printer, endpoint->bEndpointAddress);
            uint32_t drainStart = millis();
            while (!transferFinished && millis() - drainStart < 2000) {
                feedWatchdog();
                usb_host_client_handle_events(printerClient, pdMS_TO_TICKS(50));
            }
            if (transferFinished) transferInFlight = false;
            break;
        }
        transferInFlight = false;
        if (!transferSucceeded) {
            result = ESP_FAIL;
            break;
        }
        acceptedBytes += length;
    }
    Serial.printf("USB accepted %u of %u bytes.\n",
                  static_cast<unsigned>(acceptedBytes), static_cast<unsigned>(receiptSize));
    if (!transferInFlight) {
        esp_err_t freeErr = usb_host_transfer_free(transfer);
        if (freeErr != ESP_OK) Serial.printf("USB transfer free error: %s.\n", esp_err_to_name(freeErr));
    } else {
        Serial.println("USB transfer never drained; restarting board.");
        ESP.restart();
    }
    return result;
}

#ifndef PROVISIONED_DEVICE
static esp_err_t sendTestReceipt(usb_device_handle_t printer, const usb_ep_desc_t *endpoint) {
#ifdef PRINT_RASTER_FIXTURE
    extern const uint8_t rasterStart[] asm("_binary_fixtures_raster_escpos_start");
    extern const uint8_t rasterEnd[] asm("_binary_fixtures_raster_escpos_end");
    const uint8_t *receipt = rasterStart;
    const size_t receiptSize = rasterEnd - rasterStart;
#else
    // Initialize, print a line, feed past the cutter, and cut.
    static const uint8_t receipt[] = "\x1b@Receipty: hello from ESP32-S3!\n\n\n\n\n\x1d\x56\x00";
    const size_t receiptSize = sizeof(receipt) - 1;
#endif
    return streamReceipt(printer, endpoint, receiptSize,
        [&](uint8_t *destination, size_t offset, size_t length) {
            memcpy(destination, receipt + offset, length);
            return true;
        });
}
#else
static bool printHttpBody(usb_device_handle_t printer, const usb_ep_desc_t *endpoint,
                          const ReadHttpBytes &readBytes, size_t length) {
    return streamReceipt(printer, endpoint, length,
        [&](uint8_t *destination, size_t, size_t count) {
            return readBytes(destination, count);
        }) == ESP_OK;
}

static esp_err_t runProvisionedPrinter() {
    bool newlyConnected = false;
    esp_err_t result = connectWithPhoneSetup(newlyConnected, [&]() -> esp_err_t {
        if (!updatePrinterConnection(0) || !activePrinter || !printerEndpoint) return ESP_ERR_INVALID_STATE;
        // Load the setup receipt transiently only while SoftAP setup prints it, freeing 24 KiB RAM before TLS.
        std::vector<uint8_t> setupReceipt;
        if (!readSetupReceipt(setupReceipt)) return ESP_ERR_INVALID_SIZE;
        return streamReceipt(activePrinter, printerEndpoint, setupReceipt.size(),
            [&](uint8_t *destination, size_t offset, size_t length) {
                memcpy(destination, setupReceipt.data() + offset, length);
                return true;
            });
    });
    if (result != ESP_OK) return result;
    if (newlyConnected) {
        static const uint8_t hostedConfirmation[] =
            "\x1b@\n"
            "  --------------------------------------------\n"
            "                    Receipty\n"
            "              Connected to Wi-Fi.\n"
            "  --------------------------------------------\n\n"
            "  Getting your claim slip ready. Wait a moment\n"
            "  for it to print, then switch your phone back\n"
            "  to your regular Wi-Fi and scan it.\n\n"
            "  Already set up? You're back online and ready\n"
            "  to print.\n\n"
            "  ESP32-S3 BOOT button:\n"
            "  Hold 5s to change Wi-Fi, 30s to reset.\n\n"
            "  --------------------------------------------\n\n\n\n\n\x1dV\x00";
        static const uint8_t localConfirmation[] =
            "\x1b@\n"
            "  --------------------------------------------\n"
            "                    Receipty\n"
            "              Connected to Wi-Fi.\n"
            "  --------------------------------------------\n\n"
            "  Local Wi-Fi setup complete.\n\n"
            "  ESP32-S3 BOOT button:\n"
            "  Hold 5s to change Wi-Fi, 30s to reset.\n\n"
            "  --------------------------------------------\n\n\n\n\n\x1dV\x00";
        const uint8_t *confirmation = deviceServiceUrl.isEmpty() ? localConfirmation : hostedConfirmation;
        const size_t confirmationLength =
            deviceServiceUrl.isEmpty() ? sizeof(localConfirmation) - 1 : sizeof(hostedConfirmation) - 1;
        if (updatePrinterConnection(0) && activePrinter && printerEndpoint) {
            result = streamReceipt(activePrinter, printerEndpoint, confirmationLength,
                [&](uint8_t *destination, size_t offset, size_t length) {
                    memcpy(destination, confirmation + offset, length);
                    return true;
                });
            if (result != ESP_OK) return result;
            Serial.println("Printed local Wi-Fi confirmation.");
        }
    }
    if (deviceServiceUrl.isEmpty()) {
        Serial.println("Local setup complete. No print service configured.");
        return ESP_OK;
    }
    Serial.println("Wi-Fi connected. Synchronizing clock for TLS.");
    uint32_t lastReconnectAt = 0;
    for (;;) {
        configTime(0, 0, "time.apple.com", "pool.ntp.org");
        uint32_t ntpStart = millis();
        while (time(nullptr) < 1700000000 && millis() - ntpStart < 60000) {
            feedWatchdog();
            applyRequestedReset();
            (void)updatePrinterConnection(0);
            if (WiFi.status() != WL_CONNECTED) {
                if (lastReconnectAt == 0 || millis() - lastReconnectAt >= 15000) {
                    Serial.println("Wi-Fi dropped during clock sync; reconnecting.");
                    WiFi.reconnect();
                    lastReconnectAt = millis();
                }
            } else {
                lastReconnectAt = 0;
            }
            delay(250);
        }
        if (time(nullptr) >= 1700000000) break;
        Serial.println("Clock sync timed out; retrying NTP.");
    }
    return runDeviceAuth([] { return updatePrinterConnection(0); }, [](const ReadHttpBytes &readBytes, size_t length) {
        return updatePrinterConnection(0) && printHttpBody(activePrinter, printerEndpoint, readBytes, length);
    });
}
#endif

static esp_err_t claimPrinter(usb_device_handle_t printer) {
    const usb_device_desc_t *device;
    esp_err_t result = usb_host_get_device_descriptor(printer, &device);
    if (result != ESP_OK) return result;
    Serial.printf("USB device %04x:%04x\n", device->idVendor, device->idProduct);
#ifndef PROVISIONED_DEVICE
    if (device->idVendor != 0x0fe6 || device->idProduct != 0x811e) {
        Serial.println("Expected the Rongta 0fe6:811e.");
        return ESP_ERR_NOT_SUPPORTED;
    }

#endif
    const usb_config_desc_t *configuration;
    result = usb_host_get_active_config_descriptor(printer, &configuration);
    if (result != ESP_OK) return result;
    int interfaceOffset = 0;
    auto *descriptor = reinterpret_cast<const usb_standard_desc_t *>(configuration);
    while ((descriptor = usb_parse_next_descriptor_of_type(descriptor, configuration->wTotalLength,
                                                           USB_B_DESCRIPTOR_TYPE_INTERFACE, &interfaceOffset))) {
        const auto *interface = reinterpret_cast<const usb_intf_desc_t *>(descriptor);
        if (interface->bInterfaceClass != 7 || interface->bInterfaceSubClass != 1 ||
            (interface->bInterfaceProtocol != 1 && interface->bInterfaceProtocol != 2)) continue;
        for (int index = 0; index < interface->bNumEndpoints; ++index) {
            int offset = interfaceOffset;
            const auto *endpoint = usb_parse_endpoint_descriptor_by_index(
                interface, index, configuration->wTotalLength, &offset);
            if (!endpoint) return ESP_ERR_INVALID_RESPONSE;
            if ((endpoint->bmAttributes & 3) != 2 || (endpoint->bEndpointAddress & 0x80)) continue;

            Serial.printf("Printer bulk OUT endpoint 0x%02x, packet size %u.\n",
                          endpoint->bEndpointAddress, endpoint->wMaxPacketSize);
            result = usb_host_interface_claim(printerClient, printer, interface->bInterfaceNumber, interface->bAlternateSetting);
            if (result == ESP_OK) {
                printerInterface = interface->bInterfaceNumber;
                printerEndpoint = endpoint;
            }
            return result;
        }
    }
    return ESP_ERR_NOT_FOUND;
}

static void closePrinter() {
    if (printerEndpoint) {
        esp_err_t err = usb_host_interface_release(printerClient, activePrinter, printerInterface);
        if (err != ESP_OK) Serial.printf("USB interface release error: %s.\n", esp_err_to_name(err));
    }
    if (activePrinter) {
        esp_err_t err = usb_host_device_close(printerClient, activePrinter);
        if (err != ESP_OK) Serial.printf("USB device close error: %s.\n", esp_err_to_name(err));
    }
    printerEndpoint = nullptr;
    activePrinter = nullptr;
    printerDisconnected = false;
}

static bool updatePrinterConnection(TickType_t waitTicks) {
    esp_err_t result = usb_host_client_handle_events(printerClient, waitTicks);
    if (result != ESP_OK && result != ESP_ERR_TIMEOUT) {
        Serial.printf("USB client event error: %s.\n", esp_err_to_name(result));
    }
    if (printerDisconnected) closePrinter();
    if (!activePrinter && pendingDeviceAddress) {
        uint8_t address = pendingDeviceAddress;
        pendingDeviceAddress = 0;
        result = usb_host_device_open(printerClient, address, &activePrinter);
        if (result == ESP_OK) {
            result = claimPrinter(activePrinter);
            if (result != ESP_OK) closePrinter();
        }
        if (result != ESP_OK) Serial.printf("Printer unavailable: %s.\n", esp_err_to_name(result));
    }
    return printerEndpoint != nullptr;
}

void setup() {
    Serial.begin(115200);
#ifdef PROVISIONED_DEVICE
    Serial.println(kFirmwareSentinel);
    // 90s watchdog: generous enough for DNS/TLS/large rasters, tight enough to recover a wedged board.
    esp_task_wdt_init(90, true);
    esp_task_wdt_add(nullptr);
    loadDeviceConfig();
    startResetButton();
#endif
    usb_host_config_t hostConfig = {};
    hostConfig.intr_flags = ESP_INTR_FLAG_LEVEL1;
    ESP_ERROR_CHECK(usb_host_install(&hostConfig));
    usb_host_client_config_t clientConfig = {};
    clientConfig.max_num_event_msg = 5;
    clientConfig.async.client_event_callback = handleDeviceEvent;
    ESP_ERROR_CHECK(usb_host_client_register(&clientConfig, &printerClient));
    if (xTaskCreate(handleHostEvents, "usb-host", 4096, nullptr, 3, nullptr) != pdPASS) {
        ESP_ERROR_CHECK(ESP_ERR_NO_MEM);
    }
#ifdef PROVISIONED_DEVICE
    // When home Wi-Fi is already saved, connect and confirm OTA rollback even if the USB printer is off.
    if (!hasSavedHomeWifi()) {
        Serial.println("USB host ready; waiting for printer before Wi-Fi setup.");
        while (!updatePrinterConnection(pdMS_TO_TICKS(5000))) {
            feedWatchdog();
            applyRequestedReset();
        }
    } else {
        Serial.println("USB host ready; saved Wi-Fi found.");
        (void)updatePrinterConnection(pdMS_TO_TICKS(500));
    }
    esp_err_t result = runProvisionedPrinter();
    closePrinter();
    if (result != ESP_OK) {
        Serial.printf("Printer loop stopped (%s). Restarting in 5 seconds.\n", esp_err_to_name(result));
        delay(5000);
        ESP.restart();
    }
#else
    Serial.println("USB host ready; waiting for printer.");
    while (!updatePrinterConnection(pdMS_TO_TICKS(5000))) {
        feedWatchdog();
    }
    esp_err_t result = sendTestReceipt(activePrinter, printerEndpoint);
    closePrinter();
    Serial.printf("USB receipt test: %s. Reset board to repeat.\n", esp_err_to_name(result));
#endif
}

void loop() {
    feedWatchdog();
#ifdef PROVISIONED_DEVICE
    applyRequestedReset();
#endif
    delay(100);
}
